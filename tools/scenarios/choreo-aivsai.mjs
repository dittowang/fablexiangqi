/**
 * AI-vs-AI choreography soak from a capture-rich middlegame. One
 * fx.aiMove() plays red's ply and the controller auto-chains black's reply
 * (sideToMove != humanSide), so each iteration nets TWO plies. `busy` is
 * false while the worker searches — drive on moveCount, stepping frames and
 * giving the worker real time, exactly like integ-match.
 * Verifies: no stuck states, move:animEnd fires per ply, no page errors,
 * capture cut wins over check push (no camera fights).
 */
export default async function run({ fx, shot, page }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fx(`fx.setDifficulty('easy')`);
  await fx(`fx.setPosition('rnbakabnr/9/1c2c2n1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R w')`);
  await fx(`fx.setCamera({ azimuthDeg: 16, pitchDeg: 40, distance: 11, target: { x: 0, y: 0.2, z: 0 } })`);
  await fx('await fx.stepFrames(3)');
  let shots = 0;
  for (let round = 0; round < 6; round++) {
    const target = (round + 1) * 2;
    await fx('fx.aiMove()'); // red ply; black auto-chains
    let st = null;
    for (let i = 0; i < 120; i++) {
      await page.waitForTimeout(120);
      await fx('await fx.stepFrames(8, 33.33)');
      if (i % 10 === 0 && shots < 24) {
        await shot(`r${round}-${String(i).padStart(3, '0')}`);
        shots++;
      }
      st = await fx('return fx.state()');
      if (st.result || st.moveCount >= target) break;
    }
    // let the tail of the last capture play out
    await fx('await fx.stepFrames(40, 33.33)');
    const ends = await fx('return window.__fx.debug.choreo.animEnds()');
    const busy = await fx('return window.__fx.debug.game.busy()');
    console.log(
      `round ${round}: moves=${st.moveCount} animEnds=${ends} busy=${busy} result=${st.result}`,
    );
    if (st.result) break;
  }
  await fx('await fx.stepFrames(60, 33.33)');
  const ends = await fx('return window.__fx.debug.choreo.animEnds()');
  const st = await fx('return fx.state()');
  const busy = await fx('return window.__fx.debug.game.busy()');
  console.log(`final: moves=${st.moveCount} animEnds=${ends} busy=${busy}`);
  console.log('pageErrors', JSON.stringify(errors));
}
