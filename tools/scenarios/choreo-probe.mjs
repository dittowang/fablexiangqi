/**
 * Probe: stage the elephant capture, scrub inside beat 3, dump unit world
 * positions, and take a top-down still to localize every plinth/body.
 */
export default async function run({ fx, shot }) {
  await fx(`fx.setPosition('3k5/9/9/9/9/2B6/9/4p4/9/5K3 w')`);
  await fx('await fx.stepFrames(2)');
  await fx('await fx.scrubCapture(38, 22, 3, 0.3)');
  const dump = await fx('return window.__fx.debug.choreo.dump()');
  console.log('beat3 t=0.3 dump', JSON.stringify(dump));
  await fx(`fx.setCamera({ azimuthDeg: 0, pitchDeg: 78, distance: 7, target: { x: 0.5, y: 0, z: 1.5 } })`);
  await fx('await fx.stepFrames(40)');
  await shot('elephant-beat3-top');
  // beat 2 contact framing too
  await fx('await fx.scrubCapture(38, 22, 2, 0.5)');
  const dump2 = await fx('return window.__fx.debug.choreo.dump()');
  console.log('beat2 t=0.5 dump', JSON.stringify(dump2));
  await fx('await fx.stepFrames(40)');
  await shot('elephant-beat2-ots');
}
