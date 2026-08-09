// Triangle / mesh budget per unit kind — run before and after a form
// rebuild to report the geometry delta honestly.
//
// usage:
//   node tools/capture.mjs run --script tools/scenarios/sculpt-count.mjs \
//     --out shots/sculpt/count --params "gallery=1"

const COUNT = `
  const root = window.__fx.debug.chars._sceneRoot;
  let tris = 0, meshes = 0;
  const byFamily = {};
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    const t = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += t;
    byFamily[o.name] = (byFamily[o.name] || 0) + t;
  });
  return { meshes, tris, byFamily };
`;

export default async ({ fx, opts }) => {
  await fx('await fx.ready()');
  const kinds = await fx('return window.__fx.debug.chars.kinds');
  // --params "detail=han-soldier,chu-soldier" → also break those down by
  // material family, which is how you find the mesh that is eating the budget
  const detail = String(opts?.detail ?? '').split(',').filter(Boolean);
  const rows = [];
  const details = [];
  let total = 0;
  for (const k of kinds) {
    await fx(`window.__fx.debug.chars.show(${JSON.stringify(k)})`);
    const r = await fx(COUNT);
    total += r.tris;
    rows.push(`${k.padEnd(14)} meshes=${String(r.meshes).padStart(3)} tris=${String(r.tris).padStart(7)}`);
    if (detail.includes(k)) {
      details.push(`  ${k}:`);
      for (const [name, t] of Object.entries(r.byFamily).sort((a, b) => b[1] - a[1])) {
        details.push(`    ${name.padEnd(22)} ${String(t).padStart(6)}`);
      }
    }
  }
  console.log('--- per-unit geometry ---');
  for (const r of rows) console.log(r);
  console.log(`TOTAL(all 14) tris=${total}`);
  if (details.length) {
    console.log('--- per-family breakdown ---');
    for (const d of details) console.log(d);
  }
};
