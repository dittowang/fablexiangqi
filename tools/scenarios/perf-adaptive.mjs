/**
 * Adaptive-DPR ladder verification against MAIN's live governor (not the
 * debugStage instance): synthetic 30ms frame costs must ladder the DPR
 * down 2.0 → 1.25, and synthetic 8ms costs must return it to 2.0. The
 * governor's cooldown runs on clock.t, so each synthetic note is paired
 * with one stepped frame. Verifies the applied pixelRatio follows.
 */
export default async function run({ fx }) {
  const feed = async (ms, n) =>
    fx(
      `
      const a = window.__fx.debug.perf.adaptive;
      for (let k = 0; k < i; k++) {
        await fx.stepFrames(1, 16.667);
        a.note(${ms});
      }
      return { dpr: a.dpr(), ema: a.ema(), pixelRatio: fx.perf().pixelRatio, history: a.history() };
    `,
      { i: n },
    );

  await fx('await fx.stepFrames(5)');
  const start = await fx('const a = window.__fx.debug.perf.adaptive; return { dpr: a.dpr(), pixelRatio: fx.perf().pixelRatio }');
  console.log('start:', JSON.stringify(start));
  if (start.dpr !== 2) throw new Error('expected starting dpr 2.0');

  // warmup frames (45) + three down-steps with 1s cooldowns → feed plenty
  const down = await feed(30, 320);
  console.log('after 30ms x320:', JSON.stringify({ dpr: down.dpr, pixelRatio: down.pixelRatio }));
  console.log('history:', JSON.stringify(down.history));
  if (down.dpr !== 1.25) throw new Error(`expected floor dpr 1.25, got ${down.dpr}`);
  if (down.pixelRatio !== 1.25) throw new Error(`pixelRatio did not follow: ${down.pixelRatio}`);
  const downSteps = down.history.map((h) => h.dpr);
  const wantDown = [1.75, 1.5, 1.25];
  if (JSON.stringify(downSteps.slice(0, 3)) !== JSON.stringify(wantDown))
    throw new Error(`ladder down out of order: ${JSON.stringify(downSteps)}`);

  // recovery: 8ms frames → EMA under 0.65×20 → climb back to 2.0
  const up = await feed(8, 320);
  console.log('after 8ms x320:', JSON.stringify({ dpr: up.dpr, pixelRatio: up.pixelRatio }));
  console.log('history:', JSON.stringify(up.history));
  if (up.dpr !== 2) throw new Error(`expected recovery to dpr 2.0, got ${up.dpr}`);
  if (up.pixelRatio !== 2) throw new Error(`pixelRatio did not recover: ${up.pixelRatio}`);
  console.log('adaptive DPR ladder OK: 2.0 -> 1.25 -> 2.0');
}
