/**
 * Draw finale capture: load SetPieces via a skipped intro, then stage the
 * draw bow directly through the __fx.debug.setpiece hook.
 */
export default async function run({ page, fx, shot }) {
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(500);
  await fx('fx.skipIntro()');
  await fx('await fx.stepFrames(40, 33.33)');
  await shot('pre-draw');
  await fx('fx.debug.setpiece.finale({ winner: -1, reason: "repetition" })');
  for (let i = 0; i < 16; i++) {
    await fx('await fx.stepFrames(10, 33.33)');
    if (i % 2 === 0) await shot(`draw-${String(i).padStart(2, '0')}`);
  }
}
