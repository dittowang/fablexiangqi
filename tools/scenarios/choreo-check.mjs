/**
 * 1) Chariot beat-3 scrub: victim now thrown to the CAMERA side of the cab.
 * 2) Check event: fast camera push toward the threatened general, then the
 *    spring returns (no hard cuts). Sequence frames read the push arc.
 */
export default async function run({ fx, shot }) {
  await fx(`fx.setPosition('3k5/9/9/4p4/9/9/9/4R4/9/5K3 w')`);
  await fx('await fx.stepFrames(2)');
  await fx('await fx.scrubCapture(22, 58, 3, 0.4)');
  await fx('await fx.stepFrames(50)');
  await shot('chariot-beat3-sidethrow');

  // check push: red chariot slides to the general's file -> check (black
  // king has an escape square, so no instant mate)
  await fx(`fx.setPosition('3k5/9/6r2/9/9/9/9/4R4/9/4K4 w')`);
  await fx(`fx.setCamera({ azimuthDeg: 20, pitchDeg: 45, distance: 12, target: { x: 0, y: 0.2, z: 0 } })`);
  await fx('await fx.stepFrames(3)');
  await shot('check-before');
  await fx('fx.move(22, 21)'); // R (4,2)->(3,2): same file as k(3,9) => check
  for (let i = 0; i < 16; i++) {
    await fx('await fx.stepFrames(6, 33.33)');
    if (i % 3 === 0) await shot(`check-push-${String(i).padStart(2, '0')}`);
  }
  const st = await fx('return fx.state()');
  console.log('check state', JSON.stringify(st));
}
