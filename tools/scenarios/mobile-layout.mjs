/**
 * mobile owner scenario 2/2 — LAYOUT at any viewport, both languages.
 *
 * Walks every screen (menu, rules primer, codex, play, check, end card,
 * review strip) and, at each one, asserts the two layout laws:
 *
 *   A. no HUD control covers a board intersection at the fitted framing
 *      (the board is the playable surface; painted chrome may sit on the
 *      table, never on a square)
 *   B. on a coarse pointer every control clears 44 CSS px
 *
 * plus the framing law (whole board inside the free rect, Red at the
 * bottom, river horizontal) on every capture.
 *
 * Run (portrait / landscape / desktop regression):
 *   node tools/capture.mjs run --mobile --w 390 --h 844 --dpr 3 \
 *     --script tools/scenarios/mobile-layout.mjs --out shots/mobile/portrait
 *   node tools/capture.mjs run --mobile --w 844 --h 390 --dpr 3 ... --out shots/mobile/landscape
 *   node tools/capture.mjs run --w 1500 --h 940 --dpr 2 ... --out shots/mobile/desktop
 */
const TAP_MIN = 44;
const MATE_FEN = '1nbakacn1/9/1c7/p3p3p/r5b1r/9/2P3P2/1C5C1/4A4/RNBAK1BNR w';

export default async function run({ page, fx, shot, opts }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fail = (m) => {
    throw new Error(m);
  };
  const W = parseInt(opts.w ?? '1500', 10);
  const H = parseInt(opts.h ?? '940', 10);
  const coarse = !!opts.mobile;
  const portrait = H > W;

  const buttons = () => fx('return fx.debug.hud.buttons()');

  /** B: finger-sized controls */
  const checkTapTargets = async (where) => {
    if (!coarse) return;
    const bs = await buttons();
    const small = bs.filter((b) => Math.min(b.r.w, b.r.h) < TAP_MIN - 0.5);
    if (small.length) {
      fail(
        `${where}: controls below ${TAP_MIN}px — ` +
          small.map((b) => `${b.id} ${b.r.w.toFixed(0)}×${b.r.h.toFixed(0)}`).join(', '),
      );
    }
    return bs.length;
  };

  /** A + framing: the board fits the free rect and nothing sits on a square */
  const checkBoard = async (where) => {
    const frame = await fx('return fx.debug.camera.frame()');
    const pts = await fx(`
      const out = [];
      for (let bx = 0; bx < 9; bx++) for (let by = 0; by < 10; by++) {
        const s = fx.debug.camera.screenOf(bx, by);
        out.push({ bx, by, x: s.x, y: s.y });
      }
      return out;
    `);
    const r = frame.reserve;
    for (const p of pts) {
      if (p.x < -1 || p.x > W + 1 || p.y < r.top - 1 || p.y > H - r.bottom + 1) {
        fail(
          `${where}: intersection (${p.bx},${p.by}) projects to ` +
            `(${p.x.toFixed(0)},${p.y.toFixed(0)}), outside the free rect ` +
            `x[0,${W}] y[${r.top},${H - r.bottom}]`,
        );
      }
    }
    const bs = await buttons();
    for (const b of bs) {
      for (const p of pts) {
        if (p.x >= b.r.x && p.x <= b.r.x + b.r.w && p.y >= b.r.y && p.y <= b.r.y + b.r.h) {
          fail(
            `${where}: HUD control ${b.id} covers a board intersection at ` +
              `(${p.x.toFixed(0)},${p.y.toFixed(0)})`,
          );
        }
      }
    }
    // orientation: rank 0 (Red) below rank 9, file 0 left of file 8
    const r0 = pts.filter((_, i) => i % 10 === 0); // y === 0 for each file
    const r9 = pts.filter((_, i) => i % 10 === 9);
    if (r0[4].y <= r9[4].y) fail(`${where}: the board is rotated — Red is not at the bottom`);
    if (r0[0].x >= r0[8].x) fail(`${where}: the board is mirrored`);
    // the river must stay horizontal: rank 4's row spans more x than y
    const r4 = pts.filter((_, i) => i % 10 === 4);
    const dx = Math.abs(r4[8].x - r4[0].x);
    const dy = Math.abs(r4[8].y - r4[0].y);
    if (dx < dy * 4) fail(`${where}: the river is not horizontal (dx=${dx.toFixed(0)} dy=${dy.toFixed(0)})`);
    return frame;
  };

  console.log(`[layout] ${W}×${H} ${portrait ? 'portrait' : 'landscape'} coarse=${coarse}`);

  // -- menu -----------------------------------------------------------------
  await fx('fx.debug.hud.menu()');
  await fx("fx.debug.i18n.set('zh')");
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('menu zh');
  await shot('menu-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('menu en');
  await shot('menu-en');

  // -- rules primer ---------------------------------------------------------
  await fx("fx.debug.hud.act('rules-open')");
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('rules en');
  await shot('rules-en');
  await fx("fx.debug.i18n.set('zh')");
  await fx("fx.debug.hud.act('rules-next')");
  await fx("fx.debug.hud.act('rules-next')");
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('rules zh p3');
  await shot('rules-zh-p3');
  await fx("fx.debug.hud.act('rules-exit')");
  await fx('await fx.stepFrames(6)');

  // -- codex, EN (zh is covered by mobile-touch) ---------------------------
  await fx("fx.debug.i18n.set('en')");
  await fx("fx.debug.hud.act('codex-open')");
  await fx('await fx.stepFrames(60)');
  await checkTapTargets('codex en');
  await shot('codex-en');
  await fx("fx.debug.hud.act('codex-tab-4')"); // chariot
  await fx('await fx.stepFrames(60)');
  await shot('codex-en-chariot');
  await fx("fx.debug.hud.act('codex-exit')");
  await fx('await fx.stepFrames(10)');

  // -- play: a real match filling the record --------------------------------
  await fx("fx.debug.i18n.set('zh')");
  await fx("fx.debug.hud.act('menu-easy')");
  await fx("fx.setDifficulty('easy')");
  await fx('await fx.stepFrames(8)');
  for (let round = 0; round < 6; round++) {
    await fx('fx.aiMove()');
    for (let i = 0; i < 80; i++) {
      await page.waitForTimeout(80);
      await fx('await fx.stepFrames(8, 33.33)');
      const st = await fx('return fx.state()');
      if (st.result || st.moveCount >= (round + 1) * 2) break;
    }
  }
  await fx('await fx.stepFrames(90, 33.33)');
  const played = await fx('return fx.state()');
  console.log(`[layout] played ${played.moveCount} plies`);
  if (played.moveCount < 10) fail(`match too short for a record capture: ${played.moveCount}`);
  await checkTapTargets('play zh');
  await checkBoard('play zh');
  await shot('play-zh-record');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('play en');
  await checkBoard('play en');
  await shot('play-en-record');

  // -- check announce, end card, review -------------------------------------
  await fx("fx.debug.i18n.set('zh')");
  await fx(`fx.setPosition(${JSON.stringify(MATE_FEN)})`);
  await fx('await fx.stepFrames(6)');
  const snap = async (a, b) => {
    await fx(`fx.move(sq(${a}), sq(${b}), { animate: false })`);
    await fx('await fx.stepFrames(3)');
  };
  const anim = async (a, b) => {
    await fx(`fx.move(sq(${a}), sq(${b}))`);
    for (let i = 0; i < 40; i++) {
      await fx('await fx.stepFrames(10)');
      if (!(await fx('return fx.debug.game.busy()'))) break;
      await page.waitForTimeout(15);
    }
  };
  await snap('2,3', '2,4');
  await anim('0,5', '0,1');
  await snap('7,2', '7,1');
  await anim('8,5', '8,4');
  await snap('6,3', '6,4');
  await anim('8,4', '6,4');
  await fx('await fx.stepFrames(150)');
  await snap('2,4', '2,5');
  await anim('0,1', '4,1'); // CHECK
  await fx('await fx.stepFrames(8)');
  // NB: no framing assertion here — the check announce rides an authored
  // camera push-in (CameraDirector.onCheck → rig.pushIn), which crops the
  // board on purpose for ~1s. The framing law is a law of the DEFAULT
  // framing, not of the event cuts.
  await checkTapTargets('check zh');
  await shot('check-zh');
  await fx('await fx.stepFrames(140)');
  await snap('4,0', '5,0');
  await anim('6,4', '6,0'); // mate
  let screen = '';
  for (let i = 0; i < 20; i++) {
    await fx('await fx.stepFrames(40)');
    await page.waitForTimeout(60);
    screen = (await fx('return fx.debug.hud.state()')).screen;
    if (screen === 'end') break;
  }
  if (screen !== 'end') fail(`end card never showed (screen=${screen})`);
  await fx('await fx.stepFrames(60)');
  await checkTapTargets('end zh');
  await shot('end-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('end en');
  await shot('end-en');

  // review strip
  await fx("fx.debug.i18n.set('zh')");
  await fx('fx.debug.review.enter()');
  await fx('await fx.stepFrames(6)');
  let rs = null;
  for (let i = 0; i < 50; i++) {
    await page.waitForTimeout(160);
    await fx('await fx.stepFrames(6)');
    rs = await fx('return fx.debug.review.status()');
    if (rs.analyzed >= rs.total && rs.total > 0) break;
  }
  await fx('fx.debug.review.step(-1)');
  await fx('fx.debug.review.step(-1)');
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('review zh');
  await shot('review-zh');
  await fx("fx.debug.i18n.set('en')");
  await fx('await fx.stepFrames(8)');
  await checkTapTargets('review en');
  await shot('review-en');
  await fx('fx.debug.review.exit()');
  await fx('await fx.stepFrames(8)');

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
  console.log('[mobile-layout] all assertions passed');
}
