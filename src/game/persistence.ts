/**
 * Match persistence — a refresh resumes the match. We store the move list
 * (not the position): the game replays it through the engine on load,
 * which also restores repetition/no-capture counters correctly.
 */
import { STORAGE_KEY } from '../core/config';
import type { Difficulty, Move } from '../core/types';

export interface SaveData {
  version: 1;
  difficulty: Difficulty;
  moves: { from: number; to: number }[];
  soundOn: boolean;
  /** ISO date of last update, informational */
  savedAt: string;
}

export function saveMatch(
  difficulty: Difficulty,
  moves: readonly Move[],
  soundOn: boolean,
): void {
  try {
    const data: SaveData = {
      version: 1,
      difficulty,
      moves: moves.map((m) => ({ from: m.from, to: m.to })),
      soundOn,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // storage unavailable (private mode) — play on without persistence
  }
}

export function loadMatch(): SaveData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    if (data.version !== 1 || !Array.isArray(data.moves)) return null;
    return data;
  } catch {
    return null;
  }
}

export function clearMatch(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
