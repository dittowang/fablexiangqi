// 12-unit sculpt rollout review — codex-zoom rotation series for every unit
// kind, plus per-unit detail shots (crew/rider/mahout faces, machine joints).
//
// usage:
//   node tools/capture.mjs run --script tools/scenarios/sculpt-rollout.mjs \
//     --out shots/rollout/<before|after> --params "gallery=1" [--only advisor,general]
//
// Framing is PER UNIT because the value ladder spans 0.66 (soldier crown) to
// ~1.45 (elephant standard tip): one distance either crops the elephant or
// leaves the soldier as a speck.

const pose = (az, dist, y, pitch = 10) =>
  `fx.setCamera({azimuthDeg:${az}, pitchDeg:${pitch}, distance:${dist}, target:{x:0,y:${y},z:0}})`;

// dist / y = full-figure framing; d* = detail shot (az, dist, y, pitch)
const FRAME = {
  soldier: { dist: 1.5, y: 0.36, d: [8, 0.62, 0.565, 4] },
  advisor: { dist: 1.7, y: 0.42, d: [14, 0.70, 0.66, 4] },
  general: { dist: 2.3, y: 0.58, d: [12, 0.85, 0.86, 4] },
  horse: { dist: 2.6, y: 0.68, d: [30, 1.15, 1.05, 6] },
  elephant: { dist: 3.0, y: 0.72, d: [26, 1.30, 1.05, 8] },
  chariot: { dist: 3.1, y: 0.62, d: [34, 1.35, 0.70, 8] },
  cannon: { dist: 2.6, y: 0.52, d: [150, 1.25, 0.62, 8] },
};

export default async ({ fx, shot, opts }) => {
  await fx('await fx.ready()');
  await fx('fx.setHudVisible(false)');

  const only = String(opts?.only ?? '').split(',').filter(Boolean);
  const types = only.length ? only : Object.keys(FRAME);
  const armies = String(opts?.armies ?? 'han,chu').split(',').filter(Boolean);

  for (const t of types) {
    const f = FRAME[t];
    if (!f) throw new Error(`no framing for ${t}`);
    for (const a of armies) {
      const kind = `${a}-${t}`;
      await fx(`window.__fx.debug.chars.show(${JSON.stringify(kind)})`);
      for (const az of [0, 45, 90, 180]) {
        await fx(pose(az, f.dist, f.y));
        await fx('await fx.stepFrames(24)');
        await shot(`${kind}-rot${String(az).padStart(3, '0')}`);
      }
      await fx(pose(f.d[0], f.d[1], f.d[2], f.d[3]));
      await fx('await fx.stepFrames(24)');
      await shot(`${kind}-detail`);
    }
  }

  if (!only.length) {
    // silhouette sheets — the whole army lineup, materials stripped: piece
    // type must stay nameable and the value ladder must hold left→right
    await fx('fx.setSilhouette(true)');
    for (const army of ['han', 'chu']) {
      await fx(`window.__fx.debug.chars.row(${JSON.stringify(army)})`);
      await fx(pose(0, 9.6, 0.55, 8));
      await fx('await fx.stepFrames(20)');
      await shot(`sil-row-${army}`);
      await fx(pose(38, 9.6, 0.55, 10));
      await fx('await fx.stepFrames(20)');
      await shot(`sil-row-${army}-3q`);
    }
    await fx('fx.setSilhouette(false)');
    for (const army of ['han', 'chu']) {
      await fx(`window.__fx.debug.chars.row(${JSON.stringify(army)})`);
      await fx(pose(0, 9.6, 0.55, 8));
      await fx('await fx.stepFrames(20)');
      await shot(`row-${army}`);
    }
  }
};
