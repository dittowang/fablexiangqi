#!/usr/bin/env node
/**
 * Capture harness — headless Playwright driving the game's __fx API.
 * Every visual claim in this project is verified through frames captured
 * here, never against assumptions about what the code does.
 *
 * Modes:
 *   still  — one PNG
 *     node tools/capture.mjs still --out shots/a.png [--fen "<FEN>"]
 *        [--camera default|low|top|ots-red|ots-black|portrait|'{"azimuthDeg":30,...}']
 *        [--silhouette] [--no-hud] [--eval "await fx.move(sq(4,3), sq(4,4))"]
 *        [--settle 30] [--w 1500 --h 940 --dpr 2] [--phase endgame]
 *   seq    — PNG sequence, fixed-step deterministic frames
 *     node tools/capture.mjs seq --out shots/dir --frames 48 [--dt 33.33] [...same opts]
 *        [--each "expr"]   (evaluated before every frame, gets {fx, i})
 *   run    — full programmatic scenario
 *     node tools/capture.mjs run --script tools/scenarios/foo.mjs [--out shots/dir]
 *        script default-exports async ({ page, fx, shot, sq, opts }) => {}
 *   perf   — live (non-deterministic) frame timing report, JSON to stdout
 *     node tools/capture.mjs perf [--seconds 6] [--eval "..."] [--headed]
 *
 * `fx(expr)` inside --eval/--each/scenarios is the page-side `window.__fx`;
 * `sq(x, y)` converts file/rank to square index.
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const mode = args[0];
const opts = {};
for (let i = 1; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) {
    const key = a.slice(2);
    const next = args[i + 1];
    if (next === undefined || next.startsWith('--')) opts[key] = true;
    else {
      opts[key] = next;
      i++;
    }
  }
}

const W = parseInt(opts.w ?? '1500', 10);
const H = parseInt(opts.h ?? '940', 10);
const DPR = parseFloat(opts.dpr ?? '2');
const SEED = parseInt(opts.seed ?? '12345', 10);

async function main() {
  if (!['still', 'seq', 'run', 'perf'].includes(mode)) {
    console.error('usage: capture.mjs still|seq|run|perf [options] (see file header)');
    process.exit(2);
  }
  const server = await createServer({
    root: resolve(import.meta.dirname, '..'),
    server: { port: 0 },
    logLevel: 'silent',
  });
  await server.listen();
  const url = server.resolvedUrls.local[0];

  const browser = await chromium.launch({
    headless: !opts.headed,
    args: ['--enable-gpu', '--ignore-gpu-blocklist'],
  });
  // --mobile: real touch plumbing (isMobile + hasTouch dispatch touch
  // events, not synthesized mouse), so touch-action / gesture handling is
  // genuinely exercised. GPU cost is NOT simulated — a phone's frame time
  // must still be measured on a phone.
  const MOBILE = !!opts.mobile;
  const page = await browser.newPage({
    viewport: { width: W, height: H },
    deviceScaleFactor: DPR,
    ...(MOBILE
      ? {
          isMobile: true,
          hasTouch: true,
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ' +
            'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        }
      : {}),
  });
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error('[console]', m.text());
  });

  try {
    const fullUrl = opts.params
      ? url + (url.includes('?') ? '&' : '?') + String(opts.params)
      : url;
    await page.goto(fullUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__fx, undefined, { timeout: 20000 });
    await page.evaluate(() => window.__fx.ready());

    const fxEval = (expr, extra = {}) =>
      page.evaluate(
        async ({ expr, extra }) => {
          const fx = window.__fx;
          const sq = window.__sq;
          const i = extra.i;
          // eslint-disable-next-line no-new-func
          const fn = new Function('fx', 'sq', 'i', `return (async () => { ${expr} })()`);
          return await fn(fx, sq, i);
        },
        { expr, extra },
      );

    const applyCommonState = async () => {
      if (mode !== 'perf' && !opts.live) await fxEval(`fx.deterministic(${SEED})`);
      if (opts.fen) await fxEval(`fx.setPosition(${JSON.stringify(String(opts.fen))})`);
      if (opts.phase) await fxEval(`fx.forcePhase(${JSON.stringify(opts.phase)})`);
      if (opts.camera) {
        const cam = String(opts.camera);
        const camArg = cam.startsWith('{') ? cam : JSON.stringify(cam);
        await fxEval(`fx.setCamera(${camArg})`);
      }
      if (opts['no-hud']) await fxEval('fx.setHudVisible(false)');
      if (opts.silhouette) await fxEval('fx.setSilhouette(true)');
      if (opts.eval) await fxEval(String(opts.eval));
    };

    if (mode === 'still') {
      const out = resolve(String(opts.out ?? 'shots/still.png'));
      mkdirSync(dirname(out), { recursive: true });
      await applyCommonState();
      const settle = parseInt(opts.settle ?? '30', 10);
      if (opts.live) await page.waitForTimeout(settle * 33);
      else await fxEval(`await fx.stepFrames(${settle})`);
      await page.screenshot({ path: out });
      console.log(out);
    } else if (mode === 'seq') {
      const outDir = resolve(String(opts.out ?? 'shots/seq'));
      mkdirSync(outDir, { recursive: true });
      await applyCommonState();
      const frames = parseInt(opts.frames ?? '48', 10);
      const dt = parseFloat(opts.dt ?? String(1000 / 30));
      const settle = parseInt(opts.settle ?? '2', 10);
      await fxEval(`await fx.stepFrames(${settle})`);
      for (let i = 0; i < frames; i++) {
        if (opts.each) await fxEval(String(opts.each), { i });
        await fxEval(`await fx.stepFrames(1, ${dt})`);
        await page.screenshot({ path: resolve(outDir, `f${String(i).padStart(3, '0')}.png`) });
      }
      console.log(outDir);
    } else if (mode === 'run') {
      const scriptPath = resolve(String(opts.script));
      const outDir = resolve(String(opts.out ?? 'shots/run'));
      mkdirSync(outDir, { recursive: true });
      const m = await import(pathToFileURL(scriptPath).href);
      let shotIdx = 0;
      const shot = async (name) => {
        const p = resolve(outDir, `${String(shotIdx++).padStart(2, '0')}-${name}.png`);
        await page.screenshot({ path: p });
        console.log(p);
        return p;
      };
      const fx = (expr, extra) => fxEval(expr, extra);
      await fxEval(`fx.deterministic(${SEED})`);
      await m.default({ page, fx, shot, opts, outDir });
    } else if (mode === 'perf') {
      const seconds = parseFloat(opts.seconds ?? '6');
      if (opts.fen) await fxEval(`fx.setPosition(${JSON.stringify(String(opts.fen))})`);
      if (opts.eval) await fxEval(String(opts.eval));
      await page.waitForTimeout(2000); // warmup
      await fxEval('fx.perfBegin()');
      await page.waitForTimeout(seconds * 1000);
      const report = await fxEval('return fx.perfEnd()');
      const info = await fxEval('return fx.perf()');
      console.log(JSON.stringify({ window: report, renderer: info }, null, 2));
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
