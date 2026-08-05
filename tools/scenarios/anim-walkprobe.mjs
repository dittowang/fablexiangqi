/**
 * anim-walkprobe — numeric foot-slide verification for the walking rig.
 * Steps the deterministic clock through ~2 gait cycles while the debug rig
 * travels across the grid, sampling the FootPlantController's own pin
 * state each frame. While a foot's pin weight is ≥0.99 the world error
 * between the foot and its captured plant point must stay ~0 (zero slide).
 * Usage: --params "anim=1&clip=walk[&kind=horse]"; pass --frames via env.
 */
export default async ({ fx, shot, opts }) => {
  const kind = String(opts.kind ?? 'humanoid');
  const clip = String(opts.clip ?? 'walk');
  await fx(`window.__fx.debug.anim.set('${kind}', '${clip}')`);
  await fx('await fx.stepFrames(2, 33.33)');
  const frames = parseInt(opts.frames ?? '80', 10);
  const stats = new Map(); // foot -> {n, maxErr, sumErr, pinnedFrames}
  for (let i = 0; i < frames; i++) {
    await fx('await fx.stepFrames(1, 33.33)');
    const pins = await fx('return window.__fx.debug.anim.probePin()');
    for (const p of pins) {
      let s = stats.get(p.foot);
      if (!s) stats.set(p.foot, (s = { pinned: 0, hard: 0, maxErr: 0, sumErr: 0 }));
      if (p.planted) {
        s.pinned++;
        if (p.weight >= 0.99) {
          s.hard++;
          s.maxErr = Math.max(s.maxErr, p.errMm);
          s.sumErr += p.errMm;
        }
      }
    }
  }
  const report = {};
  for (const [foot, s] of stats)
    report[foot] = {
      pinnedFrames: s.pinned,
      hardFrames: s.hard,
      maxErrMm: Math.round(s.maxErr * 10) / 10,
      avgErrMm: s.hard ? Math.round((s.sumErr / s.hard) * 10) / 10 : 0,
    };
  console.log('PINPROBE ' + JSON.stringify(report));
  await shot('probe-final');
};
