// Kaiti migration verification — codex horse tab (the owner-flagged 傌/馬
// headline), general tab, rules primer pages, EN spot check. Every hanzi on
// these screens must read correctly under the system Kaiti path.
// Run: node tools/capture.mjs run --script tools/scenarios/kai-verify.mjs --out shots/kai/codex
export default async ({ fx, shot }) => {
  await fx('await fx.stepFrames(16)');
  if ((await fx('return fx.debug.i18n.lang()')) !== 'zh') {
    await fx("fx.debug.i18n.set('zh')");
    await fx('await fx.stepFrames(4)');
  }
  await fx("fx.debug.hud.act('codex-open-play'); await fx.stepFrames(50)");
  await fx("fx.debug.hud.act('codex-army-han'); await fx.stepFrames(10)");
  await fx("fx.debug.hud.act('codex-tab-3'); await fx.stepFrames(50)");
  await shot('codex-horse-han-zh');
  await fx("fx.debug.hud.act('codex-army-chu'); await fx.stepFrames(40)");
  await shot('codex-horse-chu-zh');
  await fx("fx.debug.hud.act('codex-tab-0'); await fx.stepFrames(40)");
  await shot('codex-general-chu-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(10)');
  await shot('codex-general-en');
  await fx("fx.debug.i18n.set('zh')");
  await fx('await fx.stepFrames(6)');
  await fx("fx.debug.hud.act('codex-exit'); await fx.stepFrames(8)");
  await fx("fx.debug.hud.act('rules-open'); await fx.stepFrames(24)");
  await shot('rules-p1-zh');
  await fx("fx.debug.hud.act('rules-next'); await fx.stepFrames(16)");
  await shot('rules-p2-zh');
  await fx("fx.debug.hud.act('rules-exit'); await fx.stepFrames(6)");
  const end = await fx('return fx.debug.hud.state()');
  if (end.screen !== 'play') throw new Error(`rules exit landed on ${end.screen}`);
};
