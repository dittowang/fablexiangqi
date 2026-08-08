/**
 * WXF (World Xiangqi Federation) English move notation — labels like
 * C2=5 / H8+7 / +R-2, the international standard the English UI shows in
 * the move record.
 *
 * Mirrors hud/notation.ts buildLabel semantics exactly:
 * - Files 1..9 from each side's own right (red file = 9-x, black = x+1),
 *   both sides in arabic digits.
 * - Operator: + toward the opponent, - away, = sideways (traverse).
 * - Third token: = always names the destination file; straight movers
 *   (K R C P) use rank-step count for +/-, diagonal movers (A E H) use
 *   the destination file.
 * - Tandem pieces on one file: the from-file is replaced by a +/- PREFIX
 *   (+R = front rook, -R = rear rook), per WXF convention.
 */
import {
  PieceType,
  RED,
  sqX,
  sqY,
  type Piece,
  type RecordedMove,
  type Side,
} from '../core/types';
import { fileNumber } from './notation';

/** WXF piece letters (both armies share letters; side is implicit). */
export const WXF_LETTER: Record<PieceType, string> = {
  [PieceType.General]: 'K',
  [PieceType.Advisor]: 'A',
  [PieceType.Elephant]: 'E',
  [PieceType.Horse]: 'H',
  [PieceType.Chariot]: 'R',
  [PieceType.Cannon]: 'C',
  [PieceType.Soldier]: 'P',
};

const DIAGONAL_MOVERS = new Set<PieceType>([
  PieceType.Advisor,
  PieceType.Elephant,
  PieceType.Horse,
]);

/**
 * Build the WXF label for a move. `boardBefore` is the pre-move piece set
 * (alive flags respected), needed for the front/rear tandem prefix.
 */
export function wxfLabel(record: RecordedMove, boardBefore: readonly Piece[]): string {
  const { move, side, type } = record;
  const fx = sqX(move.from);
  const fy = sqY(move.from);
  const tx = sqX(move.to);
  const ty = sqY(move.to);
  const letter = WXF_LETTER[type];

  const dy = ty - fy;
  const forward = side === RED ? dy > 0 : dy < 0;
  const op = dy === 0 ? '=' : forward ? '+' : '-';

  const dest =
    dy === 0 || DIAGONAL_MOVERS.has(type)
      ? String(fileNumber(side, tx))
      : String(Math.abs(dy));

  // tandem: two identical pieces on the mover's file → +/- prefix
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
      return (isFront ? '+' : '-') + letter + op + dest;
    }
  }

  return letter + fileNumber(side, fx) + op + dest;
}

/**
 * WXF label for an already-recorded move WITHOUT the pre-move board.
 *
 * The HUD's move scroll holds RecordedMoves long after the position moved
 * on, so the true boardBefore is gone. Everything wxfLabel needs is
 * derivable from the record itself EXCEPT the tandem front/rear state —
 * and the record's zh label (built with the real board at move time)
 * already encodes exactly that in its 前/後 prefix. We synthesize a
 * minimal boardBefore that reproduces the tandem verdict and delegate to
 * wxfLabel, keeping one formatting source of truth.
 */
export function wxfLabelOfRecord(record: RecordedMove): string {
  const fx = sqX(record.move.from);
  const fy = sqY(record.move.from);
  const mover: Piece = {
    id: 0,
    side: record.side,
    type: record.type,
    x: fx,
    y: fy,
    alive: true,
  };
  const board: Piece[] = [mover];
  const zh = record.label;
  const isFront = zh.startsWith('前');
  const isRear = zh.startsWith('後');
  if (isFront || isRear) {
    // front = nearer the opponent: RED front has the LARGER y. Place the
    // twin one step to the mover's other side (a front mover always has a
    // rear twin behind it, so the synthetic square stays on-board).
    const towardOwnSide = record.side === RED ? -1 : 1;
    const twinY = isFront ? fy + towardOwnSide : fy - towardOwnSide;
    board.push({ ...mover, id: 1, y: twinY });
  }
  return wxfLabel(record, board);
}
