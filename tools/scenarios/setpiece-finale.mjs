/**
 * Finale capture: stage a mate-in-1 (red double chariots + flying-general
 * file control), fire the mating move, then sample the finale — general
 * fall, victory ripple, camera push + drift + release.
 *
 * Mate: black general (4,9); red chariot (3,3) controls file 3, red
 * general (5,0) controls file 5 (flying general), red chariot (0,4)→(4,4)
 * mates on the open file. Extra red humanoids make the ripple readable.
 */
const FEN = '4k4/p7p/P1P3P1P/9/9/R6N1/3R5/9/9/2BA1K3 w';

export default async function run({ page, fx, shot, opts }) {
  await fx(`fx.setPosition(${JSON.stringify(FEN)})`);
  if (opts['no-hud']) await fx('fx.setHudVisible(false)');
  await fx('await fx.stepFrames(5)');
  await shot('mate-setup');

  // fire without await; promises only resolve while frames step
  await fx('fx.move(sq(0,4), sq(4,4))');
  for (let i = 0; i < 46; i++) {
    await page.waitForTimeout(60); // let the SetPieces dynamic import land
    await fx('await fx.stepFrames(10, 33.33)');
    if (i % 2 === 0) await shot(`finale-${String(i).padStart(2, '0')}`);
  }
  const st = await fx('return fx.state()');
  console.log('state', JSON.stringify(st));
}
