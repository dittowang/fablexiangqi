/**
 * HUD timing fixes verification:
 *  A) move-record notation must appear at move:animEnd, not at commit
 *     (soldier-takes-soldier: contact ~0.9s, three-beat resolve ~2.3s)
 *  B) the result modal must wait for the finale set piece (~6.3s) instead
 *     of stamping over the general's fall ~1.2s after the mating move
 *
 *   node tools/capture.mjs run --script tools/scenarios/fix-hud-timing.mjs \
 *     --out shots/fix-hud
 */
const CAP_FEN = '4k4/9/9/4p4/4P4/9/9/9/9/4K4 w';
const MATE_FEN = '4k4/p7p/P1P3P1P/9/9/R6N1/3R5/9/9/2BA1K3 w';

export default async function run({ page, fx, shot }) {
  // --- A: record withheld until the capture choreography resolves --------
  await fx(`fx.setPosition(${JSON.stringify(CAP_FEN)})`);
  await fx(`fx.setCamera('default')`);
  await fx('await fx.stepFrames(3)');
  await fx('fx.move(49, 58)'); // 兵五進一, fired without await
  await fx('await fx.stepFrames(2, 33.33)');
  await shot('a-committed-no-record'); // t=0.07s: panel must NOT list the move
  await fx('await fx.stepFrames(40, 33.33)');
  await shot('a-midanim-no-record'); // t=1.4s: contact passed, still absent
  await fx('await fx.stepFrames(45, 33.33)');
  // separate evaluate: stepFrames loops synchronously, so the animEnd
  // promise continuation only flushes between calls — render once more
  await fx('await fx.stepFrames(3, 33.33)');
  await shot('a-animend-record'); // t=3.0s: choreography done, move listed
  const recs = await fx('return window.__fx.debug.game.records()');
  console.log('records-after-anim', JSON.stringify(recs));

  // --- B: result modal gated on the finale --------------------------------
  await fx(`fx.setPosition(${JSON.stringify(MATE_FEN)})`);
  await fx('await fx.stepFrames(5)');
  await fx('fx.move(sq(0,4), sq(4,4))'); // mating slide, fired without await
  // sample: fall (~t2s), ripple (~t5s), modal reveal (~t7.5s+fade)
  const sample = async (frames, name) => {
    let left = frames;
    while (left > 0) {
      const n = Math.min(10, left);
      await page.waitForTimeout(40); // let dynamic imports land
      await fx(`await fx.stepFrames(${n}, 33.33)`);
      left -= n;
    }
    await shot(name);
  };
  await sample(60, 'b-fall-no-modal'); // t=2.0s: general falling, no card
  await sample(90, 'b-ripple-no-modal'); // t=5.0s: victory ripple, no card
  await sample(100, 'b-modal-after-finale'); // t=8.3s: card revealed
  const st = await fx('return fx.state()');
  console.log('state', JSON.stringify(st));
}
