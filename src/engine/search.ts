/**
 * Search — negamax alpha-beta with:
 * - iterative deepening under a millisecond budget (Date.now is allowed
 *   HERE ONLY, per the architecture determinism rule: engine time budget);
 * - transposition table (typed arrays, 2^20 entries, depth-preferred
 *   replacement, stores depth/flag/score/best);
 * - 2 killer moves per ply + history heuristic + MVV-LVA capture ordering
 *   + TT-move-first ordering;
 * - quiescence search at leaves continuing on captures (MVV-LVA,
 *   stand-pat) and check evasions;
 * - +1 ply check extension;
 * - mate scores adjusted by ply (mate-in-N reported as MATE - plies);
 * - PVS (null-window scouts with re-search), null-move pruning (R=2/3,
 *   guarded against check and attacker-less endings), late-move reductions
 *   on late quiet non-checking moves (fail-high re-searched at full
 *   depth), delta pruning and lazy eval in quiescence.
 *
 * Xiangqi scoring notes: a side with NO legal moves loses whether or not
 * it is in check (stalemate 困毙 is a loss), so mate and stalemate both
 * return -(MATE - ply). Repetition inside the search returns 0.
 *
 * Difficulty lives inside the search API (searchMove):
 * - easy:   maxDepth 3 with EXACT full-window root scores (no PVS bounds at
 *           the root, so candidate scores are true quiescence-backed values),
 *           then human-shaped noisy selection: the candidate pool is every
 *           root move whose search score stays within EASY_SAFETY_CP of the
 *           best (tactical safety filter — a move that hangs material or
 *           allows a short mate scores far below the best at any depth
 *           because leaves run quiescence, so it can never enter the pool),
 *           and seeded eval noise (±EASY_NOISE_CP) picks among THOSE. The
 *           mistakes are positional misjudgments among tactically sane
 *           moves, never material/mate giveaways.
 * - medium: maxDepth 6, MEDIUM_SECOND_P chance of taking the 2nd-best root
 *           move when a full-window verification re-search confirms it is
 *           within MEDIUM_SECOND_CP of the best (PVS root scores are only
 *           upper bounds, so the candidate is re-searched exactly before it
 *           may be chosen).
 * - hard:   full iterative deepening to the time budget.
 * Opening book: hard consults it always, medium with probability 0.65,
 * easy 0.35 (seeded rng) — variety without top-line perfection.
 * Think pacing: a search that finishes its depth cap early returns the
 * leftover budget as `paceMs` — a PRESENTATION hint, never a sleep. searchMove
 * itself always returns the instant it stops computing; the worker holds the
 * 'done' message for `paceMs` on a timer (see engine/worker.ts) so an AI_TIME
 * budget still reads as a real think time without any thread waiting on a
 * clock. `paceMs` is 0 for book moves and proven mates (a human plays those
 * instantly too) and analysis ignores it entirely.
 */
import { Difficulty, Move, Side } from '../core/types';
import { Rng } from '../core/rng';
import {
  MoveInt,
  moveCapCode,
  moveFrom,
  moveTo,
  moveToObj,
  codeType,
  Position,
} from './board';
import { generatePseudo } from './movegen';
import { evaluateLazySTM, evaluateSTM, ORDER_VALUE } from './eval';
import { probeBook } from './book';

export const MATE = 30000;
const MATE_NEAR = MATE - 512;
const MAX_PLY = 64;
const INF = 32001;

// ---------------------------------------------------------------------------
// difficulty tuning knobs (calibrated by tests/difficulty.test.ts)
// ---------------------------------------------------------------------------

/** easy: max cp a candidate's exact root score may drop below the best and
 * still enter the noisy-selection pool (quiescence-verified tactical safety
 * margin — hangs and mate-allowing moves score far below this). */
const EASY_SAFETY_CP = 250;
/** easy: uniform eval noise amplitude applied inside the safe pool. */
const EASY_NOISE_CP = 130;
/** easy: pool cap — at most this many of the top safe candidates. */
const EASY_POOL = 5;
/** medium: probability of playing the verified second-best move. */
const MEDIUM_SECOND_P = 0.5;
/** medium: second-best must verify within this many cp of the best. */
const MEDIUM_SECOND_CP = 130;
/** book consult probability per difficulty (hard always). */
const BOOK_P: Record<Difficulty, number> = { easy: 0.35, medium: 0.65, hard: 1 };

// ---------------------------------------------------------------------------
// transposition table — 2^20 entries across parallel typed arrays
// ---------------------------------------------------------------------------

const TT_BITS = 20;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const FLAG_EXACT = 1;
const FLAG_LOWER = 2; // fail-high: score is a lower bound
const FLAG_UPPER = 3; // fail-low: score is an upper bound

const ttKey = new Float64Array(TT_SIZE);
const ttDepth = new Int16Array(TT_SIZE);
const ttFlag = new Int8Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);

function ttClear(): void {
  ttKey.fill(0);
  ttDepth.fill(-1);
  ttFlag.fill(0);
  ttScore.fill(0);
  ttMove.fill(0);
}

// ---------------------------------------------------------------------------
// per-search state
// ---------------------------------------------------------------------------

interface SearchState {
  pos: Position;
  nodes: number;
  deadline: number;
  /** node budget (deterministic alternative to the wall-clock deadline) */
  maxNodes: number;
  aborted: boolean;
  useTT: boolean;
  /** killer moves, 2 per ply */
  killers: Int32Array; // [ply*2], [ply*2+1]
  /** history heuristic, from*90+to */
  history: Int32Array;
  /** repetition detection: hashes of positions on the current search path */
  path: Float64Array;
  /** hashes of the actual game history (played positions) */
  gameHashes: Set<number>;
  /** triangular pv table */
  pvTable: Int32Array; // MAX_PLY * MAX_PLY
  pvLen: Int32Array;
}

function checkTime(st: SearchState): void {
  if ((st.nodes & 2047) === 0 && (Date.now() >= st.deadline || st.nodes >= st.maxNodes)) {
    st.aborted = true;
  }
}

// per-ply reusable move/score buffers (avoids per-node array allocation)
const movesPool: MoveInt[][] = [];
const scoresPool: number[][] = [];
for (let i = 0; i < MAX_PLY; i++) {
  movesPool.push([]);
  scoresPool.push([]);
}

/** true if `side` still has a horse/chariot/cannon (null-move guard). */
function hasAttackers(pos: Position, side: Side): boolean {
  const list = pos.pieceSq[side];
  const n = pos.pieceCount[side];
  for (let i = 0; i < n; i++) {
    const t = codeType(pos.board[list[i]]);
    if (t === 3 || t === 4 || t === 5) return true; // horse/chariot/cannon
  }
  return false;
}

// ---------------------------------------------------------------------------
// move ordering
// ---------------------------------------------------------------------------

function scoreMoves(
  st: SearchState,
  moves: MoveInt[],
  scores: number[],
  ttBest: MoveInt,
  ply: number,
): void {
  const board = st.pos.board;
  const k0 = st.killers[ply * 2];
  const k1 = st.killers[ply * 2 + 1];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m === ttBest) {
      scores[i] = 1_000_000;
      continue;
    }
    const cap = moveCapCode(m);
    if (cap !== 0) {
      // MVV-LVA: victim value dominates, cheapest attacker preferred
      const victim = ORDER_VALUE[codeType(cap)];
      const attacker = ORDER_VALUE[codeType(board[moveFrom(m)])];
      scores[i] = 100_000 + victim * 16 - attacker;
    } else if (m === k0) {
      scores[i] = 90_000;
    } else if (m === k1) {
      scores[i] = 89_000;
    } else {
      scores[i] = st.history[moveFrom(m) * 90 + moveTo(m)];
    }
  }
}

/** selection-sort pick of the best remaining move (lazy ordering). */
function pickNext(moves: MoveInt[], scores: number[], start: number): void {
  let bestI = start;
  for (let i = start + 1; i < moves.length; i++) {
    if (scores[i] > scores[bestI]) bestI = i;
  }
  if (bestI !== start) {
    const tm = moves[start];
    moves[start] = moves[bestI];
    moves[bestI] = tm;
    const ts = scores[start];
    scores[start] = scores[bestI];
    scores[bestI] = ts;
  }
}

// ---------------------------------------------------------------------------
// quiescence
// ---------------------------------------------------------------------------

function qsearch(st: SearchState, alpha: number, beta: number, ply: number): number {
  st.nodes++;
  checkTime(st);
  if (st.aborted || ply >= MAX_PLY - 1) return evaluateSTM(st.pos);
  const pos = st.pos;
  const mover = pos.sideToMove;
  const enemy = (1 - mover) as Side;
  const inCheck = pos.isCheckSide(mover);

  let standPat = -INF;
  if (!inCheck) {
    standPat = evaluateLazySTM(pos, alpha, beta);
    if (standPat >= beta) return standPat;
    if (standPat > alpha) alpha = standPat;
  }

  const moves = movesPool[ply];
  moves.length = 0;
  // in check: full evasion set; otherwise captures only
  generatePseudo(pos, moves, !inCheck);
  const scores = scoresPool[ply];
  scores.length = moves.length;
  scoreMoves(st, moves, scores, 0, ply);

  let legalCount = 0;
  for (let i = 0; i < moves.length; i++) {
    pickNext(moves, scores, i);
    const m = moves[i];
    // delta pruning: hopeless captures can't lift alpha
    if (!inCheck) {
      const gain = ORDER_VALUE[codeType(moveCapCode(m))];
      if (standPat + gain + 150 <= alpha) continue;
    }
    pos.makeMove(m);
    if (pos.generalsFacing() || pos.isSquareAttacked(pos.generalSq[mover], enemy)) {
      pos.unmakeMove(m);
      continue;
    }
    legalCount++;
    const score = -qsearch(st, -beta, -alpha, ply + 1);
    pos.unmakeMove(m);
    if (st.aborted) return alpha;
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  // checkmate/stalemate detection only valid when we generated ALL moves
  if (inCheck && legalCount === 0) return -(MATE - ply);
  return alpha;
}

// ---------------------------------------------------------------------------
// negamax
// ---------------------------------------------------------------------------

function negamax(
  st: SearchState,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
): number {
  st.pvLen[ply] = 0;
  const pos = st.pos;

  // repetition: any earlier occurrence on the search path or in the real
  // game history scores as a draw here (rules.ts adjudicates the precise
  // perpetual-check outcome at the game level).
  const hash = pos.hash;
  if (ply > 0) {
    for (let i = ply - 1; i >= 0; i--) {
      if (st.path[i] === hash) return 0;
    }
    if (st.gameHashes.has(hash)) return 0;
  }
  st.path[ply] = hash;

  if (depth <= 0) return qsearch(st, alpha, beta, ply);

  st.nodes++;
  checkTime(st);
  if (st.aborted) return alpha;
  if (ply >= MAX_PLY - 1) return evaluateSTM(pos);

  // TT probe
  let ttBest = 0;
  const idx = (hash & TT_MASK) >>> 0;
  if (st.useTT && ttKey[idx] === hash && ttFlag[idx] !== 0) {
    ttBest = ttMove[idx];
    if (ttDepth[idx] >= depth && ply > 0) {
      let score = ttScore[idx];
      if (score > MATE_NEAR) score -= ply;
      else if (score < -MATE_NEAR) score += ply;
      const flag = ttFlag[idx];
      if (flag === FLAG_EXACT) return score;
      if (flag === FLAG_LOWER && score >= beta) return score;
      if (flag === FLAG_UPPER && score <= alpha) return score;
    }
  }

  const mover = pos.sideToMove;
  const enemy = (1 - mover) as Side;
  const inCheck = pos.isCheckSide(mover);

  // null-move pruning: if passing still fails high, prune. Guarded against
  // check, mate-window scores and attacker-less endings (zugzwang-ish).
  if (
    depth >= 3 &&
    !inCheck &&
    ply > 0 &&
    beta < MATE_NEAR &&
    beta > -MATE_NEAR &&
    hasAttackers(pos, mover)
  ) {
    const r = depth > 6 ? 3 : 2;
    pos.makeNull();
    const nullScore = -negamax(st, depth - 1 - r, -beta, -beta + 1, ply + 1);
    pos.unmakeNull();
    if (st.aborted) return alpha;
    if (nullScore >= beta) return beta;
  }

  const moves = movesPool[ply];
  moves.length = 0;
  generatePseudo(pos, moves);
  const scores = scoresPool[ply];
  scores.length = moves.length;
  scoreMoves(st, moves, scores, ttBest, ply);

  const alphaOrig = alpha;
  let bestScore = -INF;
  let bestMove = 0;
  let legalCount = 0;

  for (let i = 0; i < moves.length; i++) {
    pickNext(moves, scores, i);
    const m = moves[i];
    pos.makeMove(m);
    if (pos.generalsFacing() || pos.isSquareAttacked(pos.generalSq[mover], enemy)) {
      pos.unmakeMove(m);
      continue;
    }
    legalCount++;
    // +1 ply check extension
    const givesCheck = pos.isCheckSide(enemy);
    const ext = givesCheck ? 1 : 0;
    let score: number;
    if (legalCount === 1) {
      score = -negamax(st, depth - 1 + ext, -beta, -alpha, ply + 1);
    } else {
      // late-move reduction: late quiet non-checking moves get a reduced
      // null-window scout first; any fail-high is re-searched at full depth
      let red = 0;
      if (
        depth >= 3 &&
        legalCount > 4 &&
        ext === 0 &&
        !inCheck &&
        moveCapCode(m) === 0
      ) {
        red = legalCount > 12 ? 2 : 1;
      }
      // PVS: null-window scout, re-search on fail-high inside the window
      score = -negamax(st, depth - 1 - red + ext, -alpha - 1, -alpha, ply + 1);
      if (red > 0 && score > alpha && !st.aborted) {
        score = -negamax(st, depth - 1 + ext, -alpha - 1, -alpha, ply + 1);
      }
      if (score > alpha && score < beta && !st.aborted) {
        score = -negamax(st, depth - 1 + ext, -beta, -alpha, ply + 1);
      }
    }
    pos.unmakeMove(m);
    if (st.aborted) return bestScore > -INF ? bestScore : alpha;

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
      if (score > alpha) {
        alpha = score;
        // update PV
        const row = ply * MAX_PLY;
        const child = (ply + 1) * MAX_PLY;
        st.pvTable[row] = m;
        const childLen = st.pvLen[ply + 1];
        for (let j = 0; j < childLen; j++) st.pvTable[row + 1 + j] = st.pvTable[child + j];
        st.pvLen[ply] = childLen + 1;
        if (score >= beta) {
          // killer + history bookkeeping for quiet moves
          if (moveCapCode(m) === 0) {
            const k = ply * 2;
            if (st.killers[k] !== m) {
              st.killers[k + 1] = st.killers[k];
              st.killers[k] = m;
            }
            const h = moveFrom(m) * 90 + moveTo(m);
            st.history[h] += depth * depth;
            if (st.history[h] > 80_000) {
              // keep below killer band
              for (let j = 0; j < st.history.length; j++) st.history[j] >>= 1;
            }
          }
          break;
        }
      }
    }
  }

  // no legal moves: mate OR stalemate — both LOSE in xiangqi (困毙)
  if (legalCount === 0) return -(MATE - ply);

  // TT store (depth-preferred replacement), mate scores made ply-relative
  if (st.useTT && !st.aborted) {
    if (ttFlag[idx] === 0 || ttDepth[idx] <= depth) {
      let stored = bestScore;
      if (stored > MATE_NEAR) stored += ply;
      else if (stored < -MATE_NEAR) stored -= ply;
      ttKey[idx] = hash;
      ttDepth[idx] = depth;
      ttScore[idx] = stored;
      ttMove[idx] = bestMove;
      ttFlag[idx] =
        bestScore <= alphaOrig ? FLAG_UPPER : bestScore >= beta ? FLAG_LOWER : FLAG_EXACT;
    }
  }
  return bestScore;
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export interface SearchOpts {
  timeMs: number;
  maxDepth?: number;
  seed: number;
  difficulty: Difficulty;
  /** consult the opening book unless disabled (analysis/bench). Hard always
   * probes; medium probes with probability 0.65, easy 0.35 (seeded). */
  useBook?: boolean;
  /** disable the transposition table (test instrumentation) */
  useTT?: boolean;
  /** deterministic node budget: abort once this many nodes are searched
   * (checked alongside the wall-clock deadline; test/gauntlet use) */
  maxNodes?: number;
  /** called after every completed iterative-deepening depth */
  onIteration?: (info: { depth: number; scoreCp: number; nodes: number; pv: Move[] }) => void;
}

export interface SearchResult {
  move: Move | null;
  scoreCp: number;
  depth: number;
  nodes: number;
  pv: Move[];
  /**
   * Unused think budget, ms — how much longer a *presenting* caller should
   * hold this move so the reply reads as thought rather than reflex. Pure
   * advice: searchMove never waits, it just reports the leftover of `timeMs`.
   * 0 when the search used its whole budget, and 0 by policy for book moves
   * and proven mates (a human answers those instantly). The worker honours it
   * with a timer; analysis, hints, the bench and the test suites ignore it.
   */
  paceMs: number;
}

interface RootMove {
  move: MoveInt;
  score: number;
}

/**
 * Search the position and pick a move for pos.sideToMove.
 * `historyHashes`: zobrist hashes of all positions reached in the actual
 * game so far (for repetition scoring). scoreCp is from the side-to-move
 * perspective.
 */
export function searchMove(
  pos: Position,
  historyHashes: number[],
  opts: SearchOpts,
): SearchResult {
  const rng = new Rng(opts.seed);
  const difficulty = opts.difficulty;
  const startedAt = Date.now();
  const deadline = startedAt + Math.max(1, opts.timeMs);

  // opening book: hard always consults; medium/easy roll a seeded chance so
  // their opening play has variety without top-line perfection
  if (opts.useBook !== false && rng.next() < BOOK_P[difficulty]) {
    const bookMove = probeBook(pos, rng);
    if (bookMove !== null) {
      // book replies are instant by design (paceMs 0): theory comes out of a
      // human's hand without thought, and padding it would only stall play.
      return {
        move: moveToObj(bookMove),
        scoreCp: 0,
        depth: 0,
        nodes: 0,
        pv: [moveToObj(bookMove)],
        paceMs: 0,
      };
    }
  }

  const maxDepth =
    opts.maxDepth ?? (difficulty === 'easy' ? 3 : difficulty === 'medium' ? 6 : MAX_PLY - 8);

  ttClear();
  const st: SearchState = {
    pos,
    nodes: 0,
    deadline,
    maxNodes: opts.maxNodes ?? Number.POSITIVE_INFINITY,
    aborted: false,
    useTT: opts.useTT !== false,
    killers: new Int32Array(MAX_PLY * 2),
    history: new Int32Array(90 * 90),
    path: new Float64Array(MAX_PLY),
    gameHashes: new Set(historyHashes),
    pvTable: new Int32Array(MAX_PLY * MAX_PLY),
    pvLen: new Int32Array(MAX_PLY),
  };

  // root legal moves
  const pseudo: MoveInt[] = [];
  generatePseudo(pos, pseudo);
  const mover = pos.sideToMove;
  const enemy = (1 - mover) as Side;
  const rootMoves: RootMove[] = [];
  for (const m of pseudo) {
    pos.makeMove(m);
    const ok = !pos.generalsFacing() && !pos.isSquareAttacked(pos.generalSq[mover], enemy);
    pos.unmakeMove(m);
    if (ok) rootMoves.push({ move: m, score: -INF });
  }
  if (rootMoves.length === 0) {
    return { move: null, scoreCp: -MATE, depth: 0, nodes: 0, pv: [], paceMs: 0 };
  }

  st.path[0] = pos.hash;
  let completedDepth = 0;
  let bestPv: MoveInt[] = [rootMoves[0].move];
  let bestScore = 0;
  // easy needs EXACT scores for every root move (the safety filter + noise
  // pick among near-best candidates, and PVS root scores are only bounds),
  // so its root children are searched with a full window. Cheap at depth 3.
  const exactRoot = difficulty === 'easy';

  for (let depth = 1; depth <= maxDepth && !st.aborted; depth++) {
    let alpha = -INF;
    const iterScores = new Map<MoveInt, number>();
    let iterBestPv: MoveInt[] | null = null;
    for (const rm of rootMoves) {
      const m = rm.move;
      pos.makeMove(m);
      const givesCheck = pos.isCheckSide(enemy);
      const score = -negamax(st, depth - 1 + (givesCheck ? 1 : 0), -INF, exactRoot ? INF : -alpha, 1);
      pos.unmakeMove(m);
      if (st.aborted) break;
      iterScores.set(m, score);
      if (score > alpha) {
        alpha = score;
        iterBestPv = [m, ...collectChildPv(st)];
      }
    }
    if (st.aborted && iterScores.size < rootMoves.length) {
      // partial iteration: keep previous completed results
      break;
    }
    // fold iteration scores into root moves and sort best-first for the
    // next iteration (also gives us ordered candidates for difficulty)
    for (const rm of rootMoves) {
      const s = iterScores.get(rm.move);
      if (s !== undefined) rm.score = s;
    }
    rootMoves.sort((a, b) => b.score - a.score);
    completedDepth = depth;
    bestScore = rootMoves[0].score;
    if (iterBestPv) bestPv = iterBestPv;
    opts.onIteration?.({
      depth,
      scoreCp: bestScore,
      nodes: st.nodes,
      pv: bestPv.map(moveToObj),
    });
    // stop early on proven mate
    if (bestScore > MATE_NEAR || bestScore < -MATE_NEAR) break;
  }

  // ---- difficulty-shaped root selection -----------------------------------
  let chosen = rootMoves[0];
  if (difficulty === 'easy' && rootMoves.length > 1 && completedDepth > 0) {
    // Human-shaped mistakes: the candidate pool is restricted FIRST to the
    // tactically safe moves — exact (quiescence-backed) root score within
    // EASY_SAFETY_CP of the best, so hanging pieces or allowing short mates
    // is impossible while any sane alternative exists — and the seeded eval
    // noise then picks among THOSE (positional misjudgment, not suicide).
    const best = rootMoves[0].score;
    const pool = rootMoves
      .filter((rm) => best - rm.score <= EASY_SAFETY_CP)
      .slice(0, EASY_POOL);
    let bestNoisy = -Infinity;
    for (const rm of pool) {
      const noisy = rm.score + (rng.next() * 2 - 1) * EASY_NOISE_CP;
      if (noisy > bestNoisy) {
        bestNoisy = noisy;
        chosen = rm;
      }
    }
  } else if (difficulty === 'medium' && rootMoves.length > 1 && completedDepth > 0) {
    // "a reasonable move, not the engine move": with probability
    // MEDIUM_SECOND_P, pick among the verified candidates ranked 2..4 that
    // hold within MEDIUM_SECOND_CP of the best. Each candidate is VERIFIED
    // with a full-window re-search — PVS root scores of non-best moves are
    // upper bounds, so an unverified pick could hide a blunder. Weighted
    // 3:2:1 toward the better candidates; near-mate scores never shaped.
    if (rng.next() < MEDIUM_SECOND_P && bestScore < MATE_NEAR) {
      const verified: RootMove[] = [];
      for (let i = 1; i < Math.min(4, rootMoves.length); i++) {
        const cand = rootMoves[i];
        if (rootMoves[0].score - cand.score > MEDIUM_SECOND_CP) break; // sorted
        pos.makeMove(cand.move);
        const givesCheck = pos.isCheckSide(enemy);
        const exact = -negamax(
          st,
          completedDepth - 1 + (givesCheck ? 1 : 0),
          -INF,
          INF,
          1,
        );
        pos.unmakeMove(cand.move);
        if (st.aborted) break;
        if (rootMoves[0].score - exact <= MEDIUM_SECOND_CP) {
          cand.score = exact;
          verified.push(cand);
        }
      }
      if (verified.length > 0) {
        const weights = [3, 2, 1];
        let total = 0;
        for (let i = 0; i < verified.length; i++) total += weights[i] ?? 1;
        let roll = rng.next() * total;
        for (let i = 0; i < verified.length; i++) {
          roll -= weights[i] ?? 1;
          if (roll <= 0) {
            chosen = verified[i];
            break;
          }
        }
      }
    }
  }

  // think pacing (advice only — nothing waits here): report the unused slice
  // of the budget so a presenting caller can hold the move until the intended
  // think time has passed. A proven mate paces to 0: humans move fast then.
  const provenMate = chosen.score >= MATE_NEAR || chosen.score <= -MATE_NEAR;
  const paceMs = provenMate ? 0 : Math.max(0, deadline - Date.now());

  const pv =
    chosen === rootMoves[0] ? bestPv.map(moveToObj) : [moveToObj(chosen.move)];
  return {
    move: moveToObj(chosen.move),
    scoreCp: chosen.score,
    depth: completedDepth,
    nodes: st.nodes,
    pv,
    paceMs,
  };
}

function collectChildPv(st: SearchState): MoveInt[] {
  const out: MoveInt[] = [];
  const len = st.pvLen[1];
  for (let i = 0; i < len; i++) out.push(st.pvTable[MAX_PLY + i]);
  return out;
}
