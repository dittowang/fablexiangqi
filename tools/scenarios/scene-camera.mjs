/**
 * scene-camera — verifies the CameraRig event-cut language is damped
 * (zero hard cuts) and returns through the pose stack.
 *
 *   node tools/capture.mjs run --script tools/scenarios/scene-camera.mjs --out shots/scene/cam
 *
 * Sequence: default pose → cutTo river focus (locked, holdS) → frames
 * during travel (must show intermediate poses, not a jump) → pushIn →
 * shake → auto-release back to default.
 */
export default async ({ fx, shot }) => {
  await fx('await fx.stepFrames(20)');
  await shot('default');

  // cutTo a low river-focused pose with a 1.2 s hold
  await fx(
    "fx.debug.camera.cutTo({ azimuthDeg: 10, pitchDeg: 24, distance: 4.5, target: { x: 0, y: -0.05, z: 0 } }, { holdS: 1.2, lock: true })",
  );
  await fx('await fx.stepFrames(6)'); // 0.1 s in — must be mid-travel
  await shot('cut-early');
  await fx('await fx.stepFrames(30)'); // 0.6 s — nearly arrived
  await shot('cut-arrived');

  // push-in impulse while held
  await fx('fx.debug.camera.pushIn(0.6, 0.4)');
  await fx('await fx.stepFrames(14)');
  await shot('pushed-in');

  // shake at contact magnitude
  await fx('fx.debug.camera.shake(0.05)');
  await fx('await fx.stepFrames(3)');
  await shot('shake');

  // hold expires → spring back toward default
  await fx('await fx.stepFrames(40)');
  await shot('returning');
  await fx('await fx.stepFrames(80)');
  await shot('returned');
};
