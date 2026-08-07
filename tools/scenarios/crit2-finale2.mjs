export default async function run({ page, fx, shot }) {
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(300);
  await fx('await fx.stepFrames(420, 33.33)'); // let the intro finish (~13.5s)
  await fx('fx.debug.setpiece.finale({ winner: 0, reason: "checkmate" })');
  await fx('await fx.stepFrames(60, 33.33)');
  await shot('finale-red-wins-t2');
  await fx('await fx.stepFrames(105, 33.33)');
  await shot('finale-red-wins-t5-5');
  await fx('await fx.stepFrames(90, 33.33)');
  await shot('finale-red-wins-t8-5');
}
