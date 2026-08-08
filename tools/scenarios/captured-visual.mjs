/**
 * Captured-pieces visual pass: run the scripted massacre, then frame the
 * populated grounds from the shipping cameras — default (with and without
 * HUD), low, both OTS presets, silhouette — plus a close portrait of each
 * dais. Confirms: bodies off-board on both flanks, clean field mid-match,
 * grounds low/peripheral (no pileup with the HUD left rail, no collision
 * with the backdrop mountains read).
 *
 *   node tools/capture.mjs run --script tools/scenarios/captured-visual.mjs --out shots/capvis
 */

const FEN = '1r1k2b1r/9/4P2c1/p1Ppp1n1N/1p7/3N1P3/n6PP/1C7/9/R3K2B1 w';

const MOVES = [
  [0, 27],
  [89, 62],
  [27, 54],
  [62, 35],
  [19, 82],
  [70, 7],
  [39, 58],
  [60, 41],
  [56, 57],
  [87, 67],
];

export default async function run({ fx, shot }) {
  await fx('fx.setDifficulty("hard")');
  await fx(`fx.setPosition(${JSON.stringify(FEN)})`);
  await fx('await fx.stepFrames(5)');

  for (const [from, to] of MOVES) {
    const before = (await fx('return fx.state()')).moveCount;
    await fx(`fx.move(${from}, ${to})`);
    for (let i = 0; i < 90; i++) {
      await fx('await fx.stepFrames(8, 16.667)');
      const busy = await fx('return window.__fx.debug.game.busy()');
      const mc = (await fx('return fx.state()')).moveCount;
      if (!busy && mc === before + 1) break;
    }
    await fx('await fx.stepFrames(45, 16.667)');
  }

  const cap = await fx('return window.__fx.debug.captured.state()');
  const corpses = await fx('return window.__fx.debug.captured.fieldCorpses()');
  console.log('placed', cap.placed.length, 'counts', JSON.stringify(cap.counts),
    'fieldCorpses', JSON.stringify(corpses));

  await fx('fx.setCamera("default")');
  await fx('await fx.stepFrames(40)');
  await shot('default-hud');
  await fx('fx.setHudVisible(false)');
  await fx('await fx.stepFrames(2)');
  await shot('default-nohud');

  await fx('fx.setCamera("low")');
  await fx('await fx.stepFrames(60)');
  await shot('low-nohud');
  await fx('fx.setHudVisible(true)');
  await fx('await fx.stepFrames(2)');
  await shot('low-hud');
  await fx('fx.setHudVisible(false)');

  await fx('fx.setCamera("ots-red")');
  await fx('await fx.stepFrames(60)');
  await shot('ots-red');
  await fx('fx.setCamera("ots-black")');
  await fx('await fx.stepFrames(60)');
  await shot('ots-black');

  // close portraits of each dais
  await fx('fx.setCamera({ azimuthDeg: 38, pitchDeg: 26, distance: 7.5, target: { x: 6.3, y: -0.6, z: 0 } })');
  await fx('await fx.stepFrames(40)');
  await shot('dais-han-close');
  await fx('fx.setCamera({ azimuthDeg: -38, pitchDeg: 26, distance: 7.5, target: { x: -6.3, y: -0.6, z: 0 } })');
  await fx('await fx.stepFrames(40)');
  await shot('dais-chu-close');

  // silhouette read — grounds must register as ground, bodies as units
  await fx('fx.setCamera("default")');
  await fx('fx.setSilhouette(true)');
  await fx('await fx.stepFrames(40)');
  await shot('default-silhouette');
  await fx('fx.setSilhouette(false)');
}
