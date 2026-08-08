// Showcase interaction: a synthetic pointer drag must spin the unit (yaw
// changes) while the ORBIT CAMERA stays locked, and the wheel must zoom
// the portrait framing within limits.
// Run: node tools/capture.mjs run --script tools/scenarios/codex-rotate.mjs --out shots/codex/rotate
export default async ({ page, fx, shot }) => {
  await fx("fx.debug.hud.act('codex-open-play'); await fx.stepFrames(60)");
  const before = await fx('return fx.debug.codex.showcase()');
  await shot('before-drag');

  // drag right through the middle of the showcase window
  const cx = 600;
  const cy = 470;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 22, cy);
  await page.mouse.up();
  await fx('await fx.stepFrames(4)');
  const after = await fx('return fx.debug.codex.showcase()');
  const dYaw = after.yaw - before.yaw;
  if (Math.abs(dYaw) < 0.25) throw new Error(`drag did not rotate the unit: dYaw=${dYaw}`);
  await shot('after-drag');

  // the camera itself must not have orbited (rig locked by the showcase)
  const pose = await fx('return fx.debug.camera.pose()');
  if (Math.abs(pose.goalAzimuthDeg) > 0.01) {
    throw new Error(`camera orbited during codex drag: ${pose.goalAzimuthDeg}deg`);
  }

  // wheel zooms in within limits
  await page.mouse.wheel(0, -400);
  await fx('await fx.stepFrames(35)');
  const zoomed = await fx('return fx.debug.codex.showcase()');
  if (!(zoomed.zoom < before.zoom)) throw new Error(`wheel did not zoom: ${zoomed.zoom}`);
  await shot('zoomed-in');

  // exit restores the world and hands the camera back
  await fx("fx.debug.hud.act('codex-exit'); await fx.stepFrames(16)");
  const post = await fx('return fx.debug.camera.pose()');
  if (post.locked) throw new Error('camera still locked after codex exit');
  await shot('world-restored');
};
