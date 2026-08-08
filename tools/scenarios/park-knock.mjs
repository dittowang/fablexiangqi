/** Verify the trebuchet capture knock fires at physical park (after the
 *  final wheel-click), not at the early move:animEnd release. */
export default async function run({ fx }) {
  await fx('fx.setPosition("4k4/9/9/9/9/9/9/C1P4r1/9/3K5 w")');
  await fx('await fx.stepFrames(4)');
  await fx('fx.move(sq(0,2), sq(7,2))');
  for (let i = 0; i < 90; i++) {
    await fx('await fx.stepFrames(12)');
    const busy = await fx('return fx.debug.game.busy()');
    if (!busy && i > 30) break;
  }
  await fx('await fx.stepFrames(120)'); // through park + settle
  const log = await fx('return __fx.debug.audioLog.slice(-14).map(e => e.cue)');
  console.log('tail:', JSON.stringify(log));
  const iKnock = log.lastIndexOf('piece-land');
  const iWheel = log.lastIndexOf('wheel-click');
  console.log('knock after last wheel-click:', iKnock > iWheel ? 'PASS' : 'FAIL');
}
