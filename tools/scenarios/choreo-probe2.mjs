/**
 * Probe: horse capture staged, scrubbed to advance/collapse moments,
 * top-down stills + dumps to localize plinth vs body.
 */
export default async function run({ fx, shot }) {
  await fx(`fx.setPosition('3k5/9/9/4p4/9/3N5/9/9/9/5K3 w')`);
  await fx('await fx.stepFrames(2)');
  // beat 3 early: victim knockback underway, horse still at standoff
  await fx('await fx.scrubCapture(39, 58, 3, 0.12)');
  console.log('b3 t0.12', JSON.stringify(await fx('return window.__fx.debug.choreo.dump()')));
  await fx(`fx.setCamera({ azimuthDeg: 10, pitchDeg: 76, distance: 6.5, target: { x: 0.5, y: 0, z: -1 } })`);
  await fx('await fx.stepFrames(40)');
  await shot('horse-b3-early-top');
  // beat 3 later: horse advancing onto the square
  await fx('await fx.scrubCapture(39, 58, 3, 0.5)');
  console.log('b3 t0.5', JSON.stringify(await fx('return window.__fx.debug.choreo.dump()')));
  await fx('await fx.stepFrames(40)');
  await shot('horse-b3-late-top');
  // low staging angle like the sequence run, for apples-to-apples reading
  await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 26, distance: 6, target: { x: 0.5, y: 0.3, z: -1 } })`);
  await fx('await fx.stepFrames(40)');
  await shot('horse-b3-late-low');
}
