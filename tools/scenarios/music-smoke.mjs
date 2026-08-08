/**
 * music-smoke.mjs — in-game smoke test for the authored underscore.
 * Run: node tools/capture.mjs run --script tools/scenarios/music-smoke.mjs \
 *        --out shots/audio/music-smoke
 *
 * Uses the wiring debug hooks (game mode). Asserts:
 *   - music hooks published (musicState / musicRender / audioLog)
 *   - the real game:new (fx.deterministic auto-starts a match) logs the
 *     'music:on' intent (headless, pre-unlock)
 *   - after a trusted key gesture (AudioContext unlock) + ui:sound on,
 *     the live player is running and SCHEDULES notes from the score
 *     (scheduled counter grows on the real 250ms lookahead timer)
 *   - game:phase endgame logs 'music:phase:endgame' and the player
 *     switches to the 羽 endgame set (mode flips at the next bar line)
 *     and keeps scheduling
 *   - game:end logs 'music:off' and stops the player
 * Exits nonzero on any failure.
 */

export default async function run({ page, fx, shot }) {
  // Concurrent agents edit this tree; a vite full-reload mid-run destroys
  // the page context. Retry the whole scenario on that specific failure
  // (each attempt re-arms deterministic mode from scratch).
  for (let attempt = 1; ; attempt++) {
    try {
      return await runOnce({ page, fx, shot });
    } catch (e) {
      const msg = String(e && e.message);
      const reloaded =
        msg.includes('Execution context was destroyed') || msg.includes('page reloaded');
      if (!reloaded || attempt >= 3) throw e;
      console.log(`[music-smoke] page reloaded under us (attempt ${attempt}) — retrying`);
      await page.waitForTimeout(1500);
      await page.waitForFunction(() => !!window.__fx, undefined, { timeout: 20000 });
      await fx('await fx.ready()');
    }
  }
}

async function runOnce({ page, fx, shot }) {
  const fails = [];
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
    if (!ok) fails.push(msg);
  };
  const marks = async () => (await fx('return fx.debug.audioLog')).map((e) => e.cue);
  // a silent vite reload mid-wait leaves a fresh page with zeroed music
  // state — detect it via a page token and throw the retryable marker
  const alive = async () => {
    if (!(await fx('return window.__musicSmoke === 1'))) throw new Error('page reloaded');
  };

  await fx('window.__musicSmoke = 1; fx.deterministic(12345)');
  await fx('await fx.stepFrames(5)');

  const hooks = await fx(`return {
    state: typeof fx.debug.musicState,
    render: typeof fx.debug.musicRender,
    log: Array.isArray(fx.debug.audioLog),
  }`);
  check(hooks.state === 'function' && hooks.render === 'function' && hooks.log, 'music debug hooks published');

  // --- intent path works headless: the real game:new emitted by
  // fx.deterministic()'s auto-started match marks music:on pre-unlock
  let m = await marks();
  check(m.includes('music:on'), `game:new logs music:on intent (log head: ${m.slice(0, 6).join(',')})`);

  // --- unlock the AudioContext with a trusted gesture, then start music
  await page.keyboard.press('Shift');
  await page.waitForTimeout(250);
  await alive();
  await fx(`fx.debug.audioEmit('ui:sound', { on: true }); await fx.stepFrames(2)`);
  await page.waitForTimeout(1500); // real time: the 250ms lookahead timer runs on the wall clock
  await alive();
  const s1 = await fx('return fx.debug.musicState()');
  console.log('musicState after start:', JSON.stringify(s1));
  check(s1.running === true, 'underscore running after unlock + ui:sound on');
  check(s1.ctxState === 'running', `AudioContext running (${s1.ctxState})`);
  check(s1.mode === 'main', `main score cycle active (${s1.mode})`);
  check(s1.scheduled > 0, `score events scheduled (${s1.scheduled} > 0)`);
  await shot('music-running');

  // --- phase switch: endgame → 羽 set at the next bar line
  await fx(`fx.debug.audioEmit('game:phase', { phase: 'endgame' }); await fx.stepFrames(2)`);
  m = await marks();
  check(m.includes('music:phase:endgame'), 'game:phase logs music:phase:endgame');
  await page.waitForTimeout(1200);
  await alive();
  const s2 = await fx('return fx.debug.musicState()');
  console.log('musicState after endgame switch:', JSON.stringify(s2));
  check(s2.mode === 'endgame', `player switched to endgame set (${s2.mode})`);
  await page.waitForTimeout(3200); // YU set is sparse — give it a phrase start
  await alive();
  const s3 = await fx('return fx.debug.musicState()');
  check(
    s3.scheduled > s2.scheduled,
    `endgame set keeps scheduling (${s3.scheduled} > ${s2.scheduled})`,
  );

  // --- game:end stops the music
  await fx(
    `fx.debug.audioEmit('game:end', { result: { winner: 0, reason: 'checkmate' } }); await fx.stepFrames(2)`,
  );
  m = await marks();
  const s4 = await fx('return fx.debug.musicState()');
  check(m.includes('music:off'), 'game:end logs music:off');
  check(s4.running === false, 'underscore stopped at game:end');
  await shot('music-stopped');

  if (fails.length) throw new Error(`music-smoke failures:\n${fails.join('\n')}`);
  console.log('ALL MUSIC SMOKE CHECKS PASS');
}
