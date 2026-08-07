/**
 * FIXER regression check: horse canter locomotion (legs were NaN before the
 * measure fix — must now animate cleanly), horse attack capture, and the
 * chariot-x-horse death (combat clips must look as approved).
 */
export default async function run({ fx, shot, opts }) {
  const only = opts.only ? String(opts.only) : null;

  if (!only || only === 'walk') {
    await fx(`fx.setPosition('3k5/9/9/9/9/3N5/9/9/9/5K3 w')`);
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 30, distance: 5.5, target: { x: -0.5, y: 0.3, z: 1.5 } })`);
    await fx('await fx.stepFrames(3)');
    await fx('fx.move(48, 64)'); // (3,5)->(1,7): canter (dist>2.1)
    for (let i = 0; i < 12; i++) {
      await fx('await fx.stepFrames(4, 33.33)');
      await shot(`horse-canter-${String(i).padStart(2, '0')}`);
    }
  }

  if (!only || only === 'cap') {
    await fx(`fx.setPosition('3k5/9/9/4p4/9/3N5/9/9/9/5K3 w')`);
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`);
    await fx('await fx.stepFrames(3)');
    await fx('fx.move(39, 58)');
    for (let i = 0; i < 24; i++) {
      await fx('await fx.stepFrames(4, 33.33)');
      if (i % 2 === 0) await shot(`horse-x-sold-${String(i).padStart(2, '0')}`);
    }
  }

  if (!only || only === 'death') {
    // chariot takes horse — horse rear+topple death must match approved look
    await fx(`fx.setPosition('3k5/9/9/4n4/9/9/9/4R4/9/5K3 w')`);
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`);
    await fx('await fx.stepFrames(3)');
    await fx('fx.move(22, 58)');
    for (let i = 0; i < 28; i++) {
      await fx('await fx.stepFrames(4, 33.33)');
      if (i % 2 === 0) await shot(`char-x-horse-${String(i).padStart(2, '0')}`);
    }
  }
}
