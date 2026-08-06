/**
 * Captured-row takeback sync, from the classical opening (GameController's
 * takeback always replays from START_FEN, so the test game must too):
 * black cannon captures the red center soldier (fallen figure carried to
 * the table edge), then a takeback resurrects it — the row entry must
 * vanish and the soldier stand on its square again.
 *
 * Red moves snapped (no AI trigger), black moves animated (live beats).
 */
export default async function run({ page, fx, shot }) {
  await fx('await fx.stepFrames(6)'); // auto-started medium match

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

  await snap('7,2', '4,2'); // 炮二平五
  await anim('7,7', '4,7'); // 炮8平5
  await snap('7,0', '6,2'); // 傌二進三
  await anim('4,7', '4,3'); // 炮5進4 — captures the red center soldier
  await fx('await fx.stepFrames(150)'); // body carried to the edge
  await fx(
    `fx.setCamera({ azimuthDeg: 128, pitchDeg: 26, distance: 9.5, target: { x: -3.4, y: 0.2, z: -1.6 } })`,
  );
  await fx('await fx.stepFrames(4)');
  await shot('row-before-takeback');

  await fx('fx.debug.game.takeback()'); // undoes black capture + red horse
  await fx('await fx.stepFrames(10)');
  await shot('row-after-takeback');

  const st = await fx('return fx.state()');
  console.log('state after takeback', JSON.stringify(st));
}
