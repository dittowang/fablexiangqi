// Soldier sculpt review at the GAMEPLAY camera — the priority distance.
// Start position, both armies' soldier ranks in frame, lit + silhouette.
//
// usage:
//   node tools/capture.mjs run --script tools/scenarios/sculpt-field.mjs \
//     --out shots/sculpt/<before|after>-field

const RANKS = `fx.setCamera({azimuthDeg:0, pitchDeg:26, distance:6.6, target:{x:0,y:0.18,z:0}})`;

export default async ({ fx, shot }) => {
  await fx('await fx.ready()');
  await fx('fx.skipIntro()');
  await fx('fx.setHudVisible(false)');
  await fx('await fx.stepFrames(20)');

  // 1. the shipped default camera — whole board, the real playing view
  await fx("fx.setCamera('default')");
  await fx('await fx.stepFrames(40)');
  await shot('default');

  // 2. soldier ranks front and centre (both 兵 rank 3 and 卒 rank 6 in frame)
  await fx(RANKS);
  await fx('await fx.stepFrames(40)');
  await shot('ranks');

  // 3. over-the-shoulder — the closest the player ever gets in play
  await fx("fx.setCamera('ots-red')");
  await fx('await fx.stepFrames(40)');
  await shot('ots');

  // 4. silhouette at the ranks distance
  await fx('fx.setSilhouette(true)');
  await fx(RANKS);
  await fx('await fx.stepFrames(12)');
  await shot('ranks-silhouette');
  await fx('fx.setSilhouette(false)');
};
