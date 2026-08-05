/**
 * Integration smoke: human move → AI reply → forced capture, with frames
 * captured along the way. Note: in deterministic mode, animation promises
 * resolve only while stepFrames advances the clock — so moves are fired
 * WITHOUT await and frames are stepped until the logical state changes.
 */
export default async function run({ page, fx, shot }) {
  await shot('start');

  // red central cannon 炮二平五: (1,2) → (4,2)
  await fx('fx.move(sq(1,2), sq(4,2))');
  await fx('await fx.stepFrames(80)');
  await shot('red-cannon-centered');

  // AI reply (worker searches in real time; step frames while waiting)
  await fx('fx.aiMove()');
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    await fx('await fx.stepFrames(10)');
    const state = await fx('return fx.state()');
    if (state.moveCount >= 2) break;
  }
  await fx('await fx.stepFrames(50)');
  await shot('ai-replied');

  // forced capture: central cannon takes the horse-screened soldier? set a
  // clean position instead: red chariot takes black horse across the board
  await fx(
    'fx.setPosition("rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P3P1P/1C2R2C1/9/1NBAKABN1 w")',
  );
  await fx('await fx.stepFrames(4)');
  await shot('capture-setup');
  // chariot e2 → e6 takes soldier at (4,6)? board: soldier line at rank 6 for black
  await fx('fx.move(sq(4,2), sq(4,6))');
  const seqDir = 'capture-seq';
  for (let i = 0; i < 26; i++) {
    await fx('await fx.stepFrames(4)');
    if (i % 3 === 0) await shot(`${seqDir}-${String(i).padStart(2, '0')}`);
  }
  await shot('capture-done');

  const final = await fx('return fx.state()');
  console.log('final state', JSON.stringify(final));
  const perf = await fx('return fx.perf()');
  console.log('perf', JSON.stringify(perf));
}
