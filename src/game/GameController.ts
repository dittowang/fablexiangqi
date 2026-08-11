/**
 * GameController — the match state machine. Owns the logical Position,
 * the stable piece-id list bound to 3D units, the engine worker, rule
 * adjudication, persistence and phase heuristics. Talks to the rest of
 * the game exclusively through the event bus + UnitManager promises.
 */
import {
  Position,
  adjudicate,
  legalMoves,
  legalMovesFrom,
  objToMove,
  searchMove,
  type MoveCheckFlag,
} from '../engine';
import { buildLabel } from '../hud/notation';
import { AI_TIME, PHASE } from '../core/config';
import { isHandheld } from '../core/device';
import { bus } from '../core/events';
import { parseFen, START_FEN } from '../core/notation';
import { Rng } from '../core/rng';
import {
  BLACK,
  RED,
  moveEq,
  sqX,
  sqY,
  type Difficulty,
  type GameResult,
  type MatchPhase,
  type Move,
  type Piece,
  type RecordedMove,
  type Side,
  type WorkerRequest,
  type WorkerResponse,
} from '../core/types';
import { annotateMove } from './annotate';
import { clearMatch, loadMatch, saveMatch } from './persistence';
import type { UnitManager } from './UnitManager';

export class GameController {
  difficulty: Difficulty = 'medium';
  soundOn = true;
  /** human plays Red (Han) */
  readonly humanSide: Side = RED;

  private pos: Position = Position.fromFen(START_FEN);
  /** the position `records` are relative to (SearchRequest contract: the
   *  worker replays `history` on top of `fen`, so fen must be the BASE) */
  private baseFen: string = START_FEN;
  private pieces: Piece[] = [];
  private records: RecordedMove[] = [];
  private hashHistory: number[] = [];
  private checkFlags: MoveCheckFlag[] = [];
  private pliesSinceCapture = 0;
  private result: GameResult | null = null;
  private phase: MatchPhase = 'development';
  private captureCount = 0;
  private selected: Piece | null = null;
  private busy = false; // an animation or AI turn is in flight
  private worker: Worker | null = null;
  private searching = false; // a worker search is in flight (busy stays false)
  private reqId = 1;
  private aiSeedRng = new Rng(20260806);
  private started = false;

  constructor(private units: UnitManager) {
    bus.on('ui:takeback', () => void this.takeback());
    bus.on('ui:hint', () => void this.hint());
    bus.on('ui:sound', ({ on }) => {
      this.soundOn = on;
      this.persist();
    });
  }

  // -------------------------------------------------------------------------
  // lifecycle
  // -------------------------------------------------------------------------

  hasSave(): boolean {
    return loadMatch() !== null;
  }

  newGame(difficulty: Difficulty, opts: { resume?: boolean } = {}): void {
    const save = opts.resume ? loadMatch() : null;
    this.difficulty = save?.difficulty ?? difficulty;
    if (save) this.soundOn = save.soundOn;
    this.pos = Position.fromFen(START_FEN);
    this.baseFen = START_FEN;
    this.pieces = parseFen(START_FEN).pieces;
    this.records = [];
    this.hashHistory = [this.pos.hash];
    this.checkFlags = [];
    this.pliesSinceCapture = 0;
    this.result = null;
    this.phase = 'development';
    this.captureCount = 0;
    this.selected = null;
    this.busy = false;
    this.started = true;
    this.units.setPieces(this.pieces);
    bus.emit('game:new', { difficulty: this.difficulty, resumed: !!save });
    bus.emit('game:phase', { phase: this.phase });
    bus.emit('eval:update', { scoreCp: 0 });
    if (save) {
      // replay silently (snap), restoring all counters
      for (const m of save.moves) {
        const legal = legalMoves(this.pos).find((x) => x.from === m.from && x.to === m.to);
        if (!legal) break; // corrupted save — stop replaying
        this.applyLogical(legal, { snap: true });
      }
      this.units.setPieces(this.pieces);
      this.refreshCheckHighlight();
      if (this.pos.sideToMove !== this.humanSide && !this.result) void this.aiTurn();
    }
  }

  state(): {
    fen: string;
    moveCount: number;
    phase: MatchPhase;
    result: string | null;
    sideToMove: Side;
  } {
    return {
      fen: this.pos.toFen(),
      moveCount: this.records.length,
      phase: this.phase,
      result: this.result ? `${this.result.winner}:${this.result.reason}` : null,
      sideToMove: this.pos.sideToMove,
    };
  }

  records_(): readonly RecordedMove[] {
    return this.records;
  }
  resultOf(): GameResult | null {
    return this.result;
  }
  isBusy(): boolean {
    return this.busy;
  }

  /** capture-harness position injection (clears history/records) */
  setPosition(fen: string): void {
    // fail fast on impossible piece counts: the engine's per-side piece
    // lists hold at most 16 squares (the legal xiangqi maximum), and a
    // 17-piece side silently corrupts them on the first capture
    const parsed = parseFen(fen);
    const counts = [0, 0];
    for (const p of parsed.pieces) counts[p.side]++;
    if (counts[0] > 16 || counts[1] > 16) {
      throw new Error(`setPosition: illegal FEN — ${counts[0]} red / ${counts[1]} black pieces (max 16 per side)`);
    }
    // reset listeners (HUD move scroll, eval bar) exactly like a fresh match
    bus.emit('game:new', { difficulty: this.difficulty, resumed: false });
    this.pos = Position.fromFen(fen);
    this.baseFen = this.pos.toFen(); // normalized
    this.pieces = parsed.pieces;
    this.records = [];
    this.hashHistory = [this.pos.hash];
    this.checkFlags = [];
    this.pliesSinceCapture = 0;
    this.result = null;
    this.selected = null;
    this.busy = false;
    this.started = true;
    this.units.setPieces(this.pieces);
    this.refreshCheckHighlight();
  }

  // -------------------------------------------------------------------------
  // selection + human moves
  // -------------------------------------------------------------------------

  legalTargets(square: number): number[] {
    if (this.result) return [];
    return legalMovesFrom(this.pos, square).map((m) => m.to);
  }

  pieceAt(x: number, y: number): Piece | null {
    for (const p of this.pieces) if (p.alive && p.x === x && p.y === y) return p;
    return null;
  }

  clickSquare(square: number): void {
    if (this.result || this.busy || !this.started) return;
    if (this.pos.sideToMove !== this.humanSide) return;
    const x = sqX(square);
    const y = sqY(square);
    const p = this.pieceAt(x, y);
    if (this.selected) {
      const from = this.selected.x + this.selected.y * 9;
      if (p && p.side === this.humanSide) {
        // reselect own piece
        this.select(p);
        return;
      }
      const legal = legalMovesFrom(this.pos, from).find((m) => m.to === square);
      if (legal) {
        this.select(null);
        void this.playMove(legal, false);
      }
      // illegal destination: do nothing (legal squares are already lit)
      return;
    }
    if (p && p.side === this.humanSide) this.select(p);
  }

  hoverSquare(square: number | null): void {
    const p =
      square === null ? null : this.pieceAt(sqX(square), sqY(square));
    bus.emit('hover', { square, piece: p });
  }

  private select(p: Piece | null): void {
    this.selected = p;
    bus.emit('select', {
      piece: p,
      legalTargets: p ? this.legalTargets(p.x + p.y * 9) : [],
    });
  }

  // -------------------------------------------------------------------------
  // move application
  // -------------------------------------------------------------------------

  /** Apply a legal move logically (records, counters, adjudication). */
  private applyLogical(move: Move, opts: { snap?: boolean } = {}): RecordedMove {
    const mover = this.pieceAt(sqX(move.from), sqY(move.from))!;
    const victim = this.pieceAt(sqX(move.to), sqY(move.to));
    const label = buildLabel(
      { move, side: mover.side, type: mover.type, label: '', check: false, evalAfter: NaN },
      this.pieces.filter((p) => p.alive),
    );
    this.pos.makeMove(objToMove(this.pos, move));
    mover.x = sqX(move.to);
    mover.y = sqY(move.to);
    if (victim) {
      victim.alive = false;
      this.captureCount++;
      this.pliesSinceCapture = 0;
    } else {
      this.pliesSinceCapture++;
    }
    const check = this.pos.isCheckSide(this.pos.sideToMove);
    this.hashHistory.push(this.pos.hash);
    this.checkFlags.push({ side: mover.side, check });
    const record: RecordedMove = {
      move,
      side: mover.side,
      type: mover.type,
      label,
      check,
      evalAfter: NaN,
    };
    this.records.push(record);
    if (!opts.snap) this.persist();

    // adjudication
    this.result = adjudicate(this.pos, this.hashHistory, this.checkFlags, this.pliesSinceCapture);
    return record;
  }

  /** Apply a legal move instantly (capture harness, replays). */
  snapMove(move: Move): void {
    this.applyLogical(move, { snap: true });
    this.units.setPieces(this.pieces);
    this.refreshCheckHighlight();
    if (this.result) this.finish();
  }

  /** Play a move with animation + events. */
  async playMove(move: Move, byAi: boolean): Promise<void> {
    if (this.busy || this.result) return;
    this.busy = true;
    const mover = this.pieceAt(sqX(move.from), sqY(move.from))!;
    const victim = this.pieceAt(sqX(move.to), sqY(move.to));
    const record = this.applyLogical(move);
    bus.emit('move:made', {
      move,
      piece: { ...mover },
      captured: victim ? { ...victim } : null,
      byAi,
      check: record.check,
      record,
    });
    this.updatePhase();
    await this.units.animateMove(mover.id, mover.x, mover.y, victim ? victim.id : null);
    bus.emit('move:animEnd', { move });
    this.refreshCheckHighlight();
    this.busy = false;

    if (this.result) {
      this.finish();
      return;
    }
    if (this.pos.sideToMove !== this.humanSide) void this.aiTurn();
  }

  private refreshCheckHighlight(): void {
    const stm = this.pos.sideToMove;
    if (this.pos.isCheckSide(stm)) {
      const g = this.pieces.find((p) => p.alive && p.side === stm && p.type === 0)!;
      bus.emit('check', { side: stm, generalSquare: g.x + g.y * 9 });
    } else {
      bus.emit('check:cleared', { side: stm });
    }
  }

  private finish(): void {
    if (!this.result) return;
    clearMatch();
    this.units.endPose(this.result.winner);
    bus.emit('game:end', { result: this.result });
  }

  private updatePhase(): void {
    const alive = this.pieces.filter((p) => p.alive).length;
    let phase: MatchPhase;
    if (this.records.length < PHASE.developmentPlies) phase = 'development';
    else if (alive <= PHASE.endgamePieceCount) phase = 'endgame';
    else phase = 'middlegame';
    if (phase !== this.phase) {
      this.phase = phase;
      bus.emit('game:phase', { phase });
    }
  }

  forcePhase(phase: MatchPhase | null): void {
    if (phase) {
      this.phase = phase;
      bus.emit('game:phase', { phase });
    }
  }

  // -------------------------------------------------------------------------
  // AI
  // -------------------------------------------------------------------------

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../engine/worker.ts', import.meta.url), {
        type: 'module',
      });
    }
    return this.worker;
  }

  async aiTurn(): Promise<void> {
    // `searching` guards the worker-search window, where `busy` is still
    // false: a second aiTurn entering here would search the same position
    // and later apply a stale move whose from-square is empty (crash).
    if (this.result || this.busy || this.searching) return;
    this.searching = true;
    const side = this.pos.sideToMove;
    const reqId = this.reqId++;
    const req: WorkerRequest = {
      kind: 'search',
      reqId,
      // SearchRequest contract: `history` = moves played SINCE `fen`; the
      // worker replays them on top of it to reach the search root (and to
      // collect repetition hashes) — so fen must be the game's base, never
      // the current position (that would replay the game twice)
      fen: this.baseFen,
      history: this.records.map((r) => r.move),
      timeMs: AI_TIME[this.difficulty],
      difficulty: this.difficulty,
      seed: (this.aiSeedRng.next() * 0x7fffffff) | 0,
      // a phone clamps the think budget (engine/worker HANDHELD_MAX_THINK_MS):
      // 2.6 s of flat-out alpha-beta is heat and battery on a handheld, and a
      // player holding a phone reads a long wait as a hang, not as depth.
      // Evaluated per request, never latched — a tablet may rotate or a
      // window may be resized between moves.
      handheld: isHandheld(),
    };
    const worker = this.ensureWorker();
    const done = await new Promise<WorkerResponse & { kind: 'done' }>((resolve) => {
      const onMsg = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        if (msg.reqId !== reqId) return;
        if (msg.kind === 'info') {
          bus.emit('ai:thinking', { depth: msg.depth, scoreCp: msg.scoreCp, nodes: msg.nodes });
        } else {
          worker.removeEventListener('message', onMsg);
          resolve(msg);
        }
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage(req);
    });
    this.searching = false; // playMove takes over via `busy`
    bus.emit('ai:done', {});
    if (done.best === null) {
      // no legal move: adjudicate (stalemate/mate handled there)
      this.result = adjudicate(this.pos, this.hashHistory, this.checkFlags, this.pliesSinceCapture);
      this.finish();
      return;
    }
    // the position may have been replaced while the worker searched
    // (harness setPosition / newGame): a stale best move must never apply
    const best = legalMoves(this.pos).find((m) => moveEq(m, done.best!));
    if (!best) {
      console.error('[ai] dropped stale/illegal best move', JSON.stringify(done.best), this.pos.toFen());
      return;
    }
    // red-positive eval for the HUD ink bar
    const redScore = side === RED ? done.scoreCp : -done.scoreCp;
    bus.emit('eval:update', { scoreCp: redScore });
    const rec = this.records;
    await this.playMove(best, true);
    if (rec.length > 0) rec[rec.length - 1].evalAfter = redScore;
  }

  // -------------------------------------------------------------------------
  // assistance
  // -------------------------------------------------------------------------

  async hint(): Promise<void> {
    if (this.result || this.busy || this.pos.sideToMove !== this.humanSide) return;
    // shallow synchronous search on the main thread is fine at this budget
    const r = searchMove(this.pos.clone(), this.hashHistory, {
      timeMs: 320,
      seed: 7,
      difficulty: 'hard',
      useBook: true,
    });
    if (r.move) bus.emit('hint', { move: r.move });
  }

  async takeback(): Promise<void> {
    if (this.busy || this.records.length === 0) return;
    // undo to the human's previous turn: 2 plies if AI just replied, else 1
    const undo = this.records.length >= 2 && this.records[this.records.length - 1].side !== this.humanSide
      ? 2
      : 1;
    const keep = this.records.slice(0, this.records.length - undo).map((r) => r.move);
    const diff = this.difficulty;
    const sound = this.soundOn;
    this.newGameSilent(diff);
    this.soundOn = sound;
    for (const m of keep) {
      const legal = legalMoves(this.pos).find((x) => x.from === m.from && x.to === m.to);
      if (!legal) break;
      this.applyLogical(legal, { snap: true });
    }
    this.units.setPieces(this.pieces);
    this.refreshCheckHighlight();
    this.persist();
    bus.emit('move:undone', { plies: undo });
    bus.emit('eval:update', { scoreCp: 0 });
  }

  private newGameSilent(difficulty: Difficulty): void {
    this.difficulty = difficulty;
    this.pos = Position.fromFen(START_FEN);
    this.baseFen = START_FEN;
    this.pieces = parseFen(START_FEN).pieces;
    this.records = [];
    this.hashHistory = [this.pos.hash];
    this.checkFlags = [];
    this.pliesSinceCapture = 0;
    this.result = null;
    this.selected = null;
    this.busy = false;
  }

  private persist(): void {
    saveMatch(
      this.difficulty,
      this.records.map((r) => r.move),
      this.soundOn,
    );
  }
}
