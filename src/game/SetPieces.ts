/**
 * Match set pieces — the opening formation march and the checkmate finale.
 * Stub: filled by the wave-2 set-piece owner. main.ts calls these around
 * GameController.newGame / on game:end.
 */
import type { GameResult, Piece } from '../core/types';
import type { UnitManager } from './UnitManager';

/**
 * March both armies in from off-board to their formation squares.
 * Resolves when the formation is set (or immediately when skipped via the
 * returned handle / ui:skipIntro).
 */
export function runIntro(
  _units: UnitManager,
  _pieces: readonly Piece[],
): { done: Promise<void>; skip: () => void } {
  return { done: Promise.resolve(), skip: () => {} };
}

/** The terminal set piece: losing general falls, winners raise weapons. */
export function runFinale(_units: UnitManager, _result: GameResult): Promise<void> {
  return Promise.resolve();
}
