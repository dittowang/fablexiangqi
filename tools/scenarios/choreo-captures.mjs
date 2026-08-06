/**
 * Three-beat capture choreography — one staged capture per attacker type.
 * Deterministic: moves are fired WITHOUT await, then frames are stepped
 * (33.33 ms) with a shot every 4 frames until the move resolves.
 *
 *   node tools/capture.mjs run --script tools/scenarios/choreo-captures.mjs \
 *     --out shots/choreo [--only soldier]
 */

const CASES = [
  // [name, fen, fromSq, toSq]
  ['soldier', '4k4/9/9/4p4/4P4/9/9/9/9/4K4 w', 49, 58],
  ['advisor', '4k4/9/9/9/9/9/9/5p3/4A4/3K5 w', 13, 23],
  ['general', '3k5/9/9/9/9/9/9/9/4p4/4K4 w', 4, 13],
  ['horse', '3k5/9/9/4p4/9/3N5/9/9/9/5K3 w', 39, 58],
  ['elephant', '3k5/9/9/9/9/2B6/9/4p4/9/5K3 w', 38, 22],
  ['chariot', '3k5/9/9/4p4/9/9/9/4R4/9/5K3 w', 22, 58],
  ['cannon', '3k5/9/9/4p4/9/4P4/9/4C4/9/5K3 w', 22, 58],
];

export default async function run({ fx, shot, opts }) {
  const only = opts.only ? String(opts.only) : null;
  for (const [name, fen, from, to] of CASES) {
    if (only && name !== only) continue;
    await fx(`fx.setPosition(${JSON.stringify(fen)})`);
    // readable staging camera; the beat-2 OTS cut takes over on its own
    await fx(`fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })`);
    await fx('await fx.stepFrames(3)');
    await fx(`fx.move(${from}, ${to})`);
    // one shot per 8 frames; the trebuchet needs the longest tail (fire +
    // flight + post-impact travel to the square)
    const iters = name === 'cannon' ? 50 : 34;
    for (let i = 0; i < iters; i++) {
      await fx('await fx.stepFrames(4, 33.33)');
      if (i % 2 === 0) await shot(`${name}-${String(i).padStart(2, '0')}`);
    }
    const st = await fx('return fx.state()');
    const busy = await fx('return window.__fx.debug.game.busy()');
    const choreo = await fx('return window.__fx.debug.choreo.state()');
    const audio = await fx('return (window.__fx.debug.audioLog ?? []).slice(-14).map(a=>a.cue)');
    console.log(name, 'state', JSON.stringify(st), 'busy', busy, 'choreo', JSON.stringify(choreo));
    console.log(name, 'audio', JSON.stringify(audio));
  }
}
