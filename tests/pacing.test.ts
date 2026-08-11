/**
 * Think-pacing contract — the AI must not answer instantly (a 20 ms reply
 * reads as a cheap reflex, not a move), and it must not buy that impression
 * with a burning CPU.
 *
 * The old mechanism slept out the unused budget INSIDE searchMove, via
 * Atomics.wait with a `while (Date.now() < deadline)` spin fallback. On the
 * shipped site that fallback is the only path taken: GitHub Pages sends no
 * COOP/COEP headers, so `crossOriginIsolated` is false, SharedArrayBuffer is
 * undefined and the try block throws — every paced move pegged a worker core
 * for up to 2.6 s. On a phone that is heat, battery and a throttled renderer.
 *
 * The mechanism now: searchMove returns the leftover budget as `paceMs` and
 * never waits; engine/worker.ts holds the 'done' post on a setTimeout for
 * that long, parked in the event loop. This suite pins all three properties:
 *
 *   (a) no blocking wait or clock-conditioned loop is left in src/engine;
 *   (b) the UX contract still holds — a paced game move arrives at its
 *       AI_TIME budget end to end, while analysis answers as fast as it can;
 *   (c) the pacing window costs ~no CPU (measured with process.cpuUsage,
 *       which a spin loop would drive to ~100% of wall time).
 */
import { describe, expect, it } from 'vitest';
import { AI_TIME } from '../src/core/config';
import type {
  AnalyzeRequest,
  SearchDone,
  SearchRequest,
  StopRequest,
  WorkerRequest,
  WorkerResponse,
} from '../src/core/types';
import { Position } from '../src/engine/board';
import { searchMove } from '../src/engine/search';
// importing the worker installs its globalThis.onmessage handler
import '../src/engine/worker';

// this project deliberately has no @types/node; declare the sliver we use
declare const process: {
  cpuUsage(previous?: { user: number; system: number }): { user: number; system: number };
};

/** developed midgame, both sides with tactics — never a book position */
const MID_FEN = 'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1CN1C1N2/9/R1BAKAB1R w';
/** red mates in 2 with the chariot ladder (search.test.ts's mate position) */
const MATE_FEN = '4k4/9/1R7/2R6/9/4P4/9/9/9/4K4 w';

// ---------------------------------------------------------------------------
// (a) structure — nothing in the engine may block or spin on a clock
// ---------------------------------------------------------------------------

const engineSources = import.meta.glob('../src/engine/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('no busy wait survives in the engine', () => {
  it('src/engine has no spin loop, no Atomics.wait, no SharedArrayBuffer', () => {
    const files = Object.entries(engineSources);
    // guard against the glob silently matching nothing
    expect(files.length).toBeGreaterThanOrEqual(9);
    for (const [path, src] of files) {
      expect(src, `${path} references SharedArrayBuffer`).not.toMatch(/SharedArrayBuffer/);
      expect(src, `${path} blocks in Atomics.wait`).not.toMatch(/Atomics\s*\.\s*wait\b/);
      // a loop whose only exit condition is the wall clock IS a busy wait
      expect(src, `${path} loops on the clock`).not.toMatch(
        /\b(while|for)\s*\([^)]*\b(Date|performance)\s*\.\s*now\s*\(/,
      );
    }
  });
});

// ---------------------------------------------------------------------------
// (b) searchMove — synchronous, non-waiting, reports pacing as advice
// ---------------------------------------------------------------------------

describe('searchMove returns the instant it stops computing', () => {
  it('easy uses a fraction of its budget and hands the rest back as paceMs', () => {
    const budget = AI_TIME.easy;
    const pos = Position.fromFen(MID_FEN);
    const t0 = Date.now();
    const r = searchMove(pos, [pos.hash], {
      timeMs: budget,
      difficulty: 'easy',
      seed: 3,
      useBook: false,
    });
    const compute = Date.now() - t0;
    console.log(
      `[pace] easy: budget ${budget}ms, compute ${compute}ms (${r.nodes} nodes, depth ${r.depth}), paceMs ${r.paceMs}`,
    );
    expect(r.move).not.toBeNull();
    // the depth-3 cap binds long before the clock does
    expect(compute).toBeLessThan(budget * 0.6);
    expect(r.paceMs).toBeGreaterThan(budget * 0.3);
    // compute + advice reconstructs the budget exactly
    expect(compute + r.paceMs).toBeGreaterThanOrEqual(budget * 0.97);
    expect(compute + r.paceMs).toBeLessThanOrEqual(budget * 1.03);
  }, 30_000);

  it('a proven mate paces to 0 — humans move fast then', () => {
    const pos = Position.fromFen(MATE_FEN);
    const r = searchMove(pos, [pos.hash], {
      timeMs: AI_TIME.hard,
      difficulty: 'hard',
      seed: 1,
      useBook: false,
    });
    expect(r.move).not.toBeNull();
    expect(Math.abs(r.scoreCp)).toBeGreaterThan(20_000);
    expect(r.paceMs).toBe(0);
  }, 30_000);
});

// ---------------------------------------------------------------------------
// (c) worker — the delay is a timer, and the thread sleeps through it
// ---------------------------------------------------------------------------

type Sink = (msg: WorkerResponse) => void;
let sink: Sink | null = null;
(globalThis as unknown as { postMessage: Sink }).postMessage = (msg) => sink?.(msg);

function dispatch(req: WorkerRequest): void {
  (globalThis as unknown as { onmessage: (e: { data: WorkerRequest }) => void }).onmessage({
    data: req,
  });
}

function cpuMs(prev?: { user: number; system: number }): number {
  const u = process.cpuUsage(prev);
  return (u.user + u.system) / 1000;
}

interface Run {
  done: SearchDone;
  /** ms from posting the request to receiving 'done' */
  wallMs: number;
  /** process CPU consumed over that whole window */
  cpuMs: number;
  /** ms from the last 'info' (search's final depth) to 'done' = the pacing window */
  tailWallMs: number;
  /** process CPU consumed during the pacing window — a spin loop's tell */
  tailCpuMs: number;
  infos: number;
}

/** Drive the worker's message handler and time its 'done'. */
function run(req: SearchRequest | AnalyzeRequest): Promise<Run> {
  return new Promise<Run>((resolve) => {
    let infos = 0;
    let lastMark = Date.now();
    let lastCpu = process.cpuUsage();
    const t0 = lastMark;
    const c0 = lastCpu;
    sink = (msg) => {
      if (msg.reqId !== req.reqId) return;
      if (msg.kind === 'info') {
        infos++;
        lastMark = Date.now();
        lastCpu = process.cpuUsage();
        return;
      }
      const now = Date.now();
      const tail = { wall: now - lastMark, cpu: cpuMs(lastCpu) };
      const total = { wall: now - t0, cpu: cpuMs(c0) };
      sink = null;
      resolve({
        done: msg,
        wallMs: total.wall,
        cpuMs: total.cpu,
        tailWallMs: tail.wall,
        tailCpuMs: tail.cpu,
        infos,
      });
    };
    dispatch(req);
  });
}

function searchReq(over: Partial<SearchRequest> & { reqId: number }): SearchRequest {
  return {
    kind: 'search',
    fen: MID_FEN,
    history: [],
    timeMs: AI_TIME.easy,
    difficulty: 'easy',
    seed: 3,
    ...over,
  };
}

describe('the worker paces on a timer, not on the CPU', () => {
  it('a paced game move still arrives at its AI_TIME budget, thread idle', async () => {
    const budget = AI_TIME.easy;
    const r = await run(searchReq({ reqId: 101, timeMs: budget }));
    console.log(
      `[pace] worker easy: wall ${r.wallMs}ms (budget ${budget}), cpu ${r.cpuMs.toFixed(1)}ms, ` +
        `pacing window ${r.tailWallMs}ms using ${r.tailCpuMs.toFixed(1)}ms cpu`,
    );
    expect(r.done.best).not.toBeNull();
    expect(r.infos).toBeGreaterThan(0);
    // UX contract: not instant, and not late
    expect(r.wallMs).toBeGreaterThanOrEqual(budget * 0.85);
    expect(r.wallMs).toBeLessThanOrEqual(budget * 1.25);
    // the whole request costs far less CPU than it takes wall time; the old
    // spin fallback burned ~100% of the wall clock here
    expect(r.cpuMs).toBeLessThan(r.wallMs * 0.5);
    // and the pacing window itself is essentially free
    expect(r.tailWallMs).toBeGreaterThan(budget * 0.3);
    expect(r.tailCpuMs).toBeLessThan(r.tailWallMs * 0.25);
  }, 30_000);

  it('analysis is never paced — it posts as soon as the search returns', async () => {
    const budget = 3000;
    const req: AnalyzeRequest = {
      kind: 'analyze',
      reqId: 102,
      fen: MATE_FEN,
      history: [],
      timeMs: budget,
    };
    const r = await run(req);
    console.log(`[pace] worker analyze: wall ${r.wallMs}ms of a ${budget}ms budget`);
    expect(r.done.best).not.toBeNull();
    // the forced mate ends iterative deepening early; a padded reply would
    // still sit out the full budget
    expect(r.wallMs).toBeLessThan(budget * 0.5);
  }, 30_000);

  it('a proven mate is played at once even as a paced game move', async () => {
    const budget = AI_TIME.hard;
    const r = await run(
      searchReq({ reqId: 103, fen: MATE_FEN, timeMs: budget, difficulty: 'hard', seed: 1 }),
    );
    console.log(`[pace] worker mate: wall ${r.wallMs}ms of a ${budget}ms budget`);
    expect(r.done.best).not.toBeNull();
    expect(r.wallMs).toBeLessThan(budget * 0.5);
  }, 30_000);

  it('handheld caps the whole think budget (search + pacing)', async () => {
    const budget = AI_TIME.hard; // 2600 on desktop
    const r = await run(
      searchReq({ reqId: 104, timeMs: budget, difficulty: 'hard', seed: 5, handheld: true }),
    );
    console.log(`[pace] worker handheld hard: wall ${r.wallMs}ms of a ${budget}ms desktop budget`);
    expect(r.done.best).not.toBeNull();
    expect(r.wallMs).toBeLessThan(budget * 0.7);
    expect(r.wallMs).toBeGreaterThan(600); // still a real think, not a reflex
  }, 30_000);
});

// ---------------------------------------------------------------------------
// queue safety — the deferred post must never be lost or overtaken
// ---------------------------------------------------------------------------

describe('a held result is flushed, never dropped', () => {
  function collect(): { seen: { msg: WorkerResponse; at: number }[] } {
    const seen: { msg: WorkerResponse; at: number }[] = [];
    sink = (msg) => seen.push({ msg, at: Date.now() });
    return { seen };
  }

  it('a following request flushes the held done first, in order', () => {
    const { seen } = collect();
    const t0 = Date.now();
    dispatch(searchReq({ reqId: 201 })); // paced: its done is now on a timer
    dispatch(searchReq({ reqId: 202, fen: MATE_FEN, difficulty: 'hard' })); // mate: instant
    sink = null;
    const dones = seen.filter((s) => s.msg.kind === 'done');
    expect(dones.map((d) => d.msg.reqId)).toEqual([201, 202]);
    // 201 was released by the new request instead of stalling on its timer
    expect(dones[0].at - t0).toBeLessThan(AI_TIME.easy * 0.85);
  }, 30_000);

  it('stop releases the held done and marks the next request stale', () => {
    const { seen } = collect();
    const t0 = Date.now();
    dispatch(searchReq({ reqId: 203 })); // paced: held on a timer
    const stop: StopRequest = { kind: 'stop' };
    dispatch(stop);
    dispatch(searchReq({ reqId: 204 })); // consumes the stale flag
    sink = null;
    const dones = seen.filter((s) => s.msg.kind === 'done');
    expect(dones.map((d) => d.msg.reqId)).toEqual([203, 204]);
    expect(dones[0].at - t0).toBeLessThan(AI_TIME.easy * 0.85);
    // the stopped request reports an empty done rather than a stale move
    expect((dones[1].msg as SearchDone).best).toBeNull();
  }, 30_000);
});
