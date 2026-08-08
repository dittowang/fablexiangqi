/**
 * Captured-pieces stress — three parts:
 *
 *  A. Animated massacre: a scripted 10-capture exchange from a dense FEN
 *     (both colors, mixed unit types, incl. two 7-rank trebuchet arcs),
 *     asserting after EVERY settle that no dead unit's visible root sits
 *     inside the playfield bounds (|x| ≤ 4.6, |z| ≤ 5.1) — via
 *     __fx.debug.captured.fieldCorpses().
 *  B. Takeback/resurrection: a short capture line from the classical
 *     opening (takeback replays from START_FEN), then takebacks — bodies
 *     must leave the grounds and return to the board.
 *  C. Snap replay: the part-A massacre re-run with animate:false
 *     (snapMove path fires no capture beats) — field must stay clean and
 *     the grounds must repopulate via the adoption path.
 *
 *   node tools/capture.mjs run --script tools/scenarios/captured-stress.mjs --out shots/capstress
 *
 * Deterministic: moves fired WITHOUT await, frames stepped until the move
 * resolves. Difficulty is set to hard so the auto-AI search window (2.6 s
 * real time) is far longer than the gap before each scripted black reply —
 * a stale AI best is dropped by the controller's legality guard.
 */

// Massacre position, red to move. Generals on files 3/4 (never a shared
// open file). Every scripted move is a capture; sides alternate.
const FEN = '1r1k2b1r/9/4P2c1/p1Ppp1n1N/1p7/3N1P3/n6PP/1C7/9/R3K2B1 w';

// [name, fromSq, toSq]  (sq = x + y*9, y0 = red home rank)
const MOVES = [
  ['R-chariot-x-horse', 0, 27],
  ['b-chariot-x-horse', 89, 62],
  ['R-chariot-x-soldier', 27, 54],
  ['b-chariot-x-soldier', 62, 35],
  ['R-trebuchet-arc-x-chariot', 19, 82], // 7-rank arc, screen at (1,5)
  ['b-trebuchet-arc-x-elephant', 70, 7], // 7-rank arc, screen at (7,3)
  ['R-horse-x-soldier', 39, 58],
  ['b-horse-x-soldier', 60, 41],
  ['R-soldier-x-soldier', 56, 57],
  ['b-elephant-x-soldier', 87, 67],
];

// Part B: capture line from the classical opening (2 captures, one per side)
const OPENING_MOVES = [
  ['R-P-advance', 31, 40],
  ['b-p-advance', 58, 49],
  ['R-P-x-soldier', 40, 49], // capture 1 (black soldier falls)
  ['b-horse-out', 88, 69],
  ['R-P-advance2', 49, 58],
  ['b-horse-x-soldier', 69, 58], // capture 2 (red soldier falls)
];

let failures = 0;

async function assertClean(fx, label) {
  const corpses = await fx('return window.__fx.debug.captured.fieldCorpses()');
  const cap = await fx('return window.__fx.debug.captured.state()');
  const ok = corpses.length === 0;
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${label}: fieldCorpses=${JSON.stringify(corpses)} ` +
      `placed=${cap.placed.length} counts=${JSON.stringify(cap.counts)} ` +
      `pending=${cap.pending.length} sinking=${cap.sinking.length}`,
  );
  return cap;
}

async function playAnimated(fx, name, from, to) {
  const before = (await fx('return fx.state()')).moveCount;
  await fx(`fx.move(${from}, ${to})`);
  // step until the move resolves (animEnd → busy false), max ~12 s sim
  for (let i = 0; i < 90; i++) {
    await fx('await fx.stepFrames(8, 16.667)');
    const busy = await fx('return window.__fx.debug.game.busy()');
    const mc = (await fx('return fx.state()')).moveCount;
    if (!busy && mc === before + 1) break;
  }
  const mc = (await fx('return fx.state()')).moveCount;
  if (mc !== before + 1) {
    failures++;
    console.log(`FAIL ${name}: moveCount ${mc}, expected ${before + 1} (AI interjected or move stuck)`);
  }
  // settle: 45 frames (0.75 s) — covers the animEnd sweep sink (0.4 s)
  await fx('await fx.stepFrames(45, 16.667)');
  await assertClean(fx, `${name} (animated)`);
}

export default async function run({ fx, shot }) {
  await fx('fx.setDifficulty("hard")');

  // ---- part A: animated massacre -----------------------------------------
  await fx(`fx.setPosition(${JSON.stringify(FEN)})`);
  await fx('fx.setCamera("default")');
  await fx('await fx.stepFrames(5)');
  // units absent from a harness FEN are adopted onto the grounds (the
  // resume-replay path): 32 − 22 fen pieces = 10 adopted at the start
  const init = await assertClean(fx, 'initial position');
  if (init.placed.length !== 10) {
    failures++;
    console.log(`FAIL initial adoption: ${init.placed.length} placed, expected 10 (32 − 22 fen pieces)`);
  }
  for (const [name, from, to] of MOVES) {
    await playAnimated(fx, name, from, to);
  }
  await shot('a-after-animated-massacre');
  const aCap = await fx('return window.__fx.debug.captured.state()');
  if (aCap.placed.length !== init.placed.length + 10) {
    failures++;
    console.log(
      `FAIL grounds after animated pass: ${aCap.placed.length} placed, expected ${init.placed.length + 10}`,
    );
  } else {
    console.log('PASS grounds populated: +10 bodies laid out (5 Han right, 5 Chu left)');
  }

  // ---- part B: takeback/resurrection (game from the classical opening) ---
  await fx('fx.newGame("hard", { intro: false })');
  await fx('await fx.stepFrames(5)');
  for (const [name, from, to] of OPENING_MOVES) {
    await playAnimated(fx, name, from, to);
  }
  const b0 = await assertClean(fx, 'opening captures done');
  if (b0.placed.length !== 2) {
    failures++;
    console.log(`FAIL opening: ${b0.placed.length} placed, expected 2 (one per flank)`);
  }
  await shot('b-two-captures');
  // takeback 1: undoes black's capture + red's advance → 1 body left
  await fx('window.__fx.debug.game.takeback()');
  await fx('await fx.stepFrames(20, 16.667)');
  const b1 = await assertClean(fx, 'takeback 1');
  if (b1.placed.length !== 1) {
    failures++;
    console.log(`FAIL takeback 1: ${b1.placed.length} placed, expected 1`);
  }
  // takeback 2: undoes the horse-out + red's capture → grounds empty
  await fx('window.__fx.debug.game.takeback()');
  await fx('await fx.stepFrames(20, 16.667)');
  const b2 = await assertClean(fx, 'takeback 2');
  if (b2.placed.length !== 0) {
    failures++;
    console.log(`FAIL takeback 2: ${b2.placed.length} placed, expected 0 (all resurrected)`);
  } else {
    console.log('PASS resurrection: takebacks returned every body to the board');
  }
  await shot('b-after-takebacks');

  // ---- part C: snapMove-style instant replay of the massacre --------------
  await fx(`fx.setPosition(${JSON.stringify(FEN)})`);
  await fx('await fx.stepFrames(5)');
  for (const [name, from, to] of MOVES) {
    await fx(`await fx.move(${from}, ${to}, { animate: false })`);
    await fx('await fx.stepFrames(10, 16.667)');
    await assertClean(fx, `${name} (snap)`);
  }
  const cCap = await fx('return window.__fx.debug.captured.state()');
  if (cCap.placed.length !== 20) {
    failures++;
    console.log(`FAIL grounds after snap replay: ${cCap.placed.length} placed, expected 20 (10 adopted + 10 captured)`);
  } else {
    console.log('PASS snap replay: grounds repopulated without field corpses');
  }
  await shot('c-after-snap-replay');

  console.log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
}
