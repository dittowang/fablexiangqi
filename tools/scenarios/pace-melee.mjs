/**
 * Pace probe — melee (soldier takes soldier) timing: contact flash frame,
 * victim reaction continuity at the OTS cut, animEnd ordering vs HUD, and
 * corpse release → captured-row pickup.
 *
 *   node tools/capture.mjs run --script tools/scenarios/pace-melee.mjs --out shots/pace-melee
 *   [--victim advisor] stages a soldier-takes-advisor capture instead.
 */

const CASES = {
  soldier: ['4k4/9/9/4p4/4P4/9/9/9/9/4K4 w', 'sq(4,5)', 'sq(4,6)'],
  advisor: ['3k5/4a4/4P4/9/9/9/9/9/9/5K3 w', 'sq(4,7)', 'sq(4,8)'],
};

export default async function run({ fx, shot, opts }) {
  const which = opts.victim ? String(opts.victim) : 'soldier';
  const [fen, from, to] = CASES[which];
  await fx(`fx.setPosition(${JSON.stringify(fen)})`);
  await fx(
    'fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })',
  );
  await fx('await fx.stepFrames(3)');
  await fx(`fx.move(${from}, ${to})`);

  const dt = 33.33;
  let contactF = -1;
  const rows = [];
  for (let i = 0; i < 150; i++) {
    await fx(`await fx.stepFrames(1, ${dt})`);
    const r = await fx(`
      const c = window.__fx.debug.choreo;
      const st = c.state();
      const dump = c.dump();
      const vic = dump.find((d) => !d.alive);
      const hud = window.__fx.debug.hud.state();
      return { raw: st.rawElapsed, holding: st.holding, active: st.active,
        vicVisible: !!vic, vicPos: vic ? vic.root : null,
        animEnds: c.animEnds(), hudMoves: hud ? hud.moves.length : -1 };`);
    rows.push({ f: i, ...r });
    if (contactF < 0 && r.holding) contactF = i;
    // dense shots through the reaction window once contact fires
    if (contactF >= 0 && i - contactF <= 40 && (i - contactF) % 2 === 0) {
      await shot(`${which}-c${String(i - contactF).padStart(2, '0')}`);
    }
    if (r.animEnds > 0 && !r.active && i > contactF + 45) break;
  }
  for (const r of rows) {
    if (r.f % 2 === 0 || r.holding)
      console.log(
        `f=${r.f} raw=${(r.raw ?? -1).toFixed?.(2)} hold=${r.holding ? 1 : 0} act=${r.active ? 1 : 0} ` +
          `vic=${r.vicVisible ? 1 : 0} ends=${r.animEnds} hud=${r.hudMoves}`,
      );
  }
  console.log('CONTACT_FRAME', contactF);
}
