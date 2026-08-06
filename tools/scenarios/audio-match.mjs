/**
 * audio-match.mjs — event-level verification of the wave-2 audio wiring
 * against a REAL match segment plus bus-driven choreography events.
 * Run: node tools/capture.mjs run --script tools/scenarios/audio-match.mjs \
 *        --out shots/audio/match
 *
 * Uses the wiring's debug hooks (game mode, no ?audio param):
 *   __fx.debug.audioLog  — 200-entry ring buffer of {t, cue} intents
 *                          (logged even pre-unlock, so it works headless)
 *   __fx.debug.audioEmit — re-emits a typed bus event, standing in for the
 *                          choreography/set-piece owners' emissions
 * Asserts:
 *   - real moves (human + AI) log piece-land knocks
 *   - footfall flood (120 events/s for 1s of stepped frames) is throttled
 *     to <= 11 'footstep' cues (max ~10/s per kind)
 *   - each footfall kind maps to its cue (footstep/hoof-tick/
 *     elephant-step/wheel-click) and other kinds are NOT starved by the
 *     foot throttle (per-kind buckets)
 *   - unit:moveLoop on/off logs loop start/stop keyed by pieceId
 *   - cannon:fire then cannon:impact log trebuchet-fire before stone-impact
 *   - intro:start/end toggles the march cadence bed
 *   - game:phase endgame starts the heartbeat bed; game:end stops it
 *   - game:end winner=RED logs 'victory'; winner=BLACK logs 'defeat'
 * Exits nonzero on any failure.
 */

export default async function run({ page, fx, shot }) {
  // Five agents edit this tree concurrently; a vite full-reload mid-run
  // destroys the page context. Retry the whole scenario a couple of times
  // on that specific failure (each attempt re-arms deterministic mode).
  for (let attempt = 1; ; attempt++) {
    try {
      return await runOnce({ page, fx, shot });
    } catch (e) {
      const msg = String(e && e.message);
      const reloaded =
        msg.includes('Execution context was destroyed') || msg.includes('match segment stalled');
      if (!reloaded || attempt >= 3) throw e;
      console.log(`[audio-match] page reloaded under us (attempt ${attempt}) — retrying`);
      await page.waitForTimeout(1500);
      await page.waitForFunction(() => !!window.__fx, undefined, { timeout: 20000 });
      await fx('await fx.ready()');
      await fx('fx.deterministic(12345)');
    }
  }
}

async function runOnce({ page, fx, shot }) {
  const fails = [];
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
    if (!ok) fails.push(msg);
  };
  const log = () => fx('return fx.debug.audioLog');
  const count = (entries, cue) => entries.filter((e) => e.cue === cue).length;

  // idempotent re-arm: a silent vite reload before this point would leave a
  // fresh page with no deterministic mode and no auto-started match
  await fx('fx.deterministic(12345)');
  await fx('await fx.stepFrames(5)');
  const hooks = await fx(
    'return { log: !!fx.debug.audioLog, emit: typeof fx.debug.audioEmit === "function" }',
  );
  check(hooks.log && hooks.emit, 'debug hooks published (audioLog + audioEmit)');

  // --- real match segment: human move, then AI reply ---
  await fx('fx.move(sq(1, 2), sq(4, 2))'); // 炮二平五 — fire, don't await
  await fx('await fx.stepFrames(80)');
  await fx('fx.aiMove()');
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    await fx('await fx.stepFrames(10)');
    const state = await fx('return fx.state()');
    if (state.moveCount >= 2) break;
  }
  // step until the AI reply's landing knock logs (walk anims run ~2.8s)
  let l = await log();
  for (let i = 0; i < 12 && count(l, 'piece-land') < 2; i++) {
    await fx('await fx.stepFrames(30)');
    l = await log();
  }
  const segState = await fx('return fx.state()');
  console.log('state after segment:', JSON.stringify(segState));
  console.log('log after segment:', JSON.stringify(l));
  if (segState.moveCount < 2) throw new Error('match segment stalled (likely mid-run reload)');
  await shot('after-two-moves');
  check(count(l, 'piece-land') >= 2, `real moves: ${count(l, 'piece-land')} piece-land >= 2`);
  check(
    count(l, 'check-clear') === 0,
    `no spurious relief bell on non-check moves (${count(l, 'check-clear')} check-clear)`,
  );

  // --- footfall throttle: 2 foot events EVERY frame for 60 frames (1s of
  // clock time) = 120 events; per-kind gap 0.1s → <= 11 cues logged ---
  const before = (await log()).length;
  const t0 = await fx('return fx.debug.audioLog.length'); // marker
  await fx(`
    const emit = fx.debug.audioEmit;
    for (let i = 0; i < 60; i++) {
      emit('unit:footfall', { pieceId: i % 8, kind: 'foot' });
      emit('unit:footfall', { pieceId: (i % 8) + 8, kind: 'foot' });
      await fx.stepFrames(1);
    }
  `);
  l = await log();
  const footN = count(l.slice(before), 'footstep');
  check(footN <= 11, `footfall flood: ${footN} footstep cues from 120 events/s <= 11`);
  check(footN >= 8, `footfall flood: throttle still passes a march (${footN} >= 8)`);
  void t0;

  // --- per-kind mapping + independent throttle buckets ---
  await fx('await fx.stepFrames(10)'); // clear the flood's 0.1s throttle window
  const beforeKinds = (await log()).length;
  await fx(`
    const emit = fx.debug.audioEmit;
    emit('unit:footfall', { pieceId: 3, kind: 'foot' });
    emit('unit:footfall', { pieceId: 20, kind: 'hoof' });
    emit('unit:footfall', { pieceId: 21, kind: 'heavy' });
    emit('unit:footfall', { pieceId: 22, kind: 'wheel' });
    await fx.stepFrames(2);
  `);
  l = (await log()).slice(beforeKinds);
  for (const cue of ['footstep', 'hoof-tick', 'elephant-step', 'wheel-click'])
    check(count(l, cue) === 1, `kind mapping: exactly one '${cue}' logged`);

  // --- movement loops keyed by pieceId ---
  const beforeLoop = (await log()).length;
  await fx(`
    const emit = fx.debug.audioEmit;
    emit('unit:moveLoop', { pieceId: 7, kind: 'hoof', on: true });
    emit('unit:moveLoop', { pieceId: 12, kind: 'rumble', on: true });
    await fx.stepFrames(30);
    emit('unit:moveLoop', { pieceId: 7, kind: 'hoof', on: false });
    emit('unit:moveLoop', { pieceId: 12, kind: 'rumble', on: false });
    await fx.stepFrames(5);
  `);
  l = (await log()).slice(beforeLoop);
  for (const mark of ['loop:hoof:7:on', 'loop:hoof:7:off', 'loop:rumble:12:on', 'loop:rumble:12:off'])
    check(count(l, mark) === 1, `moveLoop: '${mark}' logged once`);

  // --- cannon set piece: cue ON each event, fire strictly before impact ---
  const beforeCannon = (await log()).length;
  await fx(`
    const emit = fx.debug.audioEmit;
    emit('cannon:fire', { from: 40, to: 58 });
    await fx.stepFrames(50);
    emit('cannon:impact', { square: 58 });
    await fx.stepFrames(5);
  `);
  l = (await log()).slice(beforeCannon);
  const fireIdx = l.findIndex((e) => e.cue === 'trebuchet-fire');
  const impIdx = l.findIndex((e) => e.cue === 'stone-impact');
  check(fireIdx >= 0 && impIdx > fireIdx, `cannon: trebuchet-fire (#${fireIdx}) before stone-impact (#${impIdx})`);
  if (fireIdx >= 0 && impIdx > fireIdx) {
    const gap = l[impIdx].t - l[fireIdx].t;
    check(gap > 0.5, `cannon: impact fired ${gap.toFixed(2)}s after fire (event-timed, > 0.5s)`);
  }

  // --- intro march cadence bed ---
  const beforeIntro = (await log()).length;
  await fx(`
    const emit = fx.debug.audioEmit;
    emit('intro:start', {});
    await fx.stepFrames(30);
    emit('intro:end', { skipped: false });
    await fx.stepFrames(5);
  `);
  l = (await log()).slice(beforeIntro);
  check(count(l, 'march:on') === 1 && count(l, 'march:off') === 1, 'intro: march bed on then off');

  // --- endgame heartbeat bed + victory/defeat phrase triggers ---
  const beforeEnd = (await log()).length;
  await fx(`
    const emit = fx.debug.audioEmit;
    emit('game:phase', { phase: 'endgame' });
    await fx.stepFrames(20);
    emit('game:end', { result: { winner: 0, reason: 'checkmate' } });
    await fx.stepFrames(10);
  `);
  l = (await log()).slice(beforeEnd);
  const hbOn = l.findIndex((e) => e.cue === 'heartbeat:on');
  const hbOff = l.findIndex((e) => e.cue === 'heartbeat:off');
  check(hbOn >= 0 && hbOff > hbOn, `endgame: heartbeat on (#${hbOn}) then off at game:end (#${hbOff})`);
  check(count(l, 'victory') === 1, 'game:end winner=RED(0, human) → victory phrase');

  const beforeDefeat = (await log()).length;
  await fx(`
    const emit = fx.debug.audioEmit;
    emit('game:end', { result: { winner: 1, reason: 'checkmate' } });
    await fx.stepFrames(10);
  `);
  l = (await log()).slice(beforeDefeat);
  check(count(l, 'defeat') === 1, 'game:end winner=BLACK(1) → defeat phrase');

  await shot('end');
  if (fails.length) throw new Error(`audio-match failures:\n${fails.join('\n')}`);
  console.log('ALL AUDIO MATCH CHECKS PASS');
}
