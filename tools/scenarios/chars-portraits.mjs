// Character-agent scenario: portrait captures of all 14 units in one run.
// usage: node tools/capture.mjs run --script tools/scenarios/chars-portraits.mjs \
//          --out shots/chars/portraits --params "gallery=1"
export default async ({ fx, shot }) => {
  await fx('await fx.ready()');
  const kinds = await fx('return window.__fx.debug.chars.kinds');
  await fx("fx.setCamera('portrait')");
  for (const k of kinds) {
    await fx(`window.__fx.debug.chars.show(${JSON.stringify(k)})`);
    await fx('await fx.stepFrames(3)');
    await shot(k);
  }
};
