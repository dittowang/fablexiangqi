/**
 * i18n owner scenario 3/3 — codex + rules primer in English, plus a
 * mid-overlay language toggle (the overlay repaints in place, showcase
 * and tab state survive) and a zh regression frame.
 *
 * Run: node tools/capture.mjs run --script tools/scenarios/i18n-codex.mjs --out shots/i18n/codex
 */
export default async function run({ page, fx, shot }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // diagrams stay engine-clean regardless of language
  const keys = await fx('return fx.debug.codex.diagramKeys()');
  for (const k of keys) {
    const d = await fx(`return fx.debug.codex.diagram(${JSON.stringify(k)})`);
    if (!d.found || (d.violations && d.violations.length)) {
      throw new Error(`diagram ${k}: ${JSON.stringify(d)}`);
    }
  }

  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(10)');
  await fx("fx.debug.hud.act('codex-open-play')");
  await fx('await fx.stepFrames(60)');
  await shot('codex-general-en');

  // tabs with blocked-rule diagrams — the captions must read in English
  await fx("fx.debug.hud.act('codex-tab-3'); await fx.stepFrames(50)"); // horse
  await shot('codex-horse-en');
  await fx("fx.debug.hud.act('codex-tab-5'); await fx.stepFrames(50)"); // cannon
  await shot('codex-cannon-en');
  await fx("fx.debug.hud.act('codex-tab-6'); await fx.stepFrames(50)"); // soldier
  await shot('codex-soldier-en');
  await fx("fx.debug.hud.act('codex-army-chu'); await fx.stepFrames(50)");
  await shot('codex-soldier-chu-en');

  // language toggle while the overlay is open: state survives, repaint lands
  const before = await fx('return fx.debug.hud.state()');
  await fx("fx.debug.i18n.set('zh')");
  await fx('await fx.stepFrames(8)');
  const after = await fx('return fx.debug.hud.state()');
  if (
    after.screen !== 'codex' ||
    after.codexTab !== before.codexTab ||
    after.codexArmy !== before.codexArmy
  ) {
    throw new Error(`overlay toggle lost state: ${JSON.stringify({ before, after })}`);
  }
  const sc = await fx('return fx.debug.codex.showcase()');
  if (!sc.active) throw new Error('showcase died across toggle');
  await shot('codex-soldier-chu-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(8)');

  await fx("fx.debug.hud.act('codex-exit'); await fx.stepFrames(10)");

  // rules primer — all six pages in EN, then a zh regression of page 1
  await fx("fx.debug.hud.act('rules-open')");
  await fx('await fx.stepFrames(20)');
  for (let p = 0; p < 6; p++) {
    if (p > 0) {
      await fx("fx.debug.hud.act('rules-next')");
      await fx('await fx.stepFrames(10)');
    }
    const st = await fx('return fx.debug.hud.state()');
    if (st.rulesPage !== p) throw new Error(`rules page cursor ${st.rulesPage} != ${p}`);
    await shot(`rules-p${p + 1}-en`);
  }
  await fx("fx.debug.i18n.set('zh')");
  await fx('await fx.stepFrames(8)');
  await shot('rules-p6-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx("fx.debug.hud.act('rules-exit'); await fx.stepFrames(10)");
  const end = await fx('return fx.debug.hud.state()');
  if (end.screen !== 'play') throw new Error(`rules exit landed on ${end.screen}`);

  if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors)}`);
}
