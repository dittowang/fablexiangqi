/**
 * Controls verification: click-select marks, hint, takeback, save/resume.
 */
export default async function run({ page, fx, shot }) {
  // click-to-select: pick the central soldier, legal squares light up
  await fx('fx.debug.game.clickSquare(sq(4,3))');
  await fx('await fx.stepFrames(10)');
  await shot('select-soldier');

  // move via click on a lit square
  await fx('fx.debug.game.clickSquare(sq(4,4))');
  // step until the whole exchange (human anim + AI think + AI anim) settles
  for (let i = 0; i < 80; i++) {
    await page.waitForTimeout(120);
    await fx('await fx.stepFrames(14)');
    const s = await fx('return fx.state()');
    const busy = await fx('return fx.debug.game.busy()');
    if (s.moveCount >= 2 && !busy) break;
  }
  await fx('await fx.stepFrames(10)');
  await shot('after-exchange');
  const rec1 = await fx('return fx.debug.game.records()');
  console.log('records after exchange:', JSON.stringify(rec1));

  // hint: marks flash on the board
  await fx('fx.debug.game.hint()');
  await fx('await fx.stepFrames(18)');
  await shot('hint-marks');

  // takeback: undo the exchange
  await fx('fx.debug.game.takeback()');
  await fx('await fx.stepFrames(12)');
  const rec2 = await fx('return fx.debug.game.records()');
  console.log('records after takeback:', JSON.stringify(rec2));
  await shot('after-takeback');

  // persistence: make a move, reload, resume
  await fx('fx.move(sq(1,2), sq(4,2))');
  for (let i = 0; i < 40; i++) {
    await fx('await fx.stepFrames(20)');
    const busy = await fx('return fx.debug.game.busy()');
    if (!busy) break;
  }
  const before = await fx('return fx.state()');
  console.log('before reload:', JSON.stringify(before));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__fx, undefined, { timeout: 20000 });
  await page.evaluate(() => window.__fx.ready());
  const hasSave = await fx('return fx.debug.game.hasSave()');
  console.log('hasSave after reload:', hasSave);
  await fx('fx.deterministic(999)');
  await fx('fx.debug.game.resume()');
  await fx('await fx.stepFrames(20)');
  const after = await fx('return fx.state()');
  console.log('after resume:', JSON.stringify(after));
  await shot('after-resume');
}
