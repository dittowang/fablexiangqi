/**
 * Wave-4 verification: endgame full-frame dusk (incl. unit tint), captured
 * grounds populated off-board, fixed river slab glyphs, camera yield.
 */
export default async function run({ page, fx, shot }) {
  // 1. endgame grade with unit tint — sparse position, forced phase
  await fx('fx.setPosition("2b1ka3/9/4b4/p8/9/9/P8/4B4/4A4/2BAK4 w")');
  await fx('fx.forcePhase("endgame")');
  await fx('await fx.stepFrames(30)');
  await shot('endgame-default');
  await fx('fx.setCamera("low")');
  await fx('await fx.stepFrames(24)');
  await shot('endgame-low');

  // 2. captured grounds: run six captures quickly (animate off for speed),
  //    then one live capture, and view the flanks
  await fx('fx.setCamera("default")');
  await fx('fx.setPosition("rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w")');
  await fx('fx.forcePhase("middlegame")');
  const snaps = [
    ['sq(1,2)', 'sq(1,9)'], // Cxb b10
    ['sq(7,7)', 'sq(7,0)'], // black c x horse? (7,7)->(7,0) needs screen... use replies instead
  ];
  // scripted legal capture chain: red cannon takes b10 horse (screen b8? none)
  // — simpler: alternate legal captures via engine-checked moves
  const waitTurn = async (minMoves) => {
    for (let i = 0; i < 90; i++) {
      await page.waitForTimeout(140);
      await fx('await fx.stepFrames(12)');
      const s = await fx('return fx.state()');
      const busy = await fx('return fx.debug.game.busy()');
      if (s.moveCount >= minMoves && !busy) return;
    }
  };
  await fx('fx.move(sq(1,2), sq(4,2))'); // 炮八平五
  await waitTurn(2); // human move + AI reply settled
  // central cannon takes the e7 soldier over the e4 screen
  await fx('fx.move(sq(4,2), sq(4,6))');
  await waitTurn(4);
  await fx('await fx.stepFrames(200)'); // let corpses leave the field
  await shot('grounds-default');
  await fx('fx.setCamera({azimuthDeg: -38, pitchDeg: 22, distance: 9.5, target: {x: 2.5, y: 0.2, z: 0.5}})');
  await fx('await fx.stepFrames(24)');
  await shot('grounds-right-flank');

  // field-clean assertion
  const dead = await fx(
    'return __fx.debug.captured ? __fx.debug.captured.fieldCorpses() : "no-hook"',
  );
  console.log('field check:', JSON.stringify(dead));

  // 3. river slabs closeup (fixed 楚)
  await fx('fx.setCamera({azimuthDeg: 12, pitchDeg: 34, distance: 4.2, target: {x: -1.8, y: 0, z: 0}})');
  await fx('await fx.stepFrames(20)');
  await shot('slab-chu-close');

  console.log('state:', JSON.stringify(await fx('return fx.state()')));
}
