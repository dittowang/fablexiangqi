/**
 * FIXER probe: elephant non-capture walk — bone world positions + mid-walk
 * screenshot (defect 1 verification), and soldier attack action weights at
 * beat-1 windup (defect 2 diagnosis).
 */
const BONES = ['qRoot', 'qChest', 'legFL3', 'legBL3'];

export default async function run({ fx, shot }) {
  await fx(`fx.setPosition('3k5/9/9/9/9/2B6/9/4p4/9/5K3 w')`);
  await fx('await fx.stepFrames(3)');
  const dump = await fx('return window.__fx.debug.choreo.dump()');
  const id = dump.find((d) => d.kind.includes('elephant')).id;
  await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 6.5, target: { x: -3, y: 0.3, z: 1.5 } })`);
  await fx('fx.move(38, 18)');
  for (let i = 0; i < 12; i++) {
    await fx('await fx.stepFrames(4, 33.33)');
    if (i % 3 === 0) {
      const b = await fx(`return window.__fx.debug.choreo.bones(${id}, ${JSON.stringify(BONES)})`);
      const root = (await fx('return window.__fx.debug.choreo.dump()')).find((d) => d.id === id).root;
      console.log('f' + i * 4, 'root', JSON.stringify(root), JSON.stringify(b));
    }
    if (i === 5) await shot('eleph-midwalk-fixed');
  }

  // soldier windup: action weights at beat1 t01=0.9
  await fx(`fx.setPosition('4k4/9/9/4p4/4P4/9/9/9/9/4K4 w')`);
  await fx('await fx.stepFrames(2)');
  const d2 = await fx('return window.__fx.debug.choreo.dump()');
  const sid = d2.find((d) => d.kind === 'han-soldier').id;
  for (const t of [0.55, 0.75, 0.9]) {
    await fx(`await fx.scrubCapture(49, 58, 1, ${t})`);
    const a = await fx(`return window.__fx.debug.choreo.anim(${sid})`);
    console.log('t01', t, JSON.stringify(a));
  }
}
