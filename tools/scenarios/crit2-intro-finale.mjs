/** Re-critique: intro march rim-crossing stills + finale modal timing. */
export default async function run({ page, fx, shot }) {
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(400);
  await fx('await fx.stepFrames(75, 33.33)'); // ~2.5s
  await shot('intro-t2-5');
  await fx('await fx.stepFrames(45, 33.33)'); // ~4.0s
  await shot('intro-t4-0');
  await fx('await fx.stepFrames(45, 33.33)'); // ~5.5s
  await shot('intro-t5-5');
  await fx('await fx.stepFrames(60, 33.33)'); // ~7.5s
  await shot('intro-t7-5');
  await fx('await fx.stepFrames(180, 33.33)'); // ~13.5s settled
  await shot('intro-end');
  // finale
  await fx('fx.debug.setpiece.finale("han")');
  await fx('await fx.stepFrames(60, 33.33)'); // 2s
  await shot('finale-t2');
  await fx('await fx.stepFrames(90, 33.33)'); // 5s
  await shot('finale-t5');
  await fx('await fx.stepFrames(105, 33.33)'); // 8.5s
  await shot('finale-t8-5');
}
