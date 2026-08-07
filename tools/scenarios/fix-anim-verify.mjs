/**
 * FIXER verification captures for the anim defect list:
 *  A. elephant locomotion (defect 1) — frames every 133 ms, crit-like camera
 *  B. elephant x soldier capture (defect 1 overlap) — beat-1 tail frames
 *  C. soldier x soldier capture at 60 fps (defects 2+5) — windup->knockback
 *  D. cannon x chariot capture wide (defects 3+4+6) — full timeline
 * Run: node tools/capture.mjs run --script tools/scenarios/fix-anim-verify.mjs --out shots/fix-anim/<sub>  --only A|B|C|D
 */
export default async function run({ fx, shot, opts }) {
  const only = opts.only ? String(opts.only) : null;

  if (!only || only === 'A') {
    await fx(`fx.setPosition('3k5/9/9/9/9/2B6/9/4p4/9/5K3 w')`);
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 30, distance: 5.5, target: { x: -3, y: 0.3, z: 1.5 } })`);
    await fx('await fx.stepFrames(3)');
    await fx('fx.move(38, 18)');
    for (let i = 0; i < 14; i++) {
      await fx('await fx.stepFrames(4, 33.33)');
      await shot(`loco-eleph-${String(i).padStart(2, '0')}`);
    }
  }

  if (!only || only === 'B') {
    await fx(`fx.setPosition('3k5/9/9/9/9/2B6/9/4p4/9/5K3 w')`);
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`);
    await fx('await fx.stepFrames(3)');
    await fx('fx.move(38, 22)');
    for (let i = 0; i < 26; i++) {
      await fx('await fx.stepFrames(4, 33.33)');
      if (i >= 6) await shot(`cap-eleph-x-sold-${String(i).padStart(2, '0')}`);
    }
  }

  if (!only || only === 'C') {
    await fx(`fx.setPosition('4k4/9/9/4p4/4P4/9/9/9/9/4K4 w')`);
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`);
    await fx('await fx.stepFrames(3)');
    await fx('fx.move(49, 58)');
    // 60 fps, shot every 2 frames from frame 24 to 90 — windup through knockback
    for (let f = 0; f < 96; f += 2) {
      await fx('await fx.stepFrames(2, 16.67)');
      if (f >= 24) await shot(`sold60-${String(f).padStart(3, '0')}`);
    }
  }

  if (!only || only === 'D') {
    await fx(`fx.setPosition('3k5/9/9/4p4/9/4P4/9/4C4/9/5K3 w')`);
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`);
    await fx('await fx.stepFrames(3)');
    await fx('fx.move(22, 58)');
    for (let i = 0; i < 34; i++) {
      await fx('await fx.stepFrames(4, 33.33)');
      await shot(`cann-${String(i).padStart(2, '0')}`);
    }
    const ends = await fx('return window.__fx.debug.choreo.animEnds()');
    console.log('cannon animEnds', ends);
  }
}
