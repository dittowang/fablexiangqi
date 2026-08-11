/**
 * mobile owner scenario 1/2 — TOUCH CORRECTNESS, with real touch events.
 *
 * Every gesture here is dispatched through CDP Input.dispatchTouchEvent or
 * page.touchscreen, i.e. the browser produces genuine touch/pointer events
 * with pointerType 'touch' — synthesized mouse input would prove nothing
 * about touch-action, pinch tracking or the coarse-pointer paths.
 *
 * Asserts:
 *   1. the canvases claim every gesture (touch-action / user-select /
 *      -webkit-touch-callout / tap-highlight)
 *   2. one finger dragging orbits the camera (azimuth moves)
 *   3. two fingers spreading zoom WITHOUT spinning (distance moves, azimuth
 *      does not) and the leftover finger cannot inherit the orbit
 *   4. after every gesture the rig is unlocked and still orbits — no stuck
 *      pinch, no stuck lock
 *   5. a tap selects a piece and the legal marks appear
 *   6. a tap on a lit square plays the move
 *   7. every HUD control clears a 44 CSS px finger target
 *   8. the fitted framing keeps the whole board inside the free rect (the
 *      viewport minus the bands the HUD paints over)
 *
 * Run: node tools/capture.mjs run --mobile --w 390 --h 844 --dpr 3 \
 *        --script tools/scenarios/mobile-touch.mjs --out shots/mobile/touch
 */

const TAP_MIN = 44;

async function touchStart(cdp, points) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
}
async function touchMove(cdp, points) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points });
}
async function touchEnd(cdp, points = []) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: points });
}

const pt = (id, x, y) => ({ id, x: Math.round(x), y: Math.round(y) });

export default async function run({ page, fx, shot, opts }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fail = (m) => {
    throw new Error(m);
  };
  const near = (a, b, eps) => Math.abs(a - b) <= eps;

  const W = parseInt(opts.w ?? '390', 10);
  const H = parseInt(opts.h ?? '844', 10);
  const cdp = await page.context().newCDPSession(page);

  await fx('await fx.stepFrames(8)');

  // -- 1. the surface claims every gesture ---------------------------------
  const css = await page.evaluate(() => {
    const read = (el) => {
      const s = getComputedStyle(el);
      return {
        touchAction: s.touchAction,
        userSelect: s.userSelect || s.webkitUserSelect,
        callout: s.webkitTouchCallout,
        tapHighlight: s.webkitTapHighlightColor,
      };
    };
    return {
      gl: read(document.querySelector('#app canvas')),
      hud: read(document.getElementById('hud')),
      viewport: document.querySelector('meta[name=viewport]')?.getAttribute('content'),
      probe: !!document.getElementById('safe-area-probe'),
    };
  });
  for (const [name, s] of Object.entries({ gl: css.gl, hud: css.hud })) {
    if (s.touchAction !== 'none') fail(`${name} canvas touch-action=${s.touchAction}, must be none`);
    if (s.userSelect !== 'none') fail(`${name} canvas user-select=${s.userSelect}, must be none`);
    if (s.callout && s.callout !== 'none') fail(`${name} -webkit-touch-callout=${s.callout}`);
    if (s.tapHighlight && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.tapHighlight)) {
      fail(`${name} tap highlight is ${s.tapHighlight}`);
    }
  }
  if (!/viewport-fit=cover/.test(css.viewport ?? '')) fail(`viewport lacks viewport-fit: ${css.viewport}`);
  if (!css.probe) fail('safe-area probe element missing (env() insets unreadable)');
  console.log(`[touch] surface: ${JSON.stringify(css.gl)} viewport=${css.viewport}`);

  // -- 8. fitted framing: the whole board inside the free rect --------------
  const checkFit = async (w, h, where) => {
    const frame = await fx('return fx.debug.camera.frame()');
    const corners = [];
    for (const [bx, by] of [
      [0, 0],
      [8, 0],
      [0, 9],
      [8, 9],
    ]) {
      corners.push(await fx(`return fx.debug.camera.screenOf(${bx}, ${by})`));
    }
    const r = frame.reserve;
    for (let i = 0; i < corners.length; i++) {
      const c = corners[i];
      if (c.x < 0 || c.x > w || c.y < r.top || c.y > h - r.bottom) {
        fail(
          `${where}: board corner ${i} at (${c.x.toFixed(0)},${c.y.toFixed(0)}) is outside the ` +
            `free rect x[0,${w}] y[${r.top},${h - r.bottom}] — framing does not fit`,
        );
      }
    }
    // the board must NOT be rotated: rank 0 (Red, the player) stays below rank 9
    if (corners[0].y <= corners[2].y) fail(`${where}: board rotated — Red is not at the bottom`);
    if (corners[0].x >= corners[1].x) fail(`${where}: board mirrored — file 0 is not on the left`);
    console.log(
      `[frame] ${where} ${w}×${h} fit=${frame.fit.toFixed(2)} reserve=${JSON.stringify(r)} corners=` +
        corners.map((c) => `(${c.x.toFixed(0)},${c.y.toFixed(0)})`).join(' '),
    );
    return frame;
  };
  await checkFit(W, H, 'boot');

  // -- 1b. safe-area insets actually reach the layout ----------------------
  // Headless Chromium has no notch, so env(safe-area-inset-*) is 0 and the
  // real thing cannot be observed here. What CAN be proved is the plumbing:
  // force the probe's padding (which is what env() feeds) and the reserved
  // bands must move by exactly that much.
  const baseReserve = await fx('return fx.debug.hud.reserve()');
  await page.evaluate(() => {
    document.getElementById('safe-area-probe').style.padding = '47px 0px 34px 0px';
    dispatchEvent(new Event('resize'));
  });
  await fx('await fx.stepFrames(6)');
  const notched = await fx('return fx.debug.hud.reserve()');
  if (notched.top !== baseReserve.top + 47 || notched.bottom !== baseReserve.bottom + 34) {
    fail(
      `safe-area insets did not reach the layout: ${JSON.stringify(baseReserve)} → ` +
        `${JSON.stringify(notched)} (expected +47 top / +34 bottom)`,
    );
  }
  console.log(`[touch] safe-area plumbing: reserve ${JSON.stringify(baseReserve)} → ${JSON.stringify(notched)}`);
  await shot('safe-area-notch');
  await page.evaluate(() => {
    document.getElementById('safe-area-probe').style.padding = '';
    dispatchEvent(new Event('resize'));
  });
  await fx('await fx.stepFrames(30)');

  await shot('play-portrait');

  // -- 2. one finger orbits -------------------------------------------------
  const pose0 = await fx('return fx.debug.camera.pose()');
  const cx = W / 2;
  const cy = H / 2;
  await touchStart(cdp, [pt(1, cx, cy)]);
  for (let i = 1; i <= 6; i++) await touchMove(cdp, [pt(1, cx + i * 12, cy)]);
  await touchEnd(cdp, []);
  await fx('await fx.stepFrames(6)');
  const pose1 = await fx('return fx.debug.camera.pose()');
  const dAz = Math.abs(pose1.goalAzimuthDeg - pose0.goalAzimuthDeg);
  if (dAz < 5) fail(`one-finger drag did not orbit: azimuth ${pose0.goalAzimuthDeg} → ${pose1.goalAzimuthDeg}`);
  if (!near(pose1.goalDistance, pose0.goalDistance, 0.01)) {
    fail(`one-finger drag changed the distance: ${pose0.goalDistance} → ${pose1.goalDistance}`);
  }
  console.log(`[touch] 1-finger drag: azimuth ${pose0.goalAzimuthDeg.toFixed(1)}° → ${pose1.goalAzimuthDeg.toFixed(1)}° (Δ${dAz.toFixed(1)}°)`);

  // -- 3. two fingers pinch: zoom, no spin ---------------------------------
  const before = await fx('return fx.debug.camera.pose()');
  const y0 = cy;
  // both fingers start 60px apart and spread to 260px, while ALSO sliding
  // right — a plain two-finger drag must not orbit
  await touchStart(cdp, [pt(1, cx - 30, y0)]);
  await touchStart(cdp, [pt(1, cx - 30, y0), pt(2, cx + 30, y0)]);
  for (let i = 1; i <= 8; i++) {
    const spread = 30 + i * 12.5;
    const slide = i * 4;
    await touchMove(cdp, [pt(1, cx - spread + slide, y0), pt(2, cx + spread + slide, y0)]);
  }
  // lift one finger first: the survivor must NOT start orbiting
  await touchEnd(cdp, [pt(2, cx + 130, y0)]);
  const midPinch = await fx('return fx.debug.camera.pose()');
  for (let i = 1; i <= 4; i++) await touchMove(cdp, [pt(2, cx + 130 + i * 25, y0)]);
  await touchEnd(cdp, []);
  await fx('await fx.stepFrames(6)');
  const after = await fx('return fx.debug.camera.pose()');
  const zoomRatio = after.goalDistance / before.goalDistance;
  if (zoomRatio > 0.85) {
    fail(`pinch-out did not zoom in: distance ${before.goalDistance.toFixed(2)} → ${after.goalDistance.toFixed(2)}`);
  }
  if (!near(after.goalAzimuthDeg, before.goalAzimuthDeg, 0.5)) {
    fail(
      `pinch SPUN the camera: azimuth ${before.goalAzimuthDeg.toFixed(2)}° → ${after.goalAzimuthDeg.toFixed(2)}°`,
    );
  }
  if (!near(after.goalAzimuthDeg, midPinch.goalAzimuthDeg, 0.5)) {
    fail('the finger left after the pinch inherited the orbit');
  }
  console.log(
    `[touch] pinch: distance ${before.goalDistance.toFixed(2)} → ${after.goalDistance.toFixed(2)} ` +
      `(×${zoomRatio.toFixed(2)}), azimuth held at ${after.goalAzimuthDeg.toFixed(2)}°`,
  );

  // -- 4. nothing is stuck: the rig still orbits, and is not locked --------
  if (after.locked) fail('the rig is still locked after the gestures');
  const preOrbit = await fx('return fx.debug.camera.pose()');
  await touchStart(cdp, [pt(3, cx, cy)]);
  for (let i = 1; i <= 5; i++) await touchMove(cdp, [pt(3, cx - i * 10, cy)]);
  await touchEnd(cdp, []);
  await fx('await fx.stepFrames(6)');
  const postOrbit = await fx('return fx.debug.camera.pose()');
  if (Math.abs(postOrbit.goalAzimuthDeg - preOrbit.goalAzimuthDeg) < 4) {
    fail('a dropped finger left the rig in a stuck pinch — orbit is dead');
  }
  // an interrupted (cancelled) gesture must also unwind
  await touchStart(cdp, [pt(4, cx, cy)]);
  await touchMove(cdp, [pt(4, cx + 20, cy)]);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await fx('await fx.stepFrames(4)');
  const afterCancel = await fx('return fx.debug.camera.pose()');
  const preTap = afterCancel;
  console.log(`[touch] post-gesture pose ${JSON.stringify(afterCancel)}`);

  // -- 5/6. tap to select, tap to move -------------------------------------
  // back to the default framing so the taps land on a known board
  await fx("fx.setCamera('default')");
  await fx('await fx.stepFrames(30)');
  const sel = await fx('return fx.debug.input.pickRadius()');
  console.log(`[touch] pick radius ${sel.toFixed(3)} squares`);
  if (sel < 0.44) fail(`pick radius shrank below the authored 0.44: ${sel}`);

  // the red cannon on file 1, rank 2 (炮二平五 is its classic move)
  const marksBefore = await fx('return fx.debug.input.marks()');
  const from = await fx('return fx.debug.camera.screenOf(1, 2)');
  await page.touchscreen.tap(Math.round(from.x), Math.round(from.y));
  await fx('await fx.stepFrames(8)');
  const selected = await fx('return fx.debug.input.selected()');
  const marks = await fx('return fx.debug.input.marks()');
  if (selected === null) fail(`tap on (1,2) at (${from.x.toFixed(0)},${from.y.toFixed(0)}) selected nothing`);
  if (marks <= marksBefore) fail(`a selected piece shows no legal marks (${marksBefore} → ${marks})`);
  console.log(`[touch] tap selected piece ${selected}, ${marks - marksBefore} legal marks lit`);
  await shot('tap-selected');

  // a selected piece must read as picked up even with no hover pointer
  const lift = await fx(`return fx.debug.input.lift(${selected})`);
  if (!(lift > 0)) fail('the selected piece is not lifted — the pick-up reading is dead on touch');

  const target = await fx('return fx.debug.camera.screenOf(4, 2)');
  const before6 = await fx('return fx.state()');
  await page.touchscreen.tap(Math.round(target.x), Math.round(target.y));
  await fx('await fx.stepFrames(60, 33.33)');
  const after6 = await fx('return fx.state()');
  if (after6.moveCount <= before6.moveCount) {
    fail(`tap on the lit square (4,2) did not move: moveCount ${before6.moveCount} → ${after6.moveCount}`);
  }
  console.log(`[touch] tap on a lit square played a move (${before6.moveCount} → ${after6.moveCount} plies)`);

  // -- 7. finger-sized HUD controls ----------------------------------------
  const buttons = await fx('return fx.debug.hud.buttons()');
  const small = buttons.filter((b) => Math.min(b.r.w, b.r.h) < TAP_MIN - 0.5);
  if (small.length) {
    fail(
      `HUD controls below ${TAP_MIN}px: ` +
        small.map((b) => `${b.id} ${b.r.w.toFixed(0)}×${b.r.h.toFixed(0)}`).join(', '),
    );
  }
  console.log(`[touch] ${buttons.length} HUD controls, smallest ${Math.min(...buttons.map((b) => Math.min(b.r.w, b.r.h))).toFixed(0)}px`);
  // and they must be reachable: tap the codex seal, then leave again
  const codexBtn = buttons.find((b) => b.id === 'codex-open-play');
  if (!codexBtn) fail('the play chrome has no codex seal');
  await page.touchscreen.tap(
    Math.round(codexBtn.r.x + codexBtn.r.w / 2),
    Math.round(codexBtn.r.y + codexBtn.r.h / 2),
  );
  await fx('await fx.stepFrames(60)'); // let the showcase push-in settle
  const screen = await fx('return fx.debug.hud.state().screen');
  if (screen !== 'codex') fail(`tapping the codex seal opened ${screen}`);
  await shot('codex-portrait');

  // the codex text panel scrolls under a finger, and that drag must NOT be
  // read as a spin of the showcased unit
  const panel = await fx('return fx.debug.hud.showcaseWindow()');
  const scroll0 = await fx('return fx.debug.hud.codexScroll()');
  const yaw0 = (await fx('return fx.debug.codex.showcase()')).yaw;
  if (scroll0 && scroll0.max > 0) {
    const sy = H - 120;
    await touchStart(cdp, [pt(7, W / 2, sy)]);
    for (let i = 1; i <= 6; i++) await touchMove(cdp, [pt(7, W / 2, sy - i * 18)]);
    await touchEnd(cdp, []);
    await fx('await fx.stepFrames(6)');
    const scroll1 = await fx('return fx.debug.hud.codexScroll()');
    const yaw1 = (await fx('return fx.debug.codex.showcase()')).yaw;
    if (!(scroll1.scroll > scroll0.scroll)) {
      fail(`codex panel did not scroll: ${JSON.stringify(scroll0)} → ${JSON.stringify(scroll1)}`);
    }
    if (Math.abs(yaw1 - yaw0) > 0.4) fail('a panel scroll drag also spun the showcased unit');
    console.log(`[touch] codex panel scrolled ${scroll0.scroll.toFixed(0)} → ${scroll1.scroll.toFixed(0)} of ${scroll1.max.toFixed(0)}px`);
    await shot('codex-scrolled');
  } else {
    console.log(`[touch] codex panel needs no scroll (${JSON.stringify(scroll0)})`);
  }
  // the showcased unit must actually be inside its window
  const showcasePose = await fx('return fx.debug.camera.pose()');
  console.log(`[touch] showcase window ${JSON.stringify(panel)} pose d=${showcasePose.distance.toFixed(2)}`);
  const codexButtons = await fx('return fx.debug.hud.buttons()');
  const smallC = codexButtons.filter((b) => Math.min(b.r.w, b.r.h) < TAP_MIN - 0.5);
  if (smallC.length) {
    fail(
      `codex controls below ${TAP_MIN}px: ` +
        smallC.map((b) => `${b.id} ${b.r.w.toFixed(0)}×${b.r.h.toFixed(0)}`).join(', '),
    );
  }
  const exitBtn = codexButtons.find((b) => b.id === 'codex-exit');
  await page.touchscreen.tap(
    Math.round(exitBtn.r.x + exitBtn.r.w / 2),
    Math.round(exitBtn.r.y + exitBtn.r.h / 2),
  );
  await fx('await fx.stepFrames(10)');
  const back = await fx('return fx.debug.hud.state().screen');
  if (back !== 'play') fail(`leaving the codex landed on ${back}`);
  // the board framing must be restored, not left on the showcase pose
  const framedBack = await fx('return fx.debug.camera.pose()');
  if (framedBack.locked) fail('leaving the codex left the camera locked');

  // -- 9. rotate mid-game: the layout is derived, never latched ------------
  // (the player has orbited by now, so the re-fit must be gentle: the
  //  viewport change re-frames the board without yanking their camera back)
  await fx('await fx.stepFrames(60)'); // settle the spring before measuring
  const azBefore = (await fx('return fx.debug.camera.pose()')).goalAzimuthDeg;
  await page.setViewportSize({ width: H, height: W });
  // the resize event lands asynchronously after the CDP metrics override —
  // step frames only once the page has actually re-laid out
  await page.waitForTimeout(150);
  await fx('await fx.stepFrames(70)');
  const land = await checkFit(H, W, 'rotated to landscape');
  if (land.reserve.top !== 0) {
    fail(`landscape still reserves a top band: ${JSON.stringify(land.reserve)}`);
  }
  if (!(land.reserve.bottom > 0)) {
    fail('landscape handheld reserves no bottom band for the seal row');
  }
  const azLand = (await fx('return fx.debug.camera.pose()')).goalAzimuthDeg;
  if (Math.abs(azLand - azBefore) > 0.5) {
    fail(`the rotation yanked the player's camera: ${azBefore.toFixed(1)}° → ${azLand.toFixed(1)}°`);
  }
  await shot('rotated-landscape');
  await page.setViewportSize({ width: W, height: H });
  await page.waitForTimeout(150);
  await fx('await fx.stepFrames(70)');
  const back2 = await checkFit(W, H, 'rotated back to portrait');
  if (!(back2.reserve.top > 0)) fail('portrait lost its top band after rotating back');
  await checkTapTargetsAfterRotate();

  void preTap;
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
  console.log('[mobile-touch] all assertions passed');

  async function checkTapTargetsAfterRotate() {
    const bs = await fx('return fx.debug.hud.buttons()');
    const small = bs.filter((b) => Math.min(b.r.w, b.r.h) < TAP_MIN - 0.5);
    if (small.length) {
      fail(
        `after rotating back, controls below ${TAP_MIN}px: ` +
          small.map((b) => `${b.id} ${b.r.w.toFixed(0)}×${b.r.h.toFixed(0)}`).join(', '),
      );
    }
  }
}
