/**
 * Renderer-memory leak probe: a 40-ply ai-vs-ai match (easy, capture-rich
 * start) sampling renderer.info.memory {geometries, textures} and program
 * count after every settled move pair. Pools (pigment, arrows, captured
 * row) may step up early as they grow to high-water marks, but must
 * plateau: the last sampled window must show zero growth.
 *
 * Drive rule: fire fx.aiMove() only when sideToMove is Red AND the
 * controller is not busy — one red ply per fire, black auto-chains.
 * Firing during the chain's worker search is a re-entrancy hazard
 * (guarded in GameController now, but the probe should not rely on it).
 */
export default async function run({ fx, page }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fx(`fx.setDifficulty('easy')`);
  await fx(`fx.setPosition('rnbakab1r/9/1c2c2n1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R w')`);
  await fx('await fx.stepFrames(5)');

  const samples = [];
  const mem = async () => fx('return window.__fx.debug.perf.memory()');
  samples.push({ ply: 0, ...(await mem()) });

  let st = await fx('return fx.state()');
  for (let round = 0; round < 20 && !st.result; round++) {
    const target = Math.min(40, (round + 1) * 2);
    for (let i = 0; i < 150; i++) {
      st = await fx('return fx.state()');
      if (st.result || st.moveCount >= target) break;
      // fx.state() omits sideToMove (frozen FxApi shape) — read it from FEN
      const redToMove = st.fen.split(' ')[1] === 'w';
      const busy = await fx('return window.__fx.debug.game.busy()');
      if (redToMove && !busy) await fx('void fx.aiMove()');
      await page.waitForTimeout(100);
      await fx('await fx.stepFrames(8, 33.33)');
    }
    await fx('await fx.stepFrames(30, 33.33)'); // let capture tails settle
    samples.push({ ply: st.moveCount, ...(await mem()) });
    console.log(JSON.stringify(samples[samples.length - 1]));
  }

  const tail = samples.slice(-6);
  const first = tail[0];
  const last = tail[tail.length - 1];
  const grew =
    last.geometries > first.geometries || last.textures > first.textures || last.programs > first.programs;
  console.log('tail-window growth:', JSON.stringify({ first, last, grew }));
  console.log('pageErrors', JSON.stringify(errors));
  if (errors.length) throw new Error('page errors during soak');
  if (grew) throw new Error('renderer memory grew across late plies — leak');
  console.log('memory plateau OK');
}
