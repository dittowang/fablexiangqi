/**
 * Position — the engine's board representation.
 *
 * - `board`: Int8Array(90), 0 = empty, else piece code 1 + side*7 + type
 *   (red 1..7, black 8..14, type order = core PieceType enum).
 * - piece lists per side (`pieceSq[side]` = square indices, packed, order
 *   unstable) so movegen never scans all 90 squares.
 * - incremental Zobrist hash (zobrist.ts) maintained by makeMove/unmakeMove.
 * - fromFen/toFen delegate square semantics to core/notation so engine and
 *   UI always agree.
 *
 * Moves are packed ints for speed inside the engine:
 *   move = from | (to << 7) | (capturedCode << 14)
 * `moveToObj`/`objToMove` convert at the public API boundary (core Move).
 *
 * Pure TS: no DOM, no three.js — runs in the worker, on the main thread and
 * under vitest.
 */
import {
  BLACK,
  FILES,
  Move,
  Piece,
  PieceType,
  RED,
  Side,
  sqX,
  sqY,
} from '../core/types';
import { parseFen, toFen as fenOf } from '../core/notation';
import {
  combineHash,
  ZOB_HI,
  ZOB_LO,
  ZOB_SIDE_HI,
  ZOB_SIDE_LO,
} from './zobrist';
import { SVAL } from './values';

// ---------------------------------------------------------------------------
// packed move helpers
// ---------------------------------------------------------------------------

export type MoveInt = number;

export function packMove(from: number, to: number, capturedCode: number): MoveInt {
  return from | (to << 7) | (capturedCode << 14);
}
export function moveFrom(m: MoveInt): number {
  return m & 127;
}
export function moveTo(m: MoveInt): number {
  return (m >> 7) & 127;
}
export function moveCapCode(m: MoveInt): number {
  return (m >> 14) & 15;
}

export function codeSide(code: number): Side {
  return code <= 7 ? RED : BLACK;
}
export function codeType(code: number): PieceType {
  return ((code - 1) % 7) as PieceType;
}
export function pieceCode(side: Side, type: PieceType): number {
  return 1 + side * 7 + type;
}

export function moveToObj(m: MoveInt): Move {
  const cap = moveCapCode(m);
  return { from: moveFrom(m), to: moveTo(m), captured: cap === 0 ? -1 : codeType(cap) };
}

/** Convert a core Move (from/to squares) into a packed move on `pos`. */
export function objToMove(pos: Position, mv: Move): MoveInt {
  return packMove(mv.from, mv.to, pos.board[mv.to]);
}

// ---------------------------------------------------------------------------
// Position
// ---------------------------------------------------------------------------

const GENERAL_RED = pieceCode(RED, PieceType.General);
const GENERAL_BLACK = pieceCode(BLACK, PieceType.General);

/** Horse destination offsets (dx,dy) paired with the leg square offset. */
const HORSE_DELTAS: ReadonlyArray<readonly [number, number, number, number]> = [
  // [dx, dy, legDx, legDy]
  [1, 2, 0, 1],
  [-1, 2, 0, 1],
  [1, -2, 0, -1],
  [-1, -2, 0, -1],
  [2, 1, 1, 0],
  [2, -1, 1, 0],
  [-2, 1, -1, 0],
  [-2, -1, -1, 0],
];

export class Position {
  /** 0 = empty, else piece code (1..14). */
  board = new Int8Array(90);
  sideToMove: Side = RED;
  /** general square per side. */
  generalSq = new Int32Array(2);
  /** packed piece squares per side + count. */
  pieceSq: [Int32Array, Int32Array] = [new Int32Array(16), new Int32Array(16)];
  pieceCount: [number, number] = [0, 0];
  /** incremental material+PST score, red-positive (see values.ts SVAL). */
  base = 0;
  private hashLo = 0;
  private hashHi = 0;

  /** 53-bit position hash (includes side to move). */
  get hash(): number {
    return combineHash(this.hashLo, this.hashHi);
  }

  static fromFen(fen: string): Position {
    const pos = new Position();
    const parsed = parseFen(fen);
    for (const p of parsed.pieces) {
      const s = p.x + p.y * FILES;
      pos.board[s] = pieceCode(p.side, p.type);
      if (p.type === PieceType.General) pos.generalSq[p.side] = s;
    }
    pos.sideToMove = parsed.sideToMove;
    pos.rebuildLists();
    pos.rebuildHash();
    return pos;
  }

  toFen(): string {
    return fenOf(this.pieces(), this.sideToMove);
  }

  /** Piece[] view (ids assigned like parseFen for determinism). */
  pieces(): Piece[] {
    return parseFen(this.toFenBoardOnly()).pieces;
  }

  private toFenBoardOnly(): string {
    // build via notation.toFen with throwaway ids
    const list: Piece[] = [];
    for (let s = 0; s < 90; s++) {
      const c = this.board[s];
      if (c === 0) continue;
      list.push({
        id: 0,
        side: codeSide(c),
        type: codeType(c),
        x: sqX(s),
        y: sqY(s),
        alive: true,
      });
    }
    return fenOf(list, this.sideToMove);
  }

  clone(): Position {
    const p = new Position();
    p.board.set(this.board);
    p.sideToMove = this.sideToMove;
    p.generalSq.set(this.generalSq);
    p.pieceSq[0].set(this.pieceSq[0]);
    p.pieceSq[1].set(this.pieceSq[1]);
    p.pieceCount = [this.pieceCount[0], this.pieceCount[1]];
    p.base = this.base;
    p.hashLo = this.hashLo;
    p.hashHi = this.hashHi;
    return p;
  }

  rebuildLists(): void {
    this.pieceCount = [0, 0];
    this.base = 0;
    for (let s = 0; s < 90; s++) {
      const c = this.board[s];
      if (c === 0) continue;
      const side = codeSide(c);
      this.pieceSq[side][this.pieceCount[side]++] = s;
      this.base += SVAL[(c - 1) * 90 + s];
      if (c === GENERAL_RED) this.generalSq[RED] = s;
      if (c === GENERAL_BLACK) this.generalSq[BLACK] = s;
    }
  }

  rebuildHash(): void {
    this.hashLo = 0;
    this.hashHi = 0;
    for (let s = 0; s < 90; s++) {
      const c = this.board[s];
      if (c === 0) continue;
      const idx = (c - 1) * 90 + s;
      this.hashLo ^= ZOB_LO[idx];
      this.hashHi ^= ZOB_HI[idx];
    }
    if (this.sideToMove === BLACK) {
      this.hashLo ^= ZOB_SIDE_LO;
      this.hashHi ^= ZOB_SIDE_HI;
    }
  }

  /** Apply a packed move. The captured code MUST match board[to]. */
  makeMove(m: MoveInt): void {
    const from = m & 127;
    const to = (m >> 7) & 127;
    const cap = (m >> 14) & 15;
    const pc = this.board[from];
    const side = codeSide(pc);
    const fromIdx = (pc - 1) * 90 + from;
    const toIdx = (pc - 1) * 90 + to;
    this.hashLo ^= ZOB_LO[fromIdx] ^ ZOB_LO[toIdx];
    this.hashHi ^= ZOB_HI[fromIdx] ^ ZOB_HI[toIdx];
    this.base += SVAL[toIdx] - SVAL[fromIdx];
    if (cap !== 0) {
      const capIdx = (cap - 1) * 90 + to;
      this.hashLo ^= ZOB_LO[capIdx];
      this.hashHi ^= ZOB_HI[capIdx];
      this.base -= SVAL[capIdx];
      this.removeFromList(codeSide(cap), to);
    }
    this.board[to] = pc;
    this.board[from] = 0;
    this.replaceInList(side, from, to);
    if (pc === GENERAL_RED) this.generalSq[RED] = to;
    else if (pc === GENERAL_BLACK) this.generalSq[BLACK] = to;
    this.sideToMove = (1 - this.sideToMove) as Side;
    this.hashLo ^= ZOB_SIDE_LO;
    this.hashHi ^= ZOB_SIDE_HI;
  }

  /** Reverse a move previously applied with makeMove. */
  unmakeMove(m: MoveInt): void {
    const from = m & 127;
    const to = (m >> 7) & 127;
    const cap = (m >> 14) & 15;
    const pc = this.board[to];
    const side = codeSide(pc);
    const fromIdx = (pc - 1) * 90 + from;
    const toIdx = (pc - 1) * 90 + to;
    this.hashLo ^= ZOB_LO[fromIdx] ^ ZOB_LO[toIdx];
    this.hashHi ^= ZOB_HI[fromIdx] ^ ZOB_HI[toIdx];
    this.base -= SVAL[toIdx] - SVAL[fromIdx];
    this.board[from] = pc;
    this.board[to] = cap;
    this.replaceInList(side, to, from);
    if (cap !== 0) {
      const capIdx = (cap - 1) * 90 + to;
      this.hashLo ^= ZOB_LO[capIdx];
      this.hashHi ^= ZOB_HI[capIdx];
      this.base += SVAL[capIdx];
      const capSide = codeSide(cap);
      this.pieceSq[capSide][this.pieceCount[capSide]++] = to;
    }
    if (pc === GENERAL_RED) this.generalSq[RED] = from;
    else if (pc === GENERAL_BLACK) this.generalSq[BLACK] = from;
    this.sideToMove = (1 - this.sideToMove) as Side;
    this.hashLo ^= ZOB_SIDE_LO;
    this.hashHi ^= ZOB_SIDE_HI;
  }

  /** Null move: pass the turn (search-only; flips side + side hash key). */
  makeNull(): void {
    this.sideToMove = (1 - this.sideToMove) as Side;
    this.hashLo ^= ZOB_SIDE_LO;
    this.hashHi ^= ZOB_SIDE_HI;
  }
  unmakeNull(): void {
    this.makeNull();
  }

  private removeFromList(side: Side, s: number): void {
    const list = this.pieceSq[side];
    const n = this.pieceCount[side];
    for (let i = 0; i < n; i++) {
      if (list[i] === s) {
        list[i] = list[n - 1];
        this.pieceCount[side] = n - 1;
        return;
      }
    }
  }

  private replaceInList(side: Side, from: number, to: number): void {
    const list = this.pieceSq[side];
    const n = this.pieceCount[side];
    for (let i = 0; i < n; i++) {
      if (list[i] === from) {
        list[i] = to;
        return;
      }
    }
  }

  /** True if the two generals face each other on an open file. */
  generalsFacing(): boolean {
    const r = this.generalSq[RED];
    const b = this.generalSq[BLACK];
    const rx = r % FILES;
    if (rx !== b % FILES) return false;
    for (let s = r + FILES; s < b; s += FILES) {
      if (this.board[s] !== 0) return false;
    }
    return true;
  }

  /** True if `side`'s general is attacked by an enemy piece. */
  isCheckSide(side: Side): boolean {
    return this.isSquareAttacked(this.generalSq[side], (1 - side) as Side);
  }

  /**
   * True if square `target` is attacked by a piece of `by` (soldier, horse,
   * chariot, cannon; the flying-general "attack" is handled separately by
   * generalsFacing during legality filtering, since legal positions never
   * contain facing generals).
   */
  isSquareAttacked(target: number, by: Side): boolean {
    const tx = target % FILES;
    const ty = (target / FILES) | 0;
    const board = this.board;
    const soldier = pieceCode(by, PieceType.Soldier);
    // soldier: attacks 1 forward (toward enemy), plus sideways after river.
    // A red soldier at (x, y) attacks (x, y+1): so target is attacked from
    // (tx, ty-1) by red, (tx, ty+1) by black.
    const behindY = by === RED ? ty - 1 : ty + 1;
    if (behindY >= 0 && behindY <= 9 && board[tx + behindY * FILES] === soldier) return true;
    // sideways attacker must itself have crossed the river (same rank as target)
    const crossed = by === RED ? ty >= 5 : ty <= 4;
    if (crossed) {
      if (tx > 0 && board[target - 1] === soldier) return true;
      if (tx < 8 && board[target + 1] === soldier) return true;
    }
    // horse: an enemy horse at target+(dx,dy) attacks target if the leg
    // square (horse pos minus the double-step component) is empty.
    const horse = pieceCode(by, PieceType.Horse);
    for (let i = 0; i < 8; i++) {
      const d = HORSE_DELTAS[i];
      const hx = tx + d[0];
      const hy = ty + d[1];
      if (hx < 0 || hx > 8 || hy < 0 || hy > 9) continue;
      if (board[hx + hy * FILES] !== horse) continue;
      // leg of a horse at (hx,hy) moving to (tx,ty): one orthogonal step
      // from the horse toward the target along the double axis.
      const legX = hx - (d[0] === 2 ? 1 : d[0] === -2 ? -1 : 0);
      const legY = hy - (d[1] === 2 ? 1 : d[1] === -2 ? -1 : 0);
      if (board[legX + legY * FILES] === 0) return true;
    }
    // chariot / cannon rays — modulo-free directional loops (hot path)
    const chariot = pieceCode(by, PieceType.Chariot);
    const cannon = pieceCode(by, PieceType.Cannon);
    // four directions: -1 (left), +1 (right), -9 (down), +9 (up)
    for (let dir = 0; dir < 4; dir++) {
      const step = dir === 0 ? -1 : dir === 1 ? 1 : dir === 2 ? -FILES : FILES;
      const limit = dir === 0 ? tx : dir === 1 ? 8 - tx : dir === 2 ? ty : 9 - ty;
      let s = target;
      let screens = 0;
      for (let k = 0; k < limit; k++) {
        s += step;
        const c = board[s];
        if (c === 0) continue;
        if (screens === 0) {
          if (c === chariot) return true;
          screens = 1;
        } else {
          if (c === cannon) return true;
          break;
        }
      }
    }
    return false;
  }
}
