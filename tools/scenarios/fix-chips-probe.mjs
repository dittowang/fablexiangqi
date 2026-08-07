/**
 * FIXER probe: chip airborne time during the cannon capture (defect 6).
 */
export default async function run({ fx }) {
  await fx(`fx.setPosition('3k5/9/9/4p4/9/4P4/9/4C4/9/5K3 w')`);
  await fx('await fx.stepFrames(3)');
  await fx('fx.move(22, 58)');
  for (let i = 0; i < 34; i++) {
    await fx('await fx.stepFrames(4, 33.33)');
    const chips = await fx('return window.__fx.debug.choreo.chips()');
    if (!chips.length) continue;
    const fly = chips.filter((c) => c[0] === 1);
    const maxY = Math.max(...chips.map((c) => c[1]));
    const maxV = fly.length ? Math.max(...fly.map((c) => c[2])) : 0;
    console.log('t=' + (i * 0.1333).toFixed(2), 'active', chips.length, 'fly', fly.length, 'maxY', maxY.toFixed(2), 'maxFlyV', maxV.toFixed(2));
  }
}
