/**
 * Glyph wave-2 verification — seal-script research pass (楚/漢 slabs, 汉 fix,
 * new title 《楚汉争霸》 with authored 争/霸).
 *
 * In-game part (this scenario):
 *   node tools/capture.mjs run --script tools/scenarios/glyph2-verify.mjs --out shots/glyph2
 *     1. both river slabs at play distance (default camera)
 *     2. 楚河 slab tight   3. 漢界 slab tight
 *     4. a played position: move scroll + turn stamps + eval 楚/漢 tags
 *
 * Companion stills (audit sheet + menu title):
 *   node tools/capture.mjs still --params "hud=1&screen=glyphs&only=楚@slab,漢@slab,楚,漢,汉,争,霸&cols=3" \
 *     --out shots/glyph2/audit-p0.png --settle 4
 *   node tools/capture.mjs still --params "hud=1&screen=menu" --out shots/glyph2/menu-title.png --settle 8
 */
export default async function run({ page, fx, shot }) {
  // 1. play-distance framing — both slabs in shot
  await fx('await fx.stepFrames(20)');
  await shot('slabs-play-distance');

  // 2. 楚河 slab tight
  await fx(
    'fx.setCamera({azimuthDeg: 12, pitchDeg: 34, distance: 4.2, target: {x: -1.8, y: 0, z: 0}})',
  );
  await fx('await fx.stepFrames(20)');
  await shot('slab-chu-tight');

  // 3. 漢界 slab tight
  await fx(
    'fx.setCamera({azimuthDeg: -12, pitchDeg: 34, distance: 4.2, target: {x: 1.8, y: 0, z: 0}})',
  );
  await fx('await fx.stepFrames(20)');
  await shot('slab-han-tight');

  // 4. move record + faction registers (漢 stamps/tags live on the play HUD)
  await fx('fx.setCamera("default")');
  const waitTurn = async (minMoves) => {
    for (let i = 0; i < 90; i++) {
      await page.waitForTimeout(120);
      await fx('await fx.stepFrames(12)');
      const s = await fx('return fx.state()');
      const busy = await fx('return fx.debug.game.busy()');
      if (s.moveCount >= minMoves && !busy) return;
    }
  };
  await fx('fx.move(sq(1,2), sq(4,2))'); // 炮八平五
  await waitTurn(2);
  await fx('fx.move(sq(1,0), sq(2,2))'); // 馬 jump
  await waitTurn(4);
  await fx('await fx.stepFrames(30)');
  await shot('play-record-registers');
  console.log('state:', JSON.stringify(await fx('return fx.state()')));
}
