/**
 * Review-mode verification: scripted 10-ply game (2 animated black captures,
 * black checkmates red), finale plays out, then enter review, watch the
 * analysis progress, step 6 plies (board + arrows + stamps), inspect the
 * captured row and the brush arrows, and exit back to the final position.
 *
 * Red moves are snapped (snapMove never triggers the AI); black moves are
 * animated (fired without await, resolved by stepping frames) so the
 * capture choreography and the captured row run their live paths.
 *
 * The position keeps per-type piece counts aligned with START_FEN id slots
 * (only trailing soldiers dropped) so every logical piece binds to a unit
 * of its own kind across fx.setPosition.
 *
 * Position (ranks 9→0): 1nbakacn1/9/1c7/p3p3p/r5b1r/9/2P3P2/1C5C1/4A4/RNBAK1BNR w
 *   1. R P(2,3)-(2,4)      2. B R(0,5)-(0,1)
 *   3. R C(7,2)-(7,1)      4. B R(8,5)-(8,4)
 *   5. R P(6,3)-(6,4)      6. B Rx(6,4)   [capture 1: soldier]
 *   7. R P(2,4)-(2,5)      8. B Rx(4,1)+  [capture 2: advisor, check]
 *   9. R K(4,0)-(5,0)     10. B Rx(6,0)#  [captures elephant; cannon (6,9)
 *                              over screen (6,5) guards the mating chariot]
 */
export default async function run({ page, fx, shot }) {
  const FEN = '1nbakacn1/9/1c7/p3p3p/r5b1r/9/2P3P2/1C5C1/4A4/RNBAK1BNR w';
  await fx(`fx.setPosition(${JSON.stringify(FEN)})`);
  await fx('await fx.stepFrames(6)');
  await shot('setup');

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
  await anim('8,4', '6,4'); // capture 1: red soldier
  await fx('await fx.stepFrames(150)'); // death + carry to the edge (2.2 s)
  await shot('captured-1');
  await snap('2,4', '2,5');
  await anim('0,1', '4,1'); // capture 2: red advisor, check
  await fx('await fx.stepFrames(150)');
  await shot('captured-2');
  // dedicated captured-row read: red victims lie along the −X edge
  await fx(
    `fx.setCamera({ azimuthDeg: 128, pitchDeg: 26, distance: 9.5, target: { x: -3.4, y: 0.2, z: -1.6 } })`,
  );
  await fx('await fx.stepFrames(4)');
  await shot('captured-row-closeup');
  await fx(`fx.setCamera({ azimuthDeg: 180, pitchDeg: 50, distance: 13.2, target: { x: 0, y: 0, z: 0.4 } })`);
  await snap('4,0', '5,0');
  await anim('6,4', '6,0'); // mate (captures the elephant at (6,0))

  const st = await fx('return fx.state()');
  console.log('post-mate state', JSON.stringify(st));

  // finale (≈6.3 s) + settle gate (6.7 s)
  await fx('await fx.stepFrames(200)');
  await shot('finale-mid');
  await fx('await fx.stepFrames(230)');
  await shot('end-panel');

  // enter review; first frame should show the strip with analysis progress
  // (the finale leaves its low palace framing — take the default read)
  await fx('fx.debug.review.enter()');
  await fx(`fx.setCamera({ azimuthDeg: 180, pitchDeg: 50, distance: 13.2, target: { x: 0, y: 0, z: 0.4 } })`);
  await fx('await fx.stepFrames(4)');
  let rs = await fx('return fx.debug.review.status()');
  console.log('review status after enter', JSON.stringify(rs));
  await shot('review-enter-progress');

  // let the analysis pass finish (real-time worker; keep stepping frames)
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(200);
    await fx('await fx.stepFrames(6)');
    rs = await fx('return fx.debug.review.status()');
    if (rs.analyzed >= rs.total && rs.total > 0) break;
  }
  console.log('review status analyzed', JSON.stringify(rs));
  await fx('await fx.stepFrames(6)');
  await shot('review-analyzed');

  // step back 6 plies, board + arrows + stamps at each
  for (let k = 1; k <= 6; k++) {
    await fx('fx.debug.review.step(-1)');
    await fx('await fx.stepFrames(5)');
    await shot(`review-ply-${10 - k}`);
  }

  // arrow readability from a higher read
  await fx(
    `fx.setCamera({ azimuthDeg: 180, pitchDeg: 68, distance: 9.5, target: { x: 0, y: 0, z: 0 } })`,
  );
  await fx('await fx.stepFrames(4)');
  await shot('review-arrows-top');

  // captured row while reviewing an early ply (row must match that ply)
  await fx(
    `fx.setCamera({ azimuthDeg: 128, pitchDeg: 26, distance: 9.5, target: { x: -3.4, y: 0.2, z: -1.6 } })`,
  );
  await fx('await fx.stepFrames(4)');
  await shot('review-row-at-ply4');
  await fx(`fx.setCamera({ azimuthDeg: 180, pitchDeg: 50, distance: 13.2, target: { x: 0, y: 0, z: 0.4 } })`);
  await fx('await fx.stepFrames(2)');

  // exit restores the final (mate) position
  await fx('fx.debug.review.exit()');
  await fx('await fx.stepFrames(8)');
  rs = await fx('return fx.debug.review.status()');
  console.log('review status after exit', JSON.stringify(rs));
  await shot('review-exit-final');

  const fin = await fx('return fx.state()');
  console.log('final state', JSON.stringify(fin));
}
