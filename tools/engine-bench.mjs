#!/usr/bin/env node
/**
 * Engine bench — loads the TypeScript engine through vite's SSR module
 * loader (no build step, no extra deps) and reports iterative-deepening
 * depth + nodes/sec under a real time budget.
 *
 *   node tools/engine-bench.mjs [--ms 2500] [--fen "<FEN>"]
 *
 * Prints one JSON line per benched position. The vitest twin of this
 * script (tests/bench.test.ts) asserts the depth floor in CI.
 */
import { createServer } from 'vite';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const opts = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) {
    const key = args[i].slice(2);
    const next = args[i + 1];
    if (next === undefined || next.startsWith('--')) opts[key] = true;
    else {
      opts[key] = next;
      i++;
    }
  }
}
const timeMs = parseInt(opts.ms ?? '2500', 10);

const server = await createServer({
  root: resolve(import.meta.dirname, '..'),
  server: { middlewareMode: true },
  logLevel: 'silent',
});
try {
  const engine = await server.ssrLoadModule('/src/engine/index.ts');
  const notation = await server.ssrLoadModule('/src/core/notation.ts');

  const MIDGAME =
    'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1CN1C1N2/9/R1BAKAB1R w';
  const positions = opts.fen
    ? [['custom', String(opts.fen)]]
    : [
        ['startpos', notation.START_FEN],
        ['midgame', MIDGAME],
      ];

  for (const [name, fen] of positions) {
    const pos = engine.Position.fromFen(fen);
    const t0 = Date.now();
    const r = engine.searchMove(pos, [pos.hash], {
      timeMs,
      seed: 1,
      difficulty: 'hard',
      useBook: false,
    });
    const elapsed = Date.now() - t0;
    console.log(
      JSON.stringify({
        name,
        depth: r.depth,
        nodes: r.nodes,
        ms: elapsed,
        nps: Math.round((r.nodes / Math.max(1, elapsed)) * 1000),
        scoreCp: r.scoreCp,
        best: r.move,
      }),
    );
  }
} finally {
  await server.close();
}
