/**
 * Tier A/B — shoots every render-tier variant from ONE process against ONE
 * vite server, reloading the page with different `?` overrides between shots.
 *
 * Why a single process: the render tier is latched at boot, so each variant
 * needs its own page load; and with other agents editing the tree
 * concurrently, shots taken minutes apart are NOT comparable (vite serves
 * whatever is on disk at that instant). The reference variant is shot FIRST
 * and LAST so drift is detectable rather than silent.
 *
 *   node tools/capture.mjs run --script tools/scenarios/tier-ab.mjs \
 *     --out shots/tier/ab --w 390 --h 844 --dpr 3 --mobile \
 *     [--camera '{...}'] [--variants "tier=desktop,,sobel=0,prepass=1"]
 *
 * `--variants` is a comma-separated list of query strings; an empty entry
 * means "no overrides" (the tier the device actually latches).
 */
export default async function run({ page, fx, shot, opts, outDir }) {
  const base = page.url().split('?')[0];
  const camera = opts.camera ? String(opts.camera) : 'default';
  const variants = String(opts.variants ?? 'tier=desktop,,sobel=0,prepass=1').split(',');
  const settle = parseInt(opts.settle ?? '30', 10);
  const seed = parseInt(opts.seed ?? '12345', 10);
  const report = [];

  for (const q of [...variants, variants[0]]) {
    await page.goto(q ? `${base}?${q}` : base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__fx, undefined, { timeout: 20000 });
    await page.evaluate(() => window.__fx.ready());
    await fx(`fx.deterministic(${seed})`);
    if (opts.fen) await fx(`fx.setPosition(${JSON.stringify(String(opts.fen))})`);
    const camArg = camera.startsWith('{') ? camera : JSON.stringify(camera);
    await fx(`fx.setCamera(${camArg})`);
    if (!opts.hud) await fx('fx.setHudVisible(false)');
    if (opts.eval) await fx(String(opts.eval));
    await fx(`await fx.stepFrames(${settle})`);

    const stats = await fx(
      'return window.__fx.debug.render ? window.__fx.debug.render.stats() : null',
    );
    const perf = await fx('return fx.perf()');
    const name = q ? q.replace(/[^a-z0-9]+/gi, '-') : 'auto';
    await shot(name);
    const row = {
      variant: q || '(auto)',
      tier: stats?.tier,
      dpr: stats?.dpr,
      msaa: stats?.profile.msaaSamples,
      prepassScale: stats?.profile.prepassScale,
      sobel: stats?.profile.sobel,
      shadowMap: stats?.profile.shadowMapSize,
      cascades: stats?.profile.cascades,
      scenePasses: stats?.scenePasses,
      drawCalls: perf.drawCalls,
      triangles: perf.triangles,
      colorPx: stats?.pixels.color,
      colorSamples: stats?.pixels.colorSamples,
      prepassPx: stats?.pixels.prepass,
      shadowTexels: stats?.shadowTexels,
      meshes: stats?.meshes,
      camera: stats?.camera,
    };
    report.push(row);
    console.log(JSON.stringify(row));
  }
  console.log('\nOUTDIR ' + outDir);
  console.table?.(report.map(({ meshes, ...r }) => r));
}
