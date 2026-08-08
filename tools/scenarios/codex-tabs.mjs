// Codex owner scenario: every piece tab × both armies (14 showcase+panel
// captures), preceded by a hard assertion that every teaching diagram
// agrees with the real engine (zero violations from the codex probe).
// Run: node tools/capture.mjs run --script tools/scenarios/codex-tabs.mjs --out shots/codex/tabs
export default async ({ fx, shot }) => {
  const keys = await fx('return fx.debug.codex.diagramKeys()');
  const bad = [];
  for (const k of keys) {
    const d = await fx(`return fx.debug.codex.diagram(${JSON.stringify(k)})`);
    if (!d.found) bad.push([k, 'missing']);
    else if (d.violations && d.violations.length) bad.push([k, d.violations]);
  }
  if (bad.length) throw new Error(`diagram/engine contradictions: ${JSON.stringify(bad)}`);
  console.log(`diagram probe: ${keys.length} diagrams, zero violations`);

  await fx('await fx.stepFrames(16)');
  await fx("fx.debug.hud.act('codex-open-play'); await fx.stepFrames(60)");
  const armies = [
    ['han', 'codex-army-han'],
    ['chu', 'codex-army-chu'],
  ];
  const tabNames = ['general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'];
  for (let t = 0; t < 7; t++) {
    for (const [army, armyAction] of armies) {
      await fx(`fx.debug.hud.act('${armyAction}');`);
      await fx(`fx.debug.hud.act('codex-tab-${t}'); await fx.stepFrames(50)`);
      const st = await fx('return fx.debug.codex.showcase()');
      if (!st.active || st.kind !== `${army}-${tabNames[t]}`) {
        throw new Error(`showcase mismatch: wanted ${army}-${tabNames[t]}, got ${JSON.stringify(st)}`);
      }
      await shot(`${army}-${tabNames[t]}`);
    }
  }
  await fx("fx.debug.hud.act('codex-exit'); await fx.stepFrames(10)");
  const end = await fx('return fx.debug.hud.state()');
  if (end.screen !== 'play') throw new Error(`codex exit landed on ${end.screen}`);
};
