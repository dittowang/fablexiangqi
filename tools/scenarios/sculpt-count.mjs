// Triangle / mesh budget per unit kind — run before and after a form
// rebuild to report the geometry delta honestly.
//
// usage:
//   node tools/capture.mjs run --script tools/scenarios/sculpt-count.mjs \
//     --out shots/sculpt/count --params "gallery=1"

const COUNT = `
  const root = window.__fx.debug.chars._sceneRoot;
  let tris = 0, meshes = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { meshes, tris };
`;

export default async ({ fx }) => {
  await fx('await fx.ready()');
  const kinds = await fx('return window.__fx.debug.chars.kinds');
  const rows = [];
  let total = 0;
  for (const k of kinds) {
    await fx(`window.__fx.debug.chars.show(${JSON.stringify(k)})`);
    const r = await fx(COUNT);
    total += r.tris;
    rows.push(`${k.padEnd(14)} meshes=${String(r.meshes).padStart(3)} tris=${String(r.tris).padStart(7)}`);
  }
  console.log('--- per-unit geometry ---');
  for (const r of rows) console.log(r);
  console.log(`TOTAL(all 14) tris=${total}`);
};
