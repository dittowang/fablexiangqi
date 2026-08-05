/**
 * Engine strength bench — measures iterative-deepening depth and nodes/sec
 * under a real 2500 ms budget from the start position and a middlegame
 * position. Asserts the hard-difficulty strength floor (depth >= 7 in
 * 2500 ms). Logged numbers are the honest measurement for the report.
 */
import { describe, expect, it } from 'vitest';
import { START_FEN } from '../src/core/notation';
import { Position } from '../src/engine/board';
import { searchMove } from '../src/engine/search';

// A tense middlegame: both sides developed, tactics available.
const MIDGAME_FEN = 'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1CN1C1N2/9/R1BAKAB1R w';

function bench(name: string, fen: string): { depth: number; nps: number } {
  const pos = Position.fromFen(fen);
  const t0 = Date.now();
  const r = searchMove(pos, [pos.hash], {
    timeMs: 2500,
    seed: 1,
    difficulty: 'hard',
    useBook: false,
  });
  const elapsed = Date.now() - t0;
  const nps = Math.round((r.nodes / Math.max(1, elapsed)) * 1000);
  // eslint-disable-next-line no-console
  console.log(
    `[bench] ${name}: depth ${r.depth}, ${r.nodes} nodes in ${elapsed}ms = ${nps} nodes/s, score ${r.scoreCp}cp`,
  );
  expect(r.move).not.toBeNull();
  return { depth: r.depth, nps };
}

describe('engine bench (2500ms budget)', () => {
  it('reaches depth >= 7 from the start position', () => {
    const { depth } = bench('startpos', START_FEN);
    expect(depth).toBeGreaterThanOrEqual(7);
  }, 30_000);

  it('reaches depth >= 7 from a middlegame position', () => {
    const { depth } = bench('midgame', MIDGAME_FEN);
    expect(depth).toBeGreaterThanOrEqual(7);
  }, 30_000);
});
