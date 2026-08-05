// HUD owner scenario: eval bar extremes + button hover/press states.
// Run with: node tools/capture.mjs run --script tools/scenarios/hud-states.mjs \
//   --out shots/hud/states --params "hud=1&screen=play"
export default async ({ fx, shot }) => {
  await fx('await fx.stepFrames(30)');
  // eval extremes (kill the driver's sweep by writing after it each frame)
  for (const cp of [300, 0, -300]) {
    await fx(`
      const hud = fx.debug.hud;
      hud.setEval(${cp});
      // step a lot so the eval spring settles on the target
      for (let i = 0; i < 40; i++) { hud.setEval(${cp}); await fx.stepFrames(1); }
    `);
    await shot(`eval${cp}`);
  }
  // hover the takeback button (bottom row, find via hitTest sweep)
  const found = await fx(`
    const hud = fx.debug.hud;
    for (let x = 200; x < window.innerWidth - 100; x += 4) {
      const a = hud.hitTest(x, window.innerHeight - 40);
      if (a === 'takeback') { return { x, y: window.innerHeight - 40 }; }
    }
    return null;
  `);
  if (!found) throw new Error('takeback button not found by hitTest sweep');
  await fx(`fx.debug.hud.hover(${found.x}, ${found.y}); await fx.stepFrames(4)`);
  await shot('hover-takeback');
  await fx(`fx.debug.hud.press(${found.x}, ${found.y}); await fx.stepFrames(4)`);
  await shot('press-takeback');
  await fx(`fx.debug.hud.release(${found.x}, ${found.y}); await fx.stepFrames(4)`);
};
