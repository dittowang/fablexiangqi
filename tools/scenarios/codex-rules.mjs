// Rules primer scenario: capture all six pages, then verify exit returns
// to the opening screen.
// Run: node tools/capture.mjs run --script tools/scenarios/codex-rules.mjs --out shots/codex/rules
export default async ({ fx, shot }) => {
  await fx('await fx.stepFrames(12)');
  await fx("fx.debug.hud.act('rules-open'); await fx.stepFrames(8)");
  for (let p = 0; p < 6; p++) {
    const st = await fx('return fx.debug.hud.state()');
    if (st.screen !== 'rules' || st.rulesPage !== p) {
      throw new Error(`expected rules page ${p}, got ${JSON.stringify(st)}`);
    }
    await shot(`page-${p + 1}`);
    if (p < 5) await fx("fx.debug.hud.act('rules-next'); await fx.stepFrames(6)");
  }
  // next on the last page must clamp
  await fx("fx.debug.hud.act('rules-next'); await fx.stepFrames(2)");
  const clamped = await fx('return fx.debug.hud.state()');
  if (clamped.rulesPage !== 5) throw new Error(`page over-ran to ${clamped.rulesPage}`);
  await fx("fx.debug.hud.act('rules-exit'); await fx.stepFrames(6)");
  const end = await fx('return fx.debug.hud.state()');
  if (end.screen !== 'play') throw new Error(`rules exit landed on ${end.screen}`);
};
