// Soldier sculpt review — codex-range portraits, a 4-angle rotation series,
// a face close-up and a silhouette pair, for the 兵/卒 form rebuild.
//
// usage:
//   node tools/capture.mjs run --script tools/scenarios/sculpt-soldier.mjs \
//     --out shots/sculpt/<before|after> --params "gallery=1"
//
// The gallery stage (?gallery=1) is the codex framing: one unit on the
// neutral stone disc at the origin, camera orbiting it.

const pose = (az, dist, y, pitch = 10) =>
  `fx.setCamera({azimuthDeg:${az}, pitchDeg:${pitch}, distance:${dist}, target:{x:0,y:${y},z:0}})`;

// soldier: height 0.575 + plinth 0.09 → crown ≈ 0.66, chest ≈ 0.42, head ≈ 0.56
const FULL = { dist: 1.5, y: 0.36 };
const FACE = { dist: 0.62, y: 0.565 };

export default async ({ fx, shot }) => {
  await fx('await fx.ready()');
  await fx('fx.setHudVisible(false)');

  for (const kind of ['han-soldier', 'chu-soldier']) {
    await fx(`window.__fx.debug.chars.show(${JSON.stringify(kind)})`);
    // full-figure rotation series (front / three-quarter / profile / back)
    for (const az of [0, 45, 90, 180]) {
      await fx(pose(az, FULL.dist, FULL.y));
      await fx('await fx.stepFrames(26)');
      await shot(`${kind}-rot${String(az).padStart(3, '0')}`);
    }
    // face close-up — ink-line read at maximum codex zoom
    await fx(pose(8, FACE.dist, FACE.y, 4));
    await fx('await fx.stepFrames(26)');
    await shot(`${kind}-face`);
    // arm/joint close-up — limb continuity through elbow + shoulder
    await fx(pose(58, 0.78, 0.45, 6));
    await fx('await fx.stepFrames(26)');
    await shot(`${kind}-arm`);
    // ramp-band check: does the quantized gongbi step CURVE around the arm
    // and torso as a continuous contour, and is it still a hard step?
    await fx(pose(28, 0.52, 0.44, 3));
    await fx('await fx.stepFrames(26)');
    await shot(`${kind}-bands`);
  }

  // silhouette pair — each soldier alone at the SAME framing, so the
  // comparison is about the form and not about where it stands
  await fx('fx.setSilhouette(true)');
  for (const kind of ['han-soldier', 'chu-soldier']) {
    await fx(`window.__fx.debug.chars.show(${JSON.stringify(kind)})`);
    await fx(pose(0, FULL.dist, FULL.y));
    await fx('await fx.stepFrames(26)');
    await shot(`sil-${kind}`);
    await fx(pose(52, FULL.dist, FULL.y));
    await fx('await fx.stepFrames(26)');
    await shot(`sil-${kind}-3q`);
  }
  await fx('fx.setSilhouette(false)');
};
