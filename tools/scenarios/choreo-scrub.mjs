/**
 * scrubCapture verification — exact contact framing (beat 2 t=0.5) for
 * soldier and chariot: OTS cut framing + flash visible + hold pose.
 * Plus a short-distance (2-square) trebuchet arc still at mid-flight.
 */
export default async function run({ fx, shot }) {
  // soldier contact
  await fx(`fx.setPosition('4k4/9/9/4p4/4P4/9/9/9/9/4K4 w')`);
  await fx('await fx.stepFrames(2)');
  await fx('await fx.scrubCapture(49, 58, 2, 0.5)');
  await fx('await fx.stepFrames(50)'); // camera spring settles on frozen units
  await shot('soldier-beat2-contact');
  console.log('soldier b2', JSON.stringify(await fx('return window.__fx.debug.choreo.state()')));

  // chariot pass-over contact
  await fx(`fx.setPosition('3k5/9/9/4p4/9/9/9/4R4/9/5K3 w')`);
  await fx('await fx.stepFrames(2)');
  await fx('await fx.scrubCapture(22, 58, 2, 0.5)');
  await fx('await fx.stepFrames(50)');
  await shot('chariot-beat2-contact');
  console.log('chariot b2', JSON.stringify(await fx('return window.__fx.debug.choreo.state()')));

  // chariot beat3: victim thrown clear of the wheel line
  await fx('await fx.scrubCapture(22, 58, 3, 0.45)');
  await fx('await fx.stepFrames(50)');
  await shot('chariot-beat3-clear');

  // trebuchet short shot (2 squares): arc apex sane
  await fx(`fx.setPosition('3k5/9/9/4p4/4P4/4C4/9/9/9/5K3 w')`);
  await fx('await fx.stepFrames(2)');
  await fx('await fx.scrubCapture(40, 58, 1, 0.8)'); // mid-flight
  await fx(`fx.setCamera({ azimuthDeg: 78, pitchDeg: 14, distance: 5.5, target: { x: 0, y: 0.5, z: -1 } })`);
  await fx('await fx.stepFrames(40)');
  await shot('treb-short-arc');
  console.log('treb short', JSON.stringify(await fx('return window.__fx.debug.choreo.state()')));

  // trebuchet long shot (7 squares) mid-flight from the side
  await fx(`fx.setPosition('2k1C4/9/9/9/4P4/9/9/4p4/9/4K4 w')`);
  await fx('await fx.stepFrames(2)');
  await fx('await fx.scrubCapture(85, 22, 1, 0.75)');
  await fx(`fx.setCamera({ azimuthDeg: 84, pitchDeg: 12, distance: 9, target: { x: 0.2, y: 0.9, z: -1 } })`);
  await fx('await fx.stepFrames(40)');
  await shot('treb-long-arc');
  console.log('treb long', JSON.stringify(await fx('return window.__fx.debug.choreo.state()')));
}
