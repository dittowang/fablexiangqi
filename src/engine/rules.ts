/**
 * Game-end adjudication (xiangqi rules, not western chess):
 *
 * - No legal moves → the side to move LOSES: reason 'checkmate' if it is
 *   in check, 'stalemate' (困毙) if not — stalemate is a LOSS, never a draw.
 * - Third repetition of a position → look at the repetition cycle (from the
 *   first occurrence of the repeated position to now): if every move by
 *   exactly one side inside the cycle delivered check, that side LOSES
 *   ('perpetual-check'); if both sides only checked, or neither did,
 *   it is a draw ('repetition').
 * - 120 plies (60 moves by both sides) with no capture → draw
 *   ('sixty-move').
 *
 * Handles bare-general and other degenerate endings without throwing:
 * missing history entries simply make repetition unadjudicable this ply.
 */
import { GameResult, Side } from '../core/types';
import { Position } from './board';
import { hasLegalMove } from './movegen';

/** One played move with the side that played it and whether it gave check. */
export interface MoveCheckFlag {
  side: Side;
  check: boolean;
}

/**
 * Adjudicate the position, or return null if the game continues.
 *
 * @param pos current position (side to move = side about to play)
 * @param hashHistory zobrist hashes of every position reached so far,
 *        oldest first, INCLUDING the current position as the last entry.
 * @param moveHistory played moves with check flags; moveHistory[i] is the
 *        move that transformed hashHistory[i] into hashHistory[i+1].
 * @param pliesSinceCapture plies played since the last capture.
 */
export function adjudicate(
  pos: Position,
  hashHistory: readonly number[],
  moveHistory: readonly MoveCheckFlag[],
  pliesSinceCapture: number,
): GameResult | null {
  const mover = pos.sideToMove;

  // 1) no legal moves — mate or stalemate, both lose
  if (!hasLegalMove(pos)) {
    return {
      winner: (1 - mover) as Side,
      reason: pos.isCheckSide(mover) ? 'checkmate' : 'stalemate',
    };
  }

  // 2) third repetition
  if (hashHistory.length > 0) {
    const current = hashHistory[hashHistory.length - 1];
    const occurrences: number[] = [];
    for (let i = 0; i < hashHistory.length; i++) {
      if (hashHistory[i] === current) occurrences.push(i);
    }
    if (occurrences.length >= 3) {
      // repetition cycle: from the first occurrence to now
      const start = occurrences[0];
      const end = hashHistory.length - 1; // moves start..end-1 are in-cycle
      let redMoves = 0;
      let redChecks = 0;
      let blackMoves = 0;
      let blackChecks = 0;
      for (let i = start; i < end && i < moveHistory.length; i++) {
        const mv = moveHistory[i];
        if (!mv) continue;
        if (mv.side === 0) {
          redMoves++;
          if (mv.check) redChecks++;
        } else {
          blackMoves++;
          if (mv.check) blackChecks++;
        }
      }
      const redPerpetual = redMoves > 0 && redChecks === redMoves;
      const blackPerpetual = blackMoves > 0 && blackChecks === blackMoves;
      if (redPerpetual && !blackPerpetual) {
        return { winner: 1, reason: 'perpetual-check' };
      }
      if (blackPerpetual && !redPerpetual) {
        return { winner: 0, reason: 'perpetual-check' };
      }
      return { winner: -1, reason: 'repetition' };
    }
  }

  // 3) 120 plies without a capture
  if (pliesSinceCapture >= 120) {
    return { winner: -1, reason: 'sixty-move' };
  }

  return null;
}
