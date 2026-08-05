/**
 * Static evaluation — red-positive centipoints, four documented terms:
 *
 * (a) MATERIAL — soldier 100 before the river / 200 after, advisor 200,
 *     elephant 200, horse 400, cannon 450, chariot 900.
 * (b) PIECE-SQUARE TABLES — authored with xiangqi sense per type
 *     (tables + rationale live in values.ts).
 * (c) MOBILITY — 3 cp per pseudo-legal move for horse, chariot and cannon
 *     (pseudo-legal deliberately: the pin/facing filter is far too
 *     expensive at eval leaves and the ordering signal is identical).
 * (d) GENERAL SAFETY — bonus for an intact advisor+elephant shell; penalty
 *     for each enemy chariot/cannon aligned on the general's file; a heavy
 *     extra penalty for 空头炮 (enemy cannon facing the general with zero
 *     screens); penalty for a general standing on a fully open file.
 *
 * Terms (a)+(b) are maintained INCREMENTALLY on Position.base by
 * makeMove/unmakeMove (values.ts SVAL table); (c)+(d) are computed here.
 * evaluateLazySTM short-circuits the dynamic terms when the incremental
 * score is already far outside the (alpha, beta) window — |dynamic terms|
 * is bounded by LAZY_MARGIN, so the returned bound is always on the
 * correct side of the window (standard lazy-eval, fail-soft safe).
 *
 * Perfectly side-symmetric: every term is computed for red and black with
 * mirrored geometry and subtracted. Verified by mirror tests.
 */
import { FILES, PieceType, RED, Side } from '../core/types';
import { codeType, Position } from './board';

export {
  MAT_ADVISOR,
  MAT_CANNON,
  MAT_CHARIOT,
  MAT_ELEPHANT,
  MAT_HORSE,
  MAT_SOLDIER_CROSSED,
  MAT_SOLDIER_HOME,
  ORDER_VALUE,
} from './values';

const B = FILES;

// ---------------------------------------------------------------------------
// (c) mobility
// ---------------------------------------------------------------------------

const MOBILITY_CP = 3;

/** pseudo-legal destination count for one horse/chariot/cannon at `from`. */
function mobilityOf(pos: Position, from: number, type: PieceType, side: Side): number {
  const board = pos.board;
  const x = from % B;
  const y = (from / B) | 0;
  const myLow = side === RED ? 1 : 8;
  const myHigh = side === RED ? 7 : 14;
  let count = 0;
  if (type === PieceType.Horse) {
    let c: number;
    if (x < 7 && board[from + 1] === 0) {
      if (y < 9) {
        c = board[from + 2 + B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
      if (y > 0) {
        c = board[from + 2 - B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
    }
    if (x > 1 && board[from - 1] === 0) {
      if (y < 9) {
        c = board[from - 2 + B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
      if (y > 0) {
        c = board[from - 2 - B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
    }
    if (y < 8 && board[from + B] === 0) {
      if (x < 8) {
        c = board[from + 1 + 2 * B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
      if (x > 0) {
        c = board[from - 1 + 2 * B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
    }
    if (y > 1 && board[from - B] === 0) {
      if (x < 8) {
        c = board[from + 1 - 2 * B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
      if (x > 0) {
        c = board[from - 1 - 2 * B];
        if (!(c >= myLow && c <= myHigh)) count++;
      }
    }
    return count;
  }
  // chariot / cannon rays — modulo-free directional loops with precomputed
  // step counts (hot path: called at every eval leaf)
  const isCannon = type === PieceType.Cannon;
  for (let dir = 0; dir < 4; dir++) {
    const step = dir === 0 ? -1 : dir === 1 ? 1 : dir === 2 ? -B : B;
    const limit = dir === 0 ? x : dir === 1 ? 8 - x : dir === 2 ? y : 9 - y;
    let s = from;
    let jumped = false;
    for (let k = 0; k < limit; k++) {
      s += step;
      const c = board[s];
      if (!isCannon) {
        if (c === 0) {
          count++;
          continue;
        }
        if (!(c >= myLow && c <= myHigh)) count++;
        break;
      }
      if (!jumped) {
        if (c === 0) count++;
        else jumped = true;
      } else if (c !== 0) {
        if (!(c >= myLow && c <= myHigh)) count++;
        break;
      }
    }
  }
  return count;
}

// ---------------------------------------------------------------------------
// (d) general safety
// ---------------------------------------------------------------------------

const SHELL_ADVISOR_PAIR = 25;
const SHELL_ELEPHANT_PAIR = 20;
const SHELL_SINGLE = 8;
const ALIGNED_HEAVY_PENALTY = 28;
const HOLLOW_CANNON_PENALTY = 90; // 空头炮
const OPEN_FILE_GENERAL_PENALTY = 24;

function generalSafety(pos: Position, side: Side): number {
  const board = pos.board;
  const enemy = (1 - side) as Side;
  const gs = pos.generalSq[side];
  const gx = gs % B;
  let score = 0;

  // advisor/elephant shell
  let advisors = 0;
  let elephants = 0;
  const list = pos.pieceSq[side];
  const n = pos.pieceCount[side];
  for (let i = 0; i < n; i++) {
    const t = codeType(board[list[i]]);
    if (t === PieceType.Advisor) advisors++;
    else if (t === PieceType.Elephant) elephants++;
  }
  score += advisors === 2 ? SHELL_ADVISOR_PAIR : advisors === 1 ? SHELL_SINGLE : 0;
  score += elephants === 2 ? SHELL_ELEPHANT_PAIR : elephants === 1 ? SHELL_SINGLE : 0;

  // scan the general's file toward the enemy side
  const step = side === RED ? B : -B;
  const enemyChariot = 5 + enemy * 7; // 1 + side*7 + Chariot(4)
  const enemyCannon = 6 + enemy * 7;
  let piecesBetween = 0;
  let fileHasAny = false;
  for (let s = gs + step; s >= 0 && s < 90; s += step) {
    const c = board[s];
    if (c === 0) continue;
    fileHasAny = true;
    if (c === enemyChariot) score -= ALIGNED_HEAVY_PENALTY;
    else if (c === enemyCannon) {
      score -= ALIGNED_HEAVY_PENALTY;
      if (piecesBetween === 0) score -= HOLLOW_CANNON_PENALTY; // 空头炮
    }
    piecesBetween++;
  }
  // also look behind the general (toward its own edge) for the open-file term
  for (let s = gs - step; s >= 0 && s < 90; s -= step) {
    if (board[s] !== 0) {
      fileHasAny = true;
      break;
    }
  }
  if (!fileHasAny && gx >= 3 && gx <= 5) score -= OPEN_FILE_GENERAL_PENALTY;
  return score;
}

// ---------------------------------------------------------------------------
// evaluate
// ---------------------------------------------------------------------------

/** mobility + safety for one side (the non-incremental eval terms). */
function dynamicScore(pos: Position, side: Side): number {
  const board = pos.board;
  const list = pos.pieceSq[side];
  const n = pos.pieceCount[side];
  let score = 0;
  for (let i = 0; i < n; i++) {
    const s = list[i];
    const type = codeType(board[s]);
    if (type === PieceType.Horse || type === PieceType.Chariot || type === PieceType.Cannon) {
      score += MOBILITY_CP * mobilityOf(pos, s, type, side);
    }
  }
  score += generalSafety(pos, side);
  return score;
}

// ---------------------------------------------------------------------------
// eval cache — evaluate() is a pure function of the position, so results are
// memoized by zobrist hash (2^17 entries, always-replace). The mobility loops
// dominate leaf cost; qsearch revisits transposed leaves constantly.
// ---------------------------------------------------------------------------

const EC_SIZE = 1 << 17;
const EC_MASK = EC_SIZE - 1;
const ecKey = new Float64Array(EC_SIZE).fill(Number.NaN); // NaN ≠ any hash
const ecVal = new Int32Array(EC_SIZE);

/** Full static eval, red-positive centipoints. */
export function evaluate(pos: Position): number {
  const h = pos.hash;
  const i = (h & EC_MASK) >>> 0;
  if (ecKey[i] === h) return ecVal[i];
  const v = pos.base + dynamicScore(pos, RED) - dynamicScore(pos, 1);
  ecKey[i] = h;
  ecVal[i] = v;
  return v;
}

/** Eval from the side-to-move perspective (negamax convention). */
export function evaluateSTM(pos: Position): number {
  const e = evaluate(pos);
  return pos.sideToMove === RED ? e : -e;
}

/**
 * Upper bound on |dynamic terms| (mobility ≤ ~3*84 per side, safety ≤ ~230
 * per side, both sides subtracted). Used by lazy eval.
 */
export const LAZY_MARGIN = 500;

/**
 * Lazy STM eval for quiescence stand-pat: when the incremental
 * material+PST score is already ≥ beta+margin or ≤ alpha-margin, return
 * the conservative bound without computing mobility/safety. Fail-soft
 * correct because |true - cheap| ≤ LAZY_MARGIN.
 */
export function evaluateLazySTM(pos: Position, alpha: number, beta: number): number {
  const cheap = pos.sideToMove === RED ? pos.base : -pos.base;
  if (cheap - LAZY_MARGIN >= beta) return cheap - LAZY_MARGIN;
  if (cheap + LAZY_MARGIN <= alpha) return cheap + LAZY_MARGIN;
  return evaluateSTM(pos);
}
