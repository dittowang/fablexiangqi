/**
 * i18n owner scenario 2/3 — check announce, end card and review strip in
 * BOTH languages. Replays the review-flow mate script (10 plies, black
 * mates red) with the interface in EN:
 *  - the 將 check stamp gains the serif "Check!" line (captured mid-announce)
 *  - end card: big 敗 glyph + DEFEAT + full serif reason (zh: 帥死)
 *  - review strip: WXF current-move label, serif ply counter, annotation
 *    word beside the stamp, "Best line" row in WXF — then toggled to zh
 *    mid-review to prove labels re-issue in the other notation
 *
 * Run: node tools/capture.mjs run --script tools/scenarios/i18n-end.mjs --out shots/i18n/end
 */
export default async function run({ page, fx, shot }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const FEN = '1nbakacn1/9/1c7/p3p3p/r5b1r/9/2P3P2/1C5C1/4A4/RNBAK1BNR w';
  await fx(`fx.setPosition(${JSON.stringify(FEN)})`);
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(6)');

  const snap = async (fxy, txy) => {
    await fx(`fx.move(sq(${fxy}), sq(${txy}), { animate: false })`);
    await fx('await fx.stepFrames(3)');
  };
  const anim = async (fxy, txy) => {
    await fx(`fx.move(sq(${fxy}), sq(${txy}))`);
    for (let i = 0; i < 40; i++) {
      await fx('await fx.stepFrames(10)');
      const busy = await fx('return fx.debug.game.busy()');
      if (!busy) break;
      await page.waitForTimeout(15);
    }
  };

  await snap('2,3', '2,4');
  await anim('0,5', '0,1');
  await snap('7,2', '7,1');
  await anim('8,5', '8,4');
  await snap('6,3', '6,4');
  await anim('8,4', '6,4'); // capture 1
  await fx('await fx.stepFrames(150)');
  await snap('2,4', '2,5');
  await anim('0,1', '4,1'); // capture 2 — CHECK
  // the announce runs 1.6 s from the 'check' event at animEnd; catch it early
  await fx('await fx.stepFrames(8)');
  await shot('check-en');
  await fx('await fx.stepFrames(140)');
  await snap('4,0', '5,0');
  await anim('6,4', '6,0'); // mate

  const st = await fx('return fx.state()');
  console.log('post-mate state', JSON.stringify(st));
  if (!st.result) throw new Error('mate script did not end the game');

  // finale plays out, then the card. Step in chunks with real waits so the
  // finale's promise chain (dynamic import + await) can resolve between
  // stepped batches; then let the card fade fully in before the shot.
  let screen = '';
  for (let i = 0; i < 20; i++) {
    await fx('await fx.stepFrames(40)');
    await page.waitForTimeout(60);
    screen = (await fx('return fx.debug.hud.state()')).screen;
    if (screen === 'end') break;
  }
  if (screen !== 'end') throw new Error(`end card never showed (screen=${screen})`);
  await fx('await fx.stepFrames(60)'); // fade-in completes
  await shot('end-en');
  await fx("fx.debug.i18n.set('zh')");
  await fx('await fx.stepFrames(4)');
  await shot('end-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(4)');

  // review — analysis, stepping, both languages
  await fx('fx.debug.review.enter()');
  await fx(
    'fx.setCamera({ azimuthDeg: 180, pitchDeg: 50, distance: 13.2, target: { x: 0, y: 0, z: 0.4 } })',
  );
  await fx('await fx.stepFrames(4)');
  let rs = null;
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(200);
    await fx('await fx.stepFrames(6)');
    rs = await fx('return fx.debug.review.status()');
    if (rs.analyzed >= rs.total && rs.total > 0) break;
  }
  console.log('review analyzed', JSON.stringify(rs));
  // step to a ply with an annotation + best line visible
  await fx('fx.debug.review.step(-1)');
  await fx('await fx.stepFrames(4)');
  await fx('fx.debug.review.step(-1)');
  await fx('await fx.stepFrames(6)');
  await shot('review-en');
  await fx("fx.debug.i18n.set('zh')");
  await fx('await fx.stepFrames(6)');
  await shot('review-zh');
  const rl = await fx('return fx.debug.review.status()');
  if (!rl.active || rl.plies !== 10 || rl.cursor !== 8) {
    throw new Error(`review state drifted across toggle: ${JSON.stringify(rl)}`);
  }
  await fx('fx.debug.review.exit()');
  await fx('await fx.stepFrames(6)');

  if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors)}`);
}
