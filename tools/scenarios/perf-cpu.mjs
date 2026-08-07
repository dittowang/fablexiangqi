/**
 * Per-frame MAIN-THREAD cost probe (deterministic stepping, wall-timed
 * page-side). Complements `capture.mjs perf` (rAF-delta, vsync-locked):
 * rAF deltas prove no missed vsyncs but hide headroom; this measures the
 * actual CPU cost of frame() — update + render submission — per frame.
 *
 * Scenarios: idle startpos → capture moment (staged capture with pigment
 * burst) → intro march (32 units animating). Prints avg/p95/worst ms and
 * drawCalls/triangles for each.
 */
function stats(costs) {
  const s = [...costs].sort((a, b) => a - b);
  const avg = costs.reduce((a, b) => a + b, 0) / Math.max(1, costs.length);
  const p95 = s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] ?? 0;
  return { avgMs: +avg.toFixed(2), p95Ms: +p95.toFixed(2), worstMs: +Math.max(0, ...s).toFixed(2), frames: costs.length };
}

const TIMED_STEPS = `
  const costs = [];
  for (let k = 0; k < i; k++) {
    const t0 = performance.now();
    await fx.stepFrames(1, 16.667);
    costs.push(performance.now() - t0);
  }
  return costs;
`;

export default async function run({ fx, shot }) {
  const timed = (frames) => fx(TIMED_STEPS, { i: frames });

  // --- 1. idle at startpos ---
  await fx('await fx.stepFrames(30)'); // settle + warm shaders
  const idle = stats(await timed(240));
  const idleInfo = await fx('return fx.perf()');
  console.log('idle:', JSON.stringify({ ...idle, drawCalls: idleInfo.drawCalls, triangles: idleInfo.triangles }));

  // --- 2. capture moment: stage a pawn take, time frames through the hit ---
  await fx(`fx.setPosition('rnbakabnr/9/1c5c1/p1p1p1p1p/9/2P6/P3P1P1P/1C5C1/9/RNBAKABNR w')`);
  await fx('await fx.stepFrames(10)');
  // red cannon b3 takes b10 knight? keep it simple: cannon 1,2 -> 1,9 rank capture
  await fx('void fx.move(sq(1, 2), sq(1, 9))');
  const cap = stats(await timed(150)); // ~2.5s covers windup/strike/burst/settle
  const capInfo = await fx('return fx.perf()');
  await shot('capture-tail');
  console.log('capture:', JSON.stringify({ ...cap, drawCalls: capInfo.drawCalls, triangles: capInfo.triangles }));
  await fx('await fx.stepFrames(90)');

  // --- 3. intro march ---
  await fx(`fx.newGame('easy', { intro: true })`);
  await fx('await fx.stepFrames(30)'); // into the march
  const march = stats(await timed(240));
  const marchInfo = await fx('return fx.perf()');
  await shot('intro-march');
  console.log('march:', JSON.stringify({ ...march, drawCalls: marchInfo.drawCalls, triangles: marchInfo.triangles }));
  await fx('fx.skipIntro()');
  await fx('await fx.stepFrames(30)');
}
