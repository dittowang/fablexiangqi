/**
 * render-lines — line-quality verification for the gongbi pipeline.
 *
 *   node tools/capture.mjs run --script tools/scenarios/render-lines.mjs \
 *        --out shots/render/lines --params "render=1"
 *
 * Captures:
 *   00 default cam            — whole board, hull+sobel composite
 *   01 portrait dummy         — close framing on the skinned dummy
 *   02 far zoom-out           — stroke width must match 00/01 in px
 *   03 sobel-only             — interior creases alone (no hull silhouettes)
 *   04 hull-only              — silhouettes alone (no sobel)
 *   05 full again             — 03+04 must not double anywhere in 05
 */
export default async ({ fx, shot }) => {
  // mount the render debug stage (main.ts lacks the ?render route in W1)
  await fx(`await import('/src/render/debugStage.ts').then(m => m.armStandalone())`);
  await fx('await fx.stepFrames(3)'); // one render to harvest ctx + mount, then settle
  await fx(`fx.setCamera('default')`);
  await fx('await fx.stepFrames(20)');
  await shot('default-full');

  // portrait framing on the dummy (world pos ~ (0.9, 0.55, -0.55))
  await fx(
    `fx.setCamera({ azimuthDeg: 24, pitchDeg: 18, distance: 2.1, target: { x: 0.9, y: 0.55, z: -0.55 } })`,
  );
  await fx('await fx.stepFrames(20)');
  await shot('portrait-dummy');

  // far zoom-out — strokes must hold the same pixel weight
  await fx(`fx.setCamera({ azimuthDeg: 0, pitchDeg: 50, distance: 21, target: { x: 0, y: 0, z: 0 } })`);
  await fx('await fx.stepFrames(20)');
  await shot('far-zoom');

  // isolation shots at the default camera
  await fx(`fx.setCamera('default')`);
  await fx('await fx.stepFrames(20)');
  await fx(`window.__fx.debug.render.setDebugMode('sobel')`);
  await fx('await fx.stepFrames(2)');
  await shot('sobel-only');

  await fx(`window.__fx.debug.render.setDebugMode('hull')`);
  await fx('await fx.stepFrames(2)');
  await shot('hull-only');

  await fx(`window.__fx.debug.render.setDebugMode('full')`);
  await fx('await fx.stepFrames(2)');
  await shot('full-again');
};
