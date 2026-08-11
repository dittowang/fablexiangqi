/**
 * Render-tier probe (PHASE 3, mobile render tier).
 *
 * Reports the DEVICE-INDEPENDENT cost numbers a tier change actually moves —
 * draw calls, scene triangles, render-target pixels per frame, full scene
 * passes, shadow texels, MSAA samples — plus the capability signals
 * core/device.ts uses to latch the tier. It never reports a frame rate:
 * this machine cannot measure a phone GPU.
 *
 *   node tools/capture.mjs run --script tools/scenarios/tier-probe.mjs \
 *     --w 390 --h 844 --dpr 3 --mobile [--params tier=handheld]
 */
export default async function run({ fx, shot, opts }) {
  const caps = await fx(`return {
    matchMedia: typeof matchMedia === 'function',
    hoverHover: matchMedia('(hover: hover)').matches,
    pointerCoarse: matchMedia('(pointer: coarse)').matches,
    maxTouchPoints: navigator.maxTouchPoints,
    innerW: innerWidth, innerH: innerHeight, devicePixelRatio,
  }`);
  console.log('capabilities:', JSON.stringify(caps));

  const tier = await fx('return window.__fx.debug.render ? window.__fx.debug.render.tier() : null');
  console.log('renderTier:', tier);

  await fx('await fx.stepFrames(30)');
  const perf = await fx('return fx.perf()');
  console.log('perf:', JSON.stringify({
    drawCalls: perf.drawCalls,
    triangles: perf.triangles,
    pixelRatio: perf.pixelRatio,
  }));

  const stats = await fx(
    'return window.__fx.debug.render ? window.__fx.debug.render.stats() : null',
  );
  console.log('renderStats:', JSON.stringify(stats, null, 2));

  // adaptive-DPR ladder for THIS tier, driven through main.ts's live governor
  const feed = async (ms, n) =>
    fx(
      `
      const a = window.__fx.debug.perf.adaptive;
      for (let k = 0; k < i; k++) { await fx.stepFrames(1, 16.667); a.note(${ms}); }
      return { dpr: a.dpr(), pixelRatio: fx.perf().pixelRatio, history: a.history() };
    `,
      { i: n },
    );
  const down = await feed(30, 320);
  const up = await feed(8, 320);
  console.log('ladder down:', JSON.stringify({ dpr: down.dpr, pixelRatio: down.pixelRatio }));
  console.log('ladder up:  ', JSON.stringify({ dpr: up.dpr, pixelRatio: up.pixelRatio }));
  console.log('steps:', JSON.stringify(up.history.map((h) => [+h.t.toFixed(2), h.dpr])));

  if (!opts['no-shot']) await shot(`tier-${tier ?? 'unknown'}`);
}
