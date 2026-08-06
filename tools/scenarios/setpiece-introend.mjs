/** Probe: does the intro actually finish (skip banner gone) after ~12.7s? */
export default async function run({ page, fx, shot }) {
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(500);
  await fx('await fx.stepFrames(340, 33.33)'); // ~11.3 s
  await shot('t11-3');
  await fx('await fx.stepFrames(60, 33.33)'); // ~13.3 s
  await shot('t13-3');
}
