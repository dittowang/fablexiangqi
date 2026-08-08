/**
 * Pace probe — long-arc (7-file) trebuchet capture wall-time breakdown.
 * Logs, per frame: raw choreography clock, machine root x, animEnds count,
 * HUD move count — so travel start / arrival / resolution / HUD timing can
 * be read numerically. Shots at the interesting moments for the camera read.
 *
 *   node tools/capture.mjs run --script tools/scenarios/pace-treb.mjs --out shots/pace-treb
 */

// rank-4 row: C at x0, screen P at x3, victim p at x7 → 7-file arc
const FEN = '3k5/9/9/9/9/C2P3p1/9/9/9/5K3 w';

export default async function run({ fx, shot }) {
  await fx(`fx.setPosition(${JSON.stringify(FEN)})`);
  await fx(
    'fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 9.5, target: { x: 0, y: 0.3, z: 0 } })',
  );
  await fx('await fx.stepFrames(3)');
  await fx('fx.move(sq(0,4), sq(7,4))');

  const dt = 33.33;
  const rows = [];
  let resolvedAt = -1;
  for (let i = 0; i < 220; i++) {
    await fx(`await fx.stepFrames(1, ${dt})`);
    const r = await fx(`
      const c = window.__fx.debug.choreo;
      const st = c.state();
      const dump = c.dump();
      const mach = dump.find((d) => d.kind && d.kind.includes('cannon'));
      const vic = dump.find((d) => d.kind && d.kind.includes('soldier') && !d.alive);
      const hud = window.__fx.debug.hud.state();
      return {
        raw: st.rawElapsed, beat1: st.beat1RawS, holding: st.holding, active: st.active,
        mx: mach ? mach.root[0] : null, my: mach ? mach.root[2] : null,
        vicDown: !!vic,
        animEnds: c.animEnds(), hudMoves: hud ? hud.moves.length : -1,
      };`);
    rows.push({ f: i, t: +((i + 1) * dt / 1000).toFixed(3), ...r });
    if (resolvedAt < 0 && r.animEnds > 0) resolvedAt = (i + 1) * dt / 1000;
    if (i === 44 || i === 56 || i === 68 || i === 80 || i === 92 || i === 104 || i === 116 || i === 128 || i === 140) {
      await shot(`treb-f${String(i).padStart(3, '0')}`);
    }
    if (r.animEnds > 0 && !r.active) {
      await shot(`treb-final-f${String(i).padStart(3, '0')}`);
      break;
    }
  }

  // condensed table
  let prevX = null;
  for (const r of rows) {
    const moved = prevX !== null && r.mx !== null && Math.abs(r.mx - prevX) > 1e-4;
    prevX = r.mx;
    if (r.f % 3 === 0 || moved !== (rows[r.f - 1] && Math.abs((rows[r.f - 1].mx ?? 0) - (rows[r.f - 2]?.mx ?? 0)) > 1e-4))
      console.log(
        `t=${r.t.toFixed(2)} raw=${(r.raw ?? -1).toFixed?.(2) ?? r.raw} mx=${r.mx?.toFixed?.(2)} ` +
          `hold=${r.holding ? 1 : 0} act=${r.active ? 1 : 0} ends=${r.animEnds} hud=${r.hudMoves}`,
      );
  }
  console.log('RESOLVED_AT_S', resolvedAt);
}
