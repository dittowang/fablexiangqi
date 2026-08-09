// 砲 fire contract for the sculpt rollout: an isolated long-arc trebuchet
// capture on an otherwise empty board, framed close on the machine, sampled
// every few frames — so the arm swing, the sling release and the crewman's
// haul are all visible in the same series rather than inferred.
//
//   node tools/capture.mjs run --script tools/scenarios/sculpt-treb.mjs \
//     --out shots/rollout/treb [--army chu]

const FEN_HAN = '3k5/9/9/9/9/C2P3p1/9/9/9/5K3 w';
const FEN_CHU = '5k3/9/9/9/c2p3P1/9/9/9/9/3K5 b';

export default async function run({ fx, shot, opts }) {
  const chu = String(opts?.army ?? 'han') === 'chu';
  await fx(`fx.setPosition(${JSON.stringify(chu ? FEN_CHU : FEN_HAN)})`);
  // machine sits at file 0, rank 4 (Han) / rank 5 (Chu): world x = −4
  const y = chu ? 4.5 - 5 : 4.5 - 4;
  await fx(
    `fx.setCamera({ azimuthDeg: ${chu ? 200 : 20}, pitchDeg: 14, distance: 3.4, target: { x: -3.7, y: 0.45, z: ${y} } })`,
  );
  await fx('await fx.stepFrames(6)');
  await shot('rest');
  await fx(`void fx.move(sq(0,${chu ? 5 : 4}), sq(7,${chu ? 5 : 4}))`);
  for (let i = 0; i < 14; i++) {
    await fx('await fx.stepFrames(4, 33.33)');
    await shot(`t${String(i).padStart(2, '0')}`);
  }
  await fx('await fx.stepFrames(60, 33.33)');
  await shot('settled');
}
