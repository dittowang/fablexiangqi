/** Probe: why does window.__fx vanish mid-run? Log all console + navigations. */
export default async function run({ page, fx }) {
  page.on('console', (m) => console.log('[pc]', m.type(), m.text().slice(0, 160)));
  page.on('framenavigated', (f) => console.log('[nav]', f.url()));
  await fx('fx.newGame("medium", { intro: true })');
  await page.waitForTimeout(500);
  for (let i = 0; i < 34; i++) {
    const alive = await page.evaluate(() => !!window.__fx);
    if (!alive) {
      console.log('__fx GONE at iter', i);
      break;
    }
    await fx('await fx.stepFrames(10, 33.33)');
  }
  console.log('probe done');
}
