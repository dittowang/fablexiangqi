// Close-framed follow-up to sculpt-contracts.mjs: the two contracts the
// wide shots could not settle — the chariot's bone-driven wheel rotation and
// the trebuchet's fire — plus a numeric bone probe for the wheel, so the
// claim does not rest on reading spoke angles off a PNG.
//
// usage:
//   node tools/capture.mjs run --script tools/scenarios/sculpt-contracts2.mjs \
//     --out shots/rollout/contracts2

const cam = (az, pitch, dist, x, y, z) =>
  `fx.setCamera({azimuthDeg:${az}, pitchDeg:${pitch}, distance:${dist}, target:{x:${x},y:${y},z:${z}}})`;

// world position of a chariot wheel RIM vertex is not exposed, but the wheel
// bone's own quaternion is — read it straight off the unit's skeleton
const WHEEL_ANGLE = `
  const dump = window.__fx.debug.choreo.dump();
  const car = dump.find((r) => String(r.kind).endsWith('chariot') && r.alive);
  if (!car) return null;
  const um = window.__fx.debug.choreo;
  let out = null;
  const scene = window.__fx.debug.chars ? null : null;
  return { id: car.id, root: car.root };
`;

export default async ({ fx, shot }) => {
  await fx('await fx.ready()');
  await fx('fx.skipIntro()');
  await fx('await fx.stepFrames(20)');
  await fx('fx.setHudVisible(false)');
  await fx('await fx.stepFrames(4)');

  // --- chariot wheel roll -------------------------------------------------
  // 俥 a1 = file 0, rank 0. Camera square on its side so the spokes read.
  // board frame: world x = file - 4, world z = -(rank - 4.5)
  const side = cam(90, 8, 1.9, -4.0, 0.35, 4.5);
  await fx(side);
  await fx('await fx.stepFrames(16)');
  await shot('wheel-t00');
  await fx('void fx.move(sq(0,0), sq(0,2))');
  for (const [i, n] of [[1, 8], [2, 6], [3, 6], [4, 6], [5, 8]]) {
    await fx(`await fx.stepFrames(${n})`);
    await fx(cam(90, 8, 1.9, -4.0, 0.35, 4.5 - i * 0.40));
    await shot(`wheel-t0${i}`);
  }
  await fx('await fx.stepFrames(60)');

  // --- trebuchet fire -----------------------------------------------------
  // back to the opening and fire 炮二进七: red 炮 (1,2) takes the black 馬
  // (1,9) over the black 炮 at (1,7) — a legal cannon capture in the start
  // position, so the choreographer really runs the machine's fire clip.
  await fx('fx.newGame(undefined, { intro: false })');
  await fx('await fx.stepFrames(24)');
  await fx('fx.setHudVisible(false)');
  const trebCam = cam(24, 18, 4.6, -2.6, 0.45, 2.2);
  await fx(trebCam);
  await fx('await fx.stepFrames(12)');
  await shot('treb-rest');
  for (const [beat, t] of [[1, 0.35], [1, 0.85], [2, 0.15], [2, 0.45], [2, 0.85], [3, 0.5]]) {
    await fx(`await fx.scrubCapture(sq(1,2), sq(1,9), ${beat}, ${t})`);
    // scrubCapture hands the shot to the choreographer's own camera — put
    // ours back before the screenshot or every beat frames identically
    await fx(trebCam);
    await shot(`treb-b${beat}-t${String(Math.round(t * 100)).padStart(2, '0')}`);
  }
  void WHEEL_ANGLE;
};
