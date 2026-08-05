/**
 * render-shadows — cascade shadow quality + gold-line rule + adaptive DPR.
 *
 *   node tools/capture.mjs run --script tools/scenarios/render-shadows.mjs \
 *        --out shots/render/shadows --params "render=1"
 *
 * Captures:
 *   00 faceted-lathe close     — zero acne on faceted geometry, contact shadow
 *   01 plates-gold             — gold structural outline on lacquer plates
 *   02 haft-gold               — weapon-tagged mesh gets the gold line
 *   03 dummy-sobel-portrait    — skinned prepass: sobel creases on flexed dummy
 *   04 low-sun                 — long shadows across the board, hue-shifted not gray
 * Then adaptive-DPR ladder verification via synthetic frame costs (logged JSON).
 */
export default async ({ fx, shot }) => {
  await fx(`await import('/src/render/debugStage.ts').then(m => m.armStandalone())`);
  await fx('await fx.stepFrames(3)');

  // faceted lathe close-up — acne would show as striping on the facets
  await fx(
    `fx.setCamera({ azimuthDeg: 40, pitchDeg: 24, distance: 1.8, target: { x: 2.6, y: 0.3, z: -0.6 } })`,
  );
  await fx('await fx.stepFrames(20)');
  await shot('faceted-lathe');

  // plate stack — lacquer family → gold structural outline
  await fx(
    `fx.setCamera({ azimuthDeg: -30, pitchDeg: 20, distance: 1.7, target: { x: -2.3, y: 0.35, z: -0.6 } })`,
  );
  await fx('await fx.stepFrames(20)');
  await shot('plates-gold');

  // weapon haft close-up — userData.weapon → gold line
  await fx(
    `fx.setCamera({ azimuthDeg: 65, pitchDeg: 12, distance: 1.4, target: { x: 1.15, y: 0.75, z: -0.55 } })`,
  );
  await fx('await fx.stepFrames(20)');
  await shot('haft-gold');

  // skinned dummy, sobel isolation at portrait distance
  await fx(
    `fx.setCamera({ azimuthDeg: 24, pitchDeg: 18, distance: 2.1, target: { x: 0.9, y: 0.55, z: -0.55 } })`,
  );
  await fx('await fx.stepFrames(20)');
  await fx(`window.__fx.debug.render.setDebugMode('sobel')`);
  await fx('await fx.stepFrames(2)');
  await shot('dummy-sobel-portrait');
  await fx(`window.__fx.debug.render.setDebugMode('full')`);

  // low sun — long hue-shifted wash shadows
  await fx(`window.__fx.debug.render.setSunDir(0.8, 0.35, 0.5)`);
  await fx(`fx.setCamera('default')`);
  await fx('await fx.stepFrames(20)');
  await shot('low-sun');
  await fx(`window.__fx.debug.render.setSunDir(0.45, 0.8, 0.35)`);

  // adaptive DPR: synthetic 24ms frames must walk the ladder down with
  // cooldowns; then 8ms frames walk it back up
  const down = await fx(`return window.__fx.debug.render.feedFrames(24, 400)`);
  const up = await fx(`return window.__fx.debug.render.feedFrames(8, 400)`);
  console.log('adaptive-down:', JSON.stringify(down));
  console.log('adaptive-up:', JSON.stringify(up));
};
