/**
 * Intro march capture: fx.newGame with intro under deterministic stepping,
 * sampled every 10 frames of 33.33 ms (~3 fps-equivalent) across ~11 s.
 */
export default async function run({ page, fx, shot }) {
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(500); // dynamic import of SetPieces resolves in real time
  for (let i = 0; i < 34; i++) {
    await fx('await fx.stepFrames(10, 33.33)');
    await shot(`intro-${String(i).padStart(2, '0')}`);
  }
  const st = await fx('return fx.state()');
  console.log('state', JSON.stringify(st));
}
