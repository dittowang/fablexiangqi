/**
 * FIXER probe: elephant trunk idle vs walk — shots + trunk bone positions.
 */
const BONES = ['qHead', 'trunk1', 'trunk2', 'trunk3', 'tail1', 'tail2'];

export default async function run({ fx, shot }) {
  await fx(`fx.setPosition('3k5/9/9/9/9/2B6/9/4p4/9/5K3 w')`);
  await fx(`fx.setCamera({ azimuthDeg: 60, pitchDeg: 20, distance: 3.2, target: { x: -2, y: 0.45, z: 0.5 } })`);
  await fx('await fx.stepFrames(20)');
  const dump = await fx('return window.__fx.debug.choreo.dump()');
  const id = dump.find((d) => d.kind.includes('elephant')).id;
  console.log('idle', JSON.stringify(await fx(`return window.__fx.debug.choreo.bones(${id}, ${JSON.stringify(BONES)})`)));
  await shot('trunk-idle');
  await fx('fx.move(38, 18)');
  await fx('await fx.stepFrames(12, 33.33)');
  await fx(`fx.setCamera({ azimuthDeg: 60, pitchDeg: 20, distance: 3.4, target: { x: -2.6, y: 0.45, z: 1.1 } })`);
  console.log('walk', JSON.stringify(await fx(`return window.__fx.debug.choreo.bones(${id}, ${JSON.stringify(BONES)})`)));
  await shot('trunk-walk');
}
