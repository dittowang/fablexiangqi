/**
 * i18n owner scenario 1/3 — menu + live play in BOTH languages.
 *
 * Verifies:
 *  - menu renders in zh and en (difficulty captions, resume/codex/rules
 *    stamps, corner language seal) — captured for frame reading
 *  - a real AI-vs-AI match fills the move scroll; in EN the record shows
 *    WXF labels (asserted against the lang-aware recordLabels probe AND
 *    a strict WXF regex), in zh the traditional four-character labels
 *  - mid-game toggle: moves/result/screen survive, the panel repaints in
 *    the other language, caches flush (labels actually switch)
 *
 * Run: node tools/capture.mjs run --script tools/scenarios/i18n-play.mjs --out shots/i18n/play
 */
const WXF_RE = /^[+-]?[KAEHRCP][1-9]?[+=-][1-9]$/;
// zh labels: hanzi notation (black files use arabic digits), never latin
const ZH_RE = /^[^A-Za-z]*[一-鿿][^A-Za-z]*$/;

export default async function run({ page, fx, shot }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // -- menu, both languages -------------------------------------------------
  await fx('await fx.stepFrames(10)');
  await fx('fx.debug.hud.menu()');
  await fx('await fx.stepFrames(6)');
  if ((await fx('return fx.debug.i18n.lang()')) !== 'zh') {
    await fx("fx.debug.i18n.set('zh')");
    await fx('await fx.stepFrames(4)');
  }
  await shot('menu-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(6)');
  await shot('menu-en');
  // the corner language seal must be a live button on the menu
  const menuButtons = await fx('return fx.debug.hud.buttons().map((b) => b.id)');
  if (!menuButtons.includes('lang-toggle')) {
    throw new Error(`menu misses lang-toggle button: ${JSON.stringify(menuButtons)}`);
  }

  // -- play a real match (easy AI both sides), EN active --------------------
  await fx("fx.debug.hud.act('menu-easy')");
  await fx("fx.setDifficulty('easy')");
  await fx('await fx.stepFrames(6)');
  for (let round = 0; round < 7; round++) {
    const target = (round + 1) * 2;
    await fx('fx.aiMove()'); // red ply; black auto-chains
    for (let i = 0; i < 120; i++) {
      await page.waitForTimeout(100);
      await fx('await fx.stepFrames(8, 33.33)');
      const st = await fx('return fx.state()');
      if (st.result || st.moveCount >= target) break;
    }
    const st = await fx('return fx.state()');
    if (st.result) break;
  }
  await fx('await fx.stepFrames(80, 33.33)'); // settle the last choreography
  const stEn = await fx('return fx.state()');
  if (stEn.moveCount < 12) throw new Error(`match too short: ${stEn.moveCount} plies`);

  // EN record must be WXF
  const enLabels = await fx('return fx.debug.hud.recordLabels()');
  const badEn = enLabels.filter((l) => !WXF_RE.test(l));
  if (badEn.length) throw new Error(`non-WXF labels in EN record: ${JSON.stringify(badEn)}`);
  console.log(`EN record (${enLabels.length} plies): ${enLabels.join(' ')}`);
  await shot('play-en');

  // -- mid-game toggle EN -> zh --------------------------------------------
  const hudBefore = await fx('return fx.debug.hud.state()');
  await fx("fx.debug.i18n.set('zh')");
  await fx('await fx.stepFrames(6)');
  const hudAfter = await fx('return fx.debug.hud.state()');
  if (hudAfter.screen !== hudBefore.screen || hudAfter.moves.length !== hudBefore.moves.length) {
    throw new Error(
      `toggle lost state: ${JSON.stringify({ before: hudBefore, after: hudAfter })}`,
    );
  }
  const zhLabels = await fx('return fx.debug.hud.recordLabels()');
  const badZh = zhLabels.filter((l) => !ZH_RE.test(l));
  if (badZh.length) throw new Error(`unexpected zh labels: ${JSON.stringify(badZh)}`);
  if (zhLabels.join() === enLabels.join()) {
    throw new Error('record labels did not change on toggle — caches stale?');
  }
  console.log(`zh record (${zhLabels.length} plies): ${zhLabels.join(' ')}`);
  await shot('play-zh');

  // toggle back via the actual rail BUTTON (not the probe): press EN seal
  const buttons = await fx('return fx.debug.hud.buttons()');
  const langBtn = buttons.find((b) => b.id === 'lang-toggle');
  if (!langBtn) throw new Error('play rail misses lang-toggle seal');
  await fx("fx.debug.hud.act('lang-toggle')");
  await fx('await fx.stepFrames(6)');
  const lang = await fx('return fx.debug.i18n.lang()');
  if (lang !== 'en') throw new Error(`lang-toggle action landed on ${lang}`);
  await shot('play-en-again');

  // menu over a saved match: the Resume stamp must render in EN
  await fx("fx.debug.hud.act('newgame')");
  await fx('await fx.stepFrames(6)');
  const withSave = await fx('return fx.debug.hud.buttons().map((b) => b.id)');
  if (!withSave.includes('menu-resume')) {
    throw new Error(`resume seal missing on post-match menu: ${JSON.stringify(withSave)}`);
  }
  await shot('menu-resume-en');

  if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors)}`);
}
