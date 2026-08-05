/**
 * Move quality annotation from evaluation deltas. A move's loss is the gap
 * between the engine's best-line score and the score actually reached,
 * both from the mover's perspective.
 */
import { ANNOTATE } from '../core/config';
import { RED, type MoveQuality, type Side } from '../core/types';

/**
 * @param bestScoreCp engine eval (red-positive) of the position BEFORE the
 *   move assuming best play by the mover
 * @param afterScoreCp engine eval (red-positive) AFTER the played move
 */
export function annotateMove(
  mover: Side,
  bestScoreCp: number,
  afterScoreCp: number,
): MoveQuality {
  const sign = mover === RED ? 1 : -1;
  const loss = Math.max(0, sign * (bestScoreCp - afterScoreCp));
  if (loss <= ANNOTATE.strongMaxLoss) return 'strong';
  if (loss <= ANNOTATE.goodMaxLoss) return 'good';
  if (loss <= ANNOTATE.inaccuracyMaxLoss) return 'inaccuracy';
  return 'blunder';
}
