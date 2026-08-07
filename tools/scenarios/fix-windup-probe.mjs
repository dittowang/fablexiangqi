/**
 * FIXER probe: soldier capture beat-1 windup readability + trebuchet timing.
 * Scrubs beat 1 at several t01 with a close camera; logs trebuchet sling
 * world position per frame to find when visible arm motion starts.
 */
export default async function run({ fx, shot }) {
  // --- soldier x soldier windup scrub ---------------------------------------
  await fx(`fx.setPosition('4k4/9/9/4p4/4P4/9/9/9/9/4K4 w')`);
  await fx('await fx.stepFrames(2)');
  for (const t of [0.5, 0.6, 0.7, 0.8, 0.9, 0.97]) {
    await fx(`await fx.scrubCapture(49, 58, 1, ${t})`);
    await fx(`fx.setCamera({ azimuthDeg: 40, pitchDeg: 18, distance: 2.6, target: { x: 0.5, y: 0.45, z: 0.8 } })`);
    await fx('await fx.stepFrames(30)');
    await shot(`sold-windup-${Math.round(t * 100)}`);
    const st = await fx('return window.__fx.debug.choreo.state()');
    console.log('t01', t, JSON.stringify(st));
  }

  // --- trebuchet: when does the sling visibly move? -------------------------
  await fx(`fx.setPosition('3k5/9/9/4p4/9/4P4/9/4C4/9/5K3 w')`);
  await fx('await fx.stepFrames(3)');
  const dump = await fx('return window.__fx.debug.choreo.dump()');
  const treb = dump.find((d) => d.kind.includes('cannon'));
  await fx('window.__fx.debug.choreo.unfreeze()');
  await fx('fx.move(22, 58)');
  let prev = null;
  for (let i = 0; i < 40; i++) {
    await fx('await fx.stepFrames(4, 33.33)');
    const b = await fx(`return window.__fx.debug.choreo.bones(${treb.id}, ['tArm','tSling'])`);
    const st = await fx('return window.__fx.debug.choreo.state()');
    const s = b.tSling ?? [0, 0, 0];
    const d = prev ? Math.hypot(s[0] - prev[0], s[1] - prev[1], s[2] - prev[2]) : 0;
    prev = s;
    console.log(
      't=' + (i * 4 * 33.33 / 1000).toFixed(2),
      'sling', JSON.stringify(s), 'dMove', d.toFixed(3),
      'raw', (st.rawElapsed + '').slice(0, 5), 'stones', st.stones,
    );
  }
}
