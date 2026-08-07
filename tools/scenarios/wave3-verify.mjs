/**
 * Verification of the post-critic inline fixes:
 *  1. long-arc cannon capture: corpse sinks once, no reversal, body reaches
 *     the captured row (blocker fix)
 *  2. soldier walk stride stays on the plinth (gait-exact speeds)
 *  3. chariot facing a piece: pony noses clear of the neighbor (close crop)
 *  4. cannon parked before a general: mast below the crown (default cam)
 *  5. intro march: entries on the table rim, no air-walking
 */
export default async function run({ page, fx, shot }) {
  // --- 1. long-arc cannon capture -----------------------------------------
  await fx('fx.setPosition("4k4/9/9/9/9/9/9/C1P4r1/9/3K5 w")');
  await fx('await fx.stepFrames(4)');
  await fx('fx.move(sq(0,2), sq(7,2))');
  // step well past impact + sink + row placement; sample the corpse Y
  const ys = [];
  for (let i = 0; i < 60; i++) {
    await fx('await fx.stepFrames(10)');
    const dump = await fx('return __fx.debug.choreo.dump()');
    const victim = dump.find((d) => d.kind && d.kind.includes('chariot'));
    ys.push(victim ? Number(victim.rootY ?? victim.y ?? 0).toFixed(3) : 'hidden/placed');
    const busy = await fx('return fx.debug.game.busy()');
    if (!busy && i > 40) break;
  }
  console.log('victim y trace:', JSON.stringify(ys));
  await shot('longarc-after');

  // --- 2. soldier stride ---------------------------------------------------
  await fx('fx.setPosition("4k4/9/9/9/9/9/4P4/9/9/3K5 w")');
  await fx('fx.setCamera({azimuthDeg: 55, pitchDeg: 16, distance: 2.6, target: {x: 0, y: 0.3, z: 1.2}})');
  await fx('await fx.stepFrames(4)');
  await fx('fx.move(sq(4,3), sq(4,4))');
  for (let i = 0; i < 5; i++) {
    await fx('await fx.stepFrames(9)');
    await shot(`stride-${i}`);
  }
  for (let i = 0; i < 12; i++) {
    await fx('await fx.stepFrames(20)');
    const busy = await fx('return fx.debug.game.busy()');
    if (!busy) break;
  }

  // --- 3. chariot noses vs neighbor ---------------------------------------
  await fx('fx.setPosition("3k5/9/9/9/9/9/4p4/4R4/9/3K5 w")');
  await fx('fx.setCamera({azimuthDeg: 82, pitchDeg: 12, distance: 3.4, target: {x: 4, y: 0.45, z: 1.0}})');
  await fx('await fx.stepFrames(6)');
  await shot('chariot-vs-neighbor');

  // --- 4. cannon before general -------------------------------------------
  await fx('fx.setPosition("3k5/4c4/9/9/9/9/9/9/9/3K5 w")');
  await fx('fx.setCamera("default")');
  await fx('await fx.stepFrames(6)');
  await shot('cannon-before-general');

  // --- 5. intro entries ----------------------------------------------------
  await fx('fx.newGame("medium", {intro: true})');
  for (let i = 0; i < 7; i++) {
    await fx('await fx.stepFrames(30)');
    await shot(`intro-${i}`);
  }
  const state = await fx('return fx.state()');
  console.log('state:', JSON.stringify(state));
}
