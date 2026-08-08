/**
 * camera-freelook — free-look must be bulletproof:
 *   1. plain left-drag orbits (az ~ screen-relative 240°/width) and a >6px
 *      drag NEVER selects a piece (probed by clicking the would-be target
 *      square afterwards: moveCount must stay 0)
 *   2. dblclick on empty space springs back to the default preset;
 *      keys 1/2/3 jump default/low/top
 *   3. wheel zoom works for both mouse notches and trackpad-size deltas
 *   4. free look reaches a low 12° dramatic angle and near-top-down
 *   5. a stuck lock (cutTo lock, release never called) auto-releases via
 *      the 4s watchdog with a console.warn
 *   6. a capture firing MID-DRAG locks at beat 2 and is unlocked again
 *      within 4s guaranteed; orbit stays live during a non-capture animation
 *   7. click-select still works at all (validates the negative probe in 1)
 *
 *   node tools/capture.mjs run --script tools/scenarios/camera-freelook.mjs \
 *     --out shots/camera-freelook
 */

const CHARIOT_FEN = '3k5/9/9/4p4/9/9/9/4R4/9/5K3 w';

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

export default async function run({ page, fx, shot }) {
  // Neutralize the vite HMR client first: concurrent agents editing source
  // files trigger full-page reloads mid-run, which wipes window.__fx and
  // makes every synthetic-pointer assertion flaky. The stub keeps module
  // graphs loading (createHotContext etc.) but never reloads.
  await page.route('**/@vite/client', (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: `export function createHotContext(){return {accept(){},acceptExports(){},dispose(){},prune(){},invalidate(){},on(){},off(){},send(){}}}
export function injectQuery(u){return u}
export function updateStyle(){}
export function removeStyle(){}
export default {};`,
    }),
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__fx, undefined, { timeout: 20000 });
  await page.evaluate(() => window.__fx.ready());
  await fx('fx.deterministic(12345)');

  const warns = [];
  page.on('console', (m) => {
    if (m.type() === 'warning') warns.push(m.text());
  });

  const pose = async () => fx('return fx.debug.camera.pose()');
  const screenOf = async (x, y) => fx(`return fx.debug.camera.screenOf(${x}, ${y})`);
  const step = async (n) => fx(`await fx.stepFrames(${n})`);

  // human-ish drag: real inter-event delays so flick velocity stays sane
  const drag = async (x0, y0, x1, y1, steps = 12) => {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      await page.waitForTimeout(16);
      await step(1);
    }
    await page.mouse.up();
    await step(60);
  };

  await step(20);
  await shot('00-default');
  const p0 = await pose();
  assert(Math.abs(p0.azimuthDeg) < 1 && Math.abs(p0.pitchDeg - 50) < 1, `bad start pose ${JSON.stringify(p0)}`);

  // -- 1. left-drag orbits; >6px travel must not select --------------------
  // start the drag ON the red e-file soldier square (4,3)
  const sPawn = await screenOf(4, 3);
  await drag(sPawn.x, sPawn.y, sPawn.x - 370, sPawn.y);
  const p1 = await pose();
  console.log('after half-ish screen drag:', JSON.stringify(p1));
  assert(p1.azimuthDeg > 40 && p1.azimuthDeg < 95, `drag azimuth off: ${p1.azimuthDeg}`);
  assert(!p1.locked, 'camera locked during plain play');
  // if the drag had selected the soldier, clicking its forward square now
  // would MOVE it — moveCount must stay 0
  const sFwd = await screenOf(4, 4);
  await page.mouse.click(sFwd.x, sFwd.y);
  await step(40);
  const st1 = await fx('return fx.state()');
  assert(st1.moveCount === 0, `drag caused a selection/move (moveCount=${st1.moveCount})`);
  await shot('01-orbited-by-drag');

  // -- 2. dblclick empty space resets; keys 1/2/3 --------------------------
  await page.mouse.dblclick(60, 470); // backdrop, off-board
  await step(150);
  const p2 = await pose();
  assert(
    Math.abs(p2.azimuthDeg) < 2 && Math.abs(p2.pitchDeg - 50) < 2 && Math.abs(p2.distance - 13.2) < 0.4,
    `dblclick reset failed: ${JSON.stringify(p2)}`,
  );
  await shot('02-dblclick-reset');

  await page.keyboard.press('2');
  await step(140);
  const pLow = await pose();
  assert(Math.abs(pLow.pitchDeg - 30) < 2, `key 2 (low) pitch=${pLow.pitchDeg}`);
  await page.keyboard.press('3');
  await step(160);
  const pTop = await pose();
  assert(Math.abs(pTop.pitchDeg - 79) < 2, `key 3 (top) pitch=${pTop.pitchDeg}`);
  await page.keyboard.press('1');
  await step(160);
  const pDef = await pose();
  assert(Math.abs(pDef.pitchDeg - 50) < 2, `key 1 (default) pitch=${pDef.pitchDeg}`);

  // -- 3. wheel zoom: mouse notches + trackpad-size deltas -----------------
  await page.mouse.move(750, 470);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -100); // 4 mouse notches in
    await page.waitForTimeout(30);
    await step(6);
  }
  await step(80);
  const pz1 = await pose();
  assert(pz1.distance < 10.5, `mouse-notch zoom too weak: ${pz1.distance}`);
  for (let i = 0; i < 30; i++) {
    await page.mouse.wheel(0, -6); // trackpad drizzle
    await page.waitForTimeout(8);
  }
  await step(80);
  const pz2 = await pose();
  assert(pz2.distance < pz1.distance * 0.9, `trackpad zoom too weak: ${pz2.distance}`);
  await page.keyboard.press('1');
  await step(120);

  // -- 4. free look reaches the dramatic extremes --------------------------
  // pitch down to ~12°: drag upward (dy < 0 lowers pitch)
  await drag(750, 700, 750, 372);
  const pLow12 = await pose();
  console.log('low angle:', JSON.stringify(pLow12));
  assert(pLow12.pitchDeg < 16, `low dramatic angle not reached: ${pLow12.pitchDeg}`);
  await shot('03-low-dramatic-12deg');
  // near top-down: drag downward hard
  await drag(750, 150, 750, 850);
  await drag(750, 150, 750, 850);
  const pTop2 = await pose();
  assert(pTop2.pitchDeg > 78, `near-top-down not reached: ${pTop2.pitchDeg}`);
  await shot('04-near-topdown');
  // three-quarter orbit
  await page.keyboard.press('1');
  await step(120);
  await drag(1100, 470, 700, 470);
  const p3q = await pose();
  assert(Math.abs(p3q.azimuthDeg) > 35, `three-quarter orbit weak: ${p3q.azimuthDeg}`);
  await shot('05-orbit-three-quarter');

  // -- 5. stuck-lock watchdog ----------------------------------------------
  await fx(
    "fx.debug.camera.cutTo({ azimuthDeg: 30, pitchDeg: 24, distance: 6, target: { x: 0, y: 0.3, z: 0 } }, { lock: true })",
  );
  const pl = await pose();
  assert(pl.locked, 'cutTo lock did not lock');
  let released = false;
  for (let i = 0; i < 27; i++) {
    await step(10); // 10/60 s per chunk → 4.5 s total
    const p = await pose();
    if (!p.locked) {
      released = true;
      console.log(`watchdog released after ~${((i + 1) * 10) / 60}s`);
      break;
    }
  }
  assert(released, 'stuck lock was NOT auto-released within 4.5s');
  assert(
    warns.some((w) => w.includes('watchdog')),
    `no watchdog console.warn seen (warns: ${JSON.stringify(warns)})`,
  );
  await fx('fx.debug.camera.popPose()'); // clean the stuck cut's pose stack

  // -- 6a. capture fires mid-drag: beat-2 lock must release within 4s ------
  await fx(`fx.setPosition(${JSON.stringify(CHARIOT_FEN)})`);
  await fx("fx.setCamera({ azimuthDeg: 24, pitchDeg: 32, distance: 8.5, target: { x: 0, y: 0.3, z: 0 } })");
  await step(3);
  await page.mouse.move(750, 470);
  await page.mouse.down();
  await page.mouse.move(700, 470); // mid-drag, button stays down
  await fx('void fx.move(22, 58)'); // chariot takes soldier — no await
  let lockAtFrame = -1;
  let unlockAtFrame = -1;
  for (let f = 0; f < 480; f += 5) {
    await step(5);
    await page.mouse.move(700 + (f % 2 ? 4 : -4), 470); // keep "dragging"
    const p = await pose();
    if (p.locked && lockAtFrame < 0) lockAtFrame = f;
    if (lockAtFrame >= 0 && !p.locked) {
      unlockAtFrame = f;
      break;
    }
  }
  await page.mouse.up();
  assert(lockAtFrame >= 0, 'capture beat-2 never locked the camera');
  assert(unlockAtFrame >= 0, 'capture lock never released');
  const lockedS = (unlockAtFrame - lockAtFrame) / 60;
  console.log(`capture lock held ${lockedS.toFixed(2)}s (frames ${lockAtFrame}→${unlockAtFrame})`);
  assert(lockedS <= 4.1, `capture lock exceeded the 4s guarantee: ${lockedS}s`);
  await step(60);
  await shot('06-capture-lock-released');

  // -- 6b. orbit stays live during a non-capture animation -----------------
  await fx(`fx.setPosition(${JSON.stringify(CHARIOT_FEN)})`);
  await fx("fx.setCamera({ azimuthDeg: 0, pitchDeg: 50, distance: 13.2, target: { x: 0, y: 0, z: 0.4 } })");
  await step(3);
  await fx('void fx.move(22, 18)'); // chariot slides left, no capture
  await step(6);
  const busyMid = await fx('return fx.debug.game.busy()');
  const before = await pose();
  await drag(900, 470, 700, 470, 6);
  const after = await pose();
  assert(busyMid === true, 'expected the move animation to be in flight');
  assert(
    Math.abs(after.goalAzimuthDeg - before.goalAzimuthDeg) > 15,
    `orbit dead during animation: ${before.goalAzimuthDeg} → ${after.goalAzimuthDeg}`,
  );
  for (let i = 0; i < 30; i++) {
    await step(10);
    if (!(await fx('return fx.debug.game.busy()'))) break;
  }
  await shot('07-orbit-during-anim');

  // -- 7. click-select still works (validates the negative probe above) ----
  await fx('fx.setPosition("rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w")');
  await page.keyboard.press('1');
  await step(120);
  const cPawn = await screenOf(4, 3);
  await page.mouse.click(cPawn.x, cPawn.y);
  await step(10);
  const cFwd = await screenOf(4, 4);
  await page.mouse.click(cFwd.x, cFwd.y);
  let moved = false;
  for (let i = 0; i < 30; i++) {
    await step(10);
    const st = await fx('return fx.state()');
    if (st.moveCount >= 1) {
      moved = true;
      break;
    }
  }
  assert(moved, 'click-select regressed: pawn click+target click made no move');
  await shot('08-click-select-still-works');

  console.log('camera-freelook: ALL ASSERTS PASSED');
}
