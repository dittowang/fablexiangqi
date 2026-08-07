/**
 * Fixer verification: 7-file cannon (trebuchet) captures a chariot.
 * Reproduces the critic's cap-cann-x-char evidence — beat-2 OTS framing
 * must keep the victim inside the frame at the contact instant.
 *
 *   node tools/capture.mjs run --script tools/scenarios/fix-cannxchar.mjs \
 *     --out shots/fix-game/<before|after>-cannxchar
 */
export default async function run({ fx, shot }) {
  // red cannon x7,y2 (sq 25) → screen P x7,y4 → black chariot x7,y6 (sq 61)
  await fx(`fx.setPosition('3k5/9/9/7r1/9/7P1/9/7C1/9/5K3 w')`);
  await fx(
    `fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`,
  );
  await fx('await fx.stepFrames(3)');
  await fx('fx.move(25, 61)');
  // shot every 4 frames (133 ms cells) through fire, flight, impact, travel
  for (let i = 0; i < 44; i++) {
    await fx('await fx.stepFrames(4, 33.33)');
    await shot(`cxr-${String(i).padStart(2, '0')}`);
  }
  const st = await fx('return fx.state()');
  console.log('state', JSON.stringify(st));
}
