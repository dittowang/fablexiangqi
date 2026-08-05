// Character-agent scenario: programmatic contract verification.
// Checks every gallery mesh for aNormalSmooth + silhouette tags, reports
// mesh counts and renderer stats.
export default async ({ fx, shot }) => {
  await fx('await fx.ready()');
  const res = await fx(`
    window.__fx.debug.chars.gallery();
    await fx.stepFrames(3);
    const root = window.__fx.debug.chars._sceneRoot;
    const out = { missingSmooth: [], missingTag: [], meshes: 0, skinned: 0 };
    if (!root) return { error: 'no _sceneRoot hook' };
    root.traverse((o) => {
      if (!o.isMesh || !o.visible || (o.parent && o.parent.visible === false)) return;
      out.meshes++;
      if (o.isSkinnedMesh) out.skinned++;
      if (!o.geometry.getAttribute('aNormalSmooth')) out.missingSmooth.push(o.name || 'anon');
      if (!o.userData.silhouette) out.missingTag.push(o.name || 'anon');
    });
    const perf = fx.perf();
    out.missingSmooth = out.missingSmooth.slice(0, 10);
    out.missingTag = out.missingTag.slice(0, 10);
    return { ...out, drawCalls: perf.drawCalls, triangles: perf.triangles };
  `);
  console.log('VERIFY', JSON.stringify(res));
  await shot('verify-state');
};
