/** Diagnose the ai-vs-ai stall at ply 7: drive to the stall, dump flags, re-poke. */
export default async function run({ fx, page }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fx(`fx.setDifficulty('easy')`);
  await fx(`fx.setPosition('rnbakab1r/9/1c2c2n1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R w')`);
  await fx('await fx.stepFrames(5)');
  let stall = 0;
  let last = -1;
  for (let i = 0; i < 200; i++) {
    const st = await fx('return fx.state()');
    const busy = await fx('return window.__fx.debug.game.busy()');
    const searching = await fx('return window.__fx.debug.game.searching()');
    if (st.moveCount !== last) {
      console.log(`i${i} ply=${st.moveCount} fen=${st.fen} busy=${busy} searching=${searching}`);
      last = st.moveCount;
      stall = 0;
    } else stall++;
    if (st.result || st.moveCount >= 12) break;
    if (stall > 40) {
      console.log(`STALL at ply ${st.moveCount}: busy=${busy} searching=${searching} fen=${st.fen}`);
      console.log('re-poking aiMove...');
      await fx('void fx.aiMove()');
      stall = 0;
    }
    const redToMove = st.fen.split(' ')[1] === 'w';
    if (redToMove && !busy && !searching) await fx('void fx.aiMove()');
    await page.waitForTimeout(100);
    await fx('await fx.stepFrames(8, 33.33)');
  }
  console.log('final', JSON.stringify(await fx('return fx.state()')));
  console.log('pageErrors', JSON.stringify(errors));
}
