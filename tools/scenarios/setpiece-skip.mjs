/**
 * Skip capture: start the intro, march ~3 s, then ui:skipIntro. The next
 * frame must show the formation snapped and the camera heading to default.
 */
export default async function run({ page, fx, shot }) {
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(500);
  await fx('await fx.stepFrames(90, 33.33)'); // ~3 s in: soldiers + cannons marching
  await shot('mid-march');
  await fx('fx.skipIntro()');
  await fx('await fx.stepFrames(1, 33.33)');
  await shot('skip-next-frame');
  await fx('await fx.stepFrames(45, 33.33)');
  await shot('skip-settled');
}
