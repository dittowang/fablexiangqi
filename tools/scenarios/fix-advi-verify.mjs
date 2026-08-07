/**
 * FIXER check: advisor parry->riposte windup readability (defect 2).
 */
export default async function run({ fx, shot }) {
  await fx(`fx.setPosition('4k4/9/9/9/9/9/9/5p3/4A4/3K5 w')`);
  await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`);
  await fx('await fx.stepFrames(3)');
  await fx('fx.move(13, 23)');
  for (let f = 0; f < 100; f += 4) {
    await fx('await fx.stepFrames(4, 16.67)');
    if (f >= 16) await shot(`advi60-${String(f).padStart(3, '0')}`);
  }
}
