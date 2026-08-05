/**
 * Move generation — pseudo-legal generators per piece type, plus legality
 * filtering (own general safe + generals never facing).
 *
 * Rules implemented exactly:
 * - General: 1 orthogonal step inside own palace (x 3..5, y 0..2 / 7..9).
 * - Advisor: 1 diagonal step inside own palace.
 * - Elephant: exactly 2 diagonal, blocked when the midpoint (elephant eye
 *   塞象眼) is occupied; may never cross the river.
 * - Horse: 1 orthogonal then 1 diagonal outward; blocked when the adjacent
 *   orthogonal square (horse leg 蹩马腿) is occupied.
 * - Chariot: orthogonal slider.
 * - Cannon: slides orthogonally to move; captures only by jumping exactly
 *   one screen piece of either color.
 * - Soldier: 1 forward; gains 1-step sideways after crossing the river;
 *   never moves backward.
 * - Flying general: any move that leaves the two generals on one open file
 *   is illegal (filtered by generalsFacing after make).
 *
 * Legality = make the move, verify own general is not attacked and the
 * generals do not face, unmake.
 */
import { FILES, Move, PieceType, RED, Side } from '../core/types';
import {
  codeType,
  MoveInt,
  moveToObj,
  packMove,
  Position,
} from './board';

const B = FILES; // 9

/** Append all pseudo-legal moves for the side to move onto `out`. */
export function generatePseudo(pos: Position, out: MoveInt[], capturesOnly = false): void {
  const side = pos.sideToMove;
  const board = pos.board;
  const list = pos.pieceSq[side];
  const n = pos.pieceCount[side];
  const myLow = side === RED ? 1 : 8;
  const myHigh = side === RED ? 7 : 14;

  const push = (from: number, to: number): void => {
    const cap = board[to];
    if (cap >= myLow && cap <= myHigh) return; // own piece
    if (capturesOnly && cap === 0) return;
    out.push(packMove(from, to, cap));
  };

  for (let i = 0; i < n; i++) {
    const from = list[i];
    const code = board[from];
    const type = codeType(code);
    const x = from % B;
    const y = (from / B) | 0;
    switch (type) {
      case PieceType.General: {
        // 1-step orthogonal inside own palace
        if (x > 3) push(from, from - 1);
        if (x < 5) push(from, from + 1);
        if (side === RED) {
          if (y > 0) push(from, from - B);
          if (y < 2) push(from, from + B);
        } else {
          if (y > 7) push(from, from - B);
          if (y < 9) push(from, from + B);
        }
        break;
      }
      case PieceType.Advisor: {
        // 1-step diagonal inside own palace
        const yLo = side === RED ? 0 : 7;
        const yHi = side === RED ? 2 : 9;
        for (let d = 0; d < 4; d++) {
          const dx = d & 1 ? 1 : -1;
          const dy = d & 2 ? 1 : -1;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 3 || nx > 5 || ny < yLo || ny > yHi) continue;
          push(from, nx + ny * B);
        }
        break;
      }
      case PieceType.Elephant: {
        // exactly 2 diagonal, eye must be empty, never cross the river
        const yLo = side === RED ? 0 : 5;
        const yHi = side === RED ? 4 : 9;
        for (let d = 0; d < 4; d++) {
          const dx = d & 1 ? 2 : -2;
          const dy = d & 2 ? 2 : -2;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx > 8 || ny < yLo || ny > yHi) continue;
          const eye = x + dx / 2 + (y + dy / 2) * B;
          if (board[eye] !== 0) continue; // 塞象眼
          push(from, nx + ny * B);
        }
        break;
      }
      case PieceType.Horse: {
        // 1 orthogonal + 1 diagonal, leg must be empty (蹩马腿)
        // leg right
        if (x < 7 && board[from + 1] === 0) {
          if (y < 9) push(from, from + 2 + B);
          if (y > 0) push(from, from + 2 - B);
        }
        // leg left
        if (x > 1 && board[from - 1] === 0) {
          if (y < 9) push(from, from - 2 + B);
          if (y > 0) push(from, from - 2 - B);
        }
        // leg up
        if (y < 8 && board[from + B] === 0) {
          if (x < 8) push(from, from + 1 + 2 * B);
          if (x > 0) push(from, from - 1 + 2 * B);
        }
        // leg down
        if (y > 1 && board[from - B] === 0) {
          if (x < 8) push(from, from + 1 - 2 * B);
          if (x > 0) push(from, from - 1 - 2 * B);
        }
        break;
      }
      case PieceType.Chariot: {
        for (let dir = 0; dir < 4; dir++) {
          const step = dir === 0 ? -1 : dir === 1 ? 1 : dir === 2 ? -B : B;
          const limit = dir === 0 ? x : dir === 1 ? 8 - x : dir === 2 ? y : 9 - y;
          let s = from;
          for (let k = 0; k < limit; k++) {
            s += step;
            const c = board[s];
            if (c === 0) {
              if (!capturesOnly) out.push(packMove(from, s, 0));
              continue;
            }
            if (!(c >= myLow && c <= myHigh)) out.push(packMove(from, s, c));
            break;
          }
        }
        break;
      }
      case PieceType.Cannon: {
        for (let dir = 0; dir < 4; dir++) {
          const step = dir === 0 ? -1 : dir === 1 ? 1 : dir === 2 ? -B : B;
          const limit = dir === 0 ? x : dir === 1 ? 8 - x : dir === 2 ? y : 9 - y;
          let s = from;
          let jumped = false;
          for (let k = 0; k < limit; k++) {
            s += step;
            const c = board[s];
            if (!jumped) {
              if (c === 0) {
                if (!capturesOnly) out.push(packMove(from, s, 0));
              } else {
                jumped = true; // first blocker = screen, keep scanning
              }
            } else if (c !== 0) {
              // capture over exactly one screen
              if (!(c >= myLow && c <= myHigh)) out.push(packMove(from, s, c));
              break;
            }
          }
        }
        break;
      }
      case PieceType.Soldier: {
        if (side === RED) {
          if (y < 9) push(from, from + B);
          if (y >= 5) {
            if (x > 0) push(from, from - 1);
            if (x < 8) push(from, from + 1);
          }
        } else {
          if (y > 0) push(from, from - B);
          if (y <= 4) {
            if (x > 0) push(from, from - 1);
            if (x < 8) push(from, from + 1);
          }
        }
        break;
      }
    }
  }
}

/**
 * True if `m` (pseudo-legal for pos.sideToMove) is legal: after making it
 * the mover's general is not attacked and the generals do not face.
 */
export function isLegal(pos: Position, m: MoveInt): boolean {
  const mover = pos.sideToMove;
  pos.makeMove(m);
  const ok =
    !pos.generalsFacing() &&
    !pos.isSquareAttacked(pos.generalSq[mover], (1 - mover) as Side);
  pos.unmakeMove(m);
  return ok;
}

/** All fully-legal moves for the side to move (packed ints). */
export function generateLegal(pos: Position): MoveInt[] {
  const pseudo: MoveInt[] = [];
  generatePseudo(pos, pseudo);
  const legal: MoveInt[] = [];
  for (const m of pseudo) if (isLegal(pos, m)) legal.push(m);
  return legal;
}

/** True if the side to move has at least one legal move. */
export function hasLegalMove(pos: Position): boolean {
  const pseudo: MoveInt[] = [];
  generatePseudo(pos, pseudo);
  for (const m of pseudo) if (isLegal(pos, m)) return true;
  return false;
}

/** Legal destination moves from one square, as core Move objects (UI). */
export function legalMovesFrom(pos: Position, from: number): Move[] {
  const out: Move[] = [];
  for (const m of generateLegal(pos)) {
    if (moveFromOf(m) === from) out.push(moveToObj(m));
  }
  return out;
}

function moveFromOf(m: MoveInt): number {
  return m & 127;
}

/** All legal moves as core Move objects. */
export function legalMoves(pos: Position): Move[] {
  return generateLegal(pos).map(moveToObj);
}
