// Animation-contract proof for the 12-unit sculpt rollout.
//
// The rollout changed GEOMETRY only — bone names, hierarchy and the
// identity-rotation rest convention are untouched — but geometry is bound to
// bones, so "untouched" has to be shown in frames, not argued. Every claim
// the guardrails make gets a picture:
//   hand-on-haft   — the rider's fist stays on the polearm through a walk
//   foot plant     — a soldier's boot meets the plinth at footfall
//   wheel roll     — the chariot's wheels turn with travel (WheelBinding)
//   trebuchet fire — tArm/tSling swing and the sling releases
//
// usage:
//   node tools/capture.mjs run --script tools/scenarios/sculpt-contracts.mjs \
//     --out shots/rollout/contracts

const cam = (az, pitch, dist, y, z = 0, x = 0) =>
  `fx.setCamera({azimuthDeg:${az}, pitchDeg:${pitch}, distance:${dist}, target:{x:${x},y:${y},z:${z}}})`;

export default async ({ fx, shot }) => {
  await fx('await fx.ready()');
  await fx('fx.skipIntro()');
  await fx('fx.setHudVisible(false)');
  await fx('await fx.stepFrames(20)');

  // --- the board at the gameplay camera, start position -------------------
  await fx("fx.setCamera('default')");
  await fx('await fx.stepFrames(40)');
  await shot('board-default');
  await fx("fx.setCamera('ots-red')");
  await fx('await fx.stepFrames(30)');
  await shot('board-ots-red');
  await fx("fx.setCamera('ots-black')");
  await fx('await fx.stepFrames(30)');
  await shot('board-ots-black');
  await fx("fx.setCamera('low')");
  await fx('await fx.stepFrames(30)');
  await shot('board-low');
  await fx('fx.setSilhouette(true)');
  await fx("fx.setCamera('default')");
  await fx('await fx.stepFrames(12)');
  await shot('board-silhouette');
  await fx('fx.setSilhouette(false)');

  // --- soldier walk: foot plant + weapon grip through the stride ----------
  // 兵 c4 (file 2, rank 3) steps to rank 4
  await fx(cam(14, 16, 2.4, 0.30, 1.4, -2.6));
  await fx('await fx.stepFrames(20)');
  await shot('walk-before');
  // fire the move WITHOUT awaiting: in deterministic mode its promise only
  // settles while stepFrames advances the clock, so awaiting it first hangs
  await fx('void fx.move(sq(2,3), sq(2,4))');
  await fx('await fx.stepFrames(14)');
  await shot('walk-mid');
  await fx('await fx.stepFrames(60)');
  await shot('walk-after');

  // --- chariot travel: wheels must ROLL with the distance covered ---------
  // 俥 a1 (file 0, rank 0) runs up its file
  await fx(cam(26, 14, 3.4, 0.34, 2.2, -3.4));
  await fx('await fx.stepFrames(20)');
  await shot('wheel-before');
  await fx('void fx.move(sq(0,0), sq(0,2))');
  await fx('await fx.stepFrames(10)');
  await shot('wheel-mid1');
  await fx('await fx.stepFrames(10)');
  await shot('wheel-mid2');
  await fx('await fx.stepFrames(60)');
  await shot('wheel-after');

  // --- horse move: rider hand stays on the haft, legs stay on the barrel --
  await fx(cam(30, 16, 3.0, 0.55, 1.0, -2.4));
  await fx('await fx.stepFrames(16)');
  await shot('horse-before');
  await fx('void fx.move(sq(1,0), sq(2,2))');
  await fx('await fx.stepFrames(16)');
  await shot('horse-mid');
  await fx('await fx.stepFrames(60)');
  await shot('horse-after');

  // --- trebuchet fire: tArm swings, tSling releases, crew hauls -----------
  // put a 炮 in front of a target and scrub its capture beats
  await fx('fx.setPosition("rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1")');
  await fx('await fx.stepFrames(20)');
  await fx(cam(20, 18, 3.2, 0.5, 3.6, -1.0));
  for (const [beat, t, name] of [[1, 0.5, 'treb-windup'], [2, 0.25, 'treb-release'], [2, 0.8, 'treb-flight'], [3, 0.4, 'treb-recover']]) {
    await fx(`await fx.scrubCapture(sq(1,2), sq(1,7), ${beat}, ${t})`);
    await shot(name);
  }
};
