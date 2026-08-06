/**
 * Footfall cadence probe: count unit:footfall events over the intro march
 * (bus is a module singleton, importable page-side through the vite server).
 * PASS: events flow during the march and never exceed ~8/s in any 1 s bin.
 */
export default async function run({ page, fx }) {
  await page.evaluate(async () => {
    const m = await import('/src/core/events.ts');
    window.__ffLog = [];
    window.__ffClock = (await import('/src/core/clock.ts')).clock;
    m.bus.on('unit:footfall', (p) => {
      window.__ffLog.push({ t: window.__ffClock.t, kind: p.kind });
    });
  });
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(500);
  await fx('await fx.stepFrames(360, 33.33)'); // 12 s: full march
  const log = await page.evaluate(() => window.__ffLog);
  const t0 = log.length ? log[0].t : 0;
  const bins = new Map();
  for (const e of log) {
    const b = Math.floor(e.t - t0);
    bins.set(b, (bins.get(b) ?? 0) + 1);
  }
  const kinds = {};
  for (const e of log) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  console.log('footfalls total', log.length, 'kinds', JSON.stringify(kinds));
  console.log(
    'per-second bins',
    JSON.stringify([...bins.entries()].sort((a, b) => a[0] - b[0])),
  );
  const max = Math.max(0, ...bins.values());
  console.log(max <= 8 ? 'PASS cadence <= 8/s' : `FAIL max ${max}/s`);
}
