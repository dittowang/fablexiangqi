/**
 * grade-scope — side-by-side captures for the endgame grade scope +
 * backdrop framing work.
 *
 *   node tools/capture.mjs run --script tools/scenarios/grade-scope.mjs --out shots/grade
 *
 * Shoots default / low / ots-red in day (development) and dusk (endgame)
 * phases, plus the intro staging wide pose (ground-wash seam check).
 */
const INTRO_POSE =
  '{ azimuthDeg: 26, pitchDeg: 21, distance: 16.5, target: { x: 0, y: 0.25, z: 0.2 } }';

export default async ({ fx, shot }) => {
  await fx('await fx.stepFrames(30)');

  for (const phase of ['development', 'endgame']) {
    await fx(`fx.forcePhase(${JSON.stringify(phase)})`);
    await fx('await fx.stepFrames(120)'); // let the 2.5 s mood lerp finish
    for (const cam of ['default', 'low', 'ots-red']) {
      await fx(`fx.setCamera(${JSON.stringify(cam)})`);
      await fx('await fx.stepFrames(90)');
      await shot(`${phase}-${cam}`);
    }
    // intro staging wide pose — world beyond the table
    await fx(`fx.debug.camera.cutTo(${INTRO_POSE})`);
    await fx('await fx.stepFrames(120)');
    await shot(`${phase}-introwide`);
    await fx('fx.debug.camera.popPose()');
    await fx('await fx.stepFrames(30)');
  }
};
