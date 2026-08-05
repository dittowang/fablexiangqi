/**
 * Traditional Chinese move notation (纵线格式) — builds labels like
 * 炮二平五 / 馬8進7 / 前俥退二.
 *
 * Convention (standard):
 * - Each side numbers the 9 files 1..9 from its OWN right. Red writes file
 *   numbers with Chinese numerals (一..九), black with arabic digits (1..9).
 *   Board files x∈[0,8] run Red's left→right, so red file = 9-x and
 *   black file = x+1.
 * - Action: 進 (toward the opponent), 退 (away), 平 (sideways).
 * - Third number: 平 always names the destination file. For straight
 *   movers (帥將俥車炮砲兵卒) 進/退 give the rank-step count; for diagonal
 *   movers (仕士相象傌馬) 進/退 give the destination file.
 * - When two identical pieces stand on the same file, the from-file is
 *   replaced by 前/後 (front = nearer the opponent).
 */
import {
  PIECE_CHARS,
  PieceType,
  RED,
  sqX,
  sqY,
  type Piece,
  type RecordedMove,
  type Side,
} from '../core/types';

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 1-based file number in `side`'s own counting (from its right). */
export function fileNumber(side: Side, x: number): number {
  return side === RED ? 9 - x : x + 1;
}

/** Render a 1..9 number in the side's numeral style. */
export function sideNumeral(side: Side, n: number): string {
  return side === RED ? CN_NUM[n - 1] : String(n);
}

const DIAGONAL_MOVERS = new Set<PieceType>([
  PieceType.Advisor,
  PieceType.Elephant,
  PieceType.Horse,
]);

/**
 * Build the traditional label for a move. `boardBefore` is the set of
 * pieces (alive flags respected) in the position the move was played from;
 * it is needed for the 前/後 tandem disambiguation.
 */
export function buildLabel(record: RecordedMove, boardBefore: readonly Piece[]): string {
  const { move, side, type } = record;
  const fx = sqX(move.from);
  const fy = sqY(move.from);
  const tx = sqX(move.to);
  const ty = sqY(move.to);
  const pieceChar = PIECE_CHARS[type][side];

  const dy = ty - fy;
  const forward = side === RED ? dy > 0 : dy < 0;
  const action = dy === 0 ? '平' : forward ? '進' : '退';

  let dest: string;
  if (dy === 0 || DIAGONAL_MOVERS.has(type)) {
    dest = sideNumeral(side, fileNumber(side, tx));
  } else {
    dest = sideNumeral(side, Math.abs(dy));
  }

  // tandem: two identical pieces on the mover's file → 前/後
  // (advisors/elephants can never legally share a file with their twin)
  if (!DIAGONAL_MOVERS.has(type) || type === PieceType.Horse) {
    const mates = boardBefore.filter(
      (p) => p.alive && p.side === side && p.type === type && p.x === fx,
    );
    if (mates.length >= 2) {
      const front = mates.reduce((a, b) =>
        side === RED ? (b.y > a.y ? b : a) : (b.y < a.y ? b : a),
      );
      const isFront = front.y === fy;
      return (isFront ? '前' : '後') + pieceChar + action + dest;
    }
  }

  return pieceChar + sideNumeral(side, fileNumber(side, fx)) + action + dest;
}
