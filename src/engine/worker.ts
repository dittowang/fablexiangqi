/**
 * Engine Web Worker — implements the WorkerRequest/WorkerResponse protocol
 * from core/types exactly: 'search' and 'analyze' run the engine and post
 * one 'info' per completed iterative-deepening depth followed by a single
 * 'done'; 'stop' requests cancellation.
 *
 * Note on 'stop': the search runs synchronously inside one message handler,
 * so a stop message is processed between requests — it marks the *next*
 * queued request as stale (its results are suppressed) rather than
 * preempting a search already in progress. The searches are time-budgeted,
 * so they always return within their own timeMs regardless.
 *
 * Think pacing lives HERE, not in the search. A search that satisfies its
 * depth cap early (easy caps at depth 3 and is done in tens of ms) would
 * otherwise answer instantly, which reads as a cheap reflex rather than a
 * move; searchMove reports the leftover budget as `paceMs` and this file
 * holds the 'done' post on a setTimeout for exactly that long. The timer
 * costs nothing: the worker thread is parked in its event loop, not spinning
 * on a clock — which matters on a phone, where a busy wait is heat, battery
 * and a throttled renderer. Pacing is presentation, so it applies to game
 * moves only; 'analyze' posts the moment the search returns.
 */
import type {
  Move,
  WorkerRequest,
  WorkerResponse,
} from '../core/types';
import { objToMove, Position } from './board';
import { searchMove } from './search';

/**
 * Handheld ceiling on a single think, ms. AI_TIME's hard tier (2600 ms) is
 * tuned for a plugged-in desktop: on a handheld, two and a half seconds of
 * flat-out alpha-beta per move is both a long wait and enough sustained load
 * to warm the SoC and throttle the renderer. Capping the whole budget (the
 * search AND the pacing derived from it) keeps hard clearly above medium
 * (900 ms) while roughly halving worst-case load per move. Opt-in: only
 * applies when the requester sets `handheld` on the SearchRequest.
 */
const HANDHELD_MAX_THINK_MS = 1200;

const post = (msg: WorkerResponse): void => {
  (globalThis as unknown as { postMessage(m: WorkerResponse): void }).postMessage(msg);
};

let stopped = false;

/** a 'done' waiting out its pacing window (see the header note) */
let pending: { timer: ReturnType<typeof setTimeout>; msg: WorkerResponse } | null = null;

/**
 * Post a pending paced 'done' immediately. Called before handling any new
 * message so a later request can never overtake an earlier result, and so a
 * 'stop' releases the held move at once instead of stalling on a timer.
 * Every accepted request still produces exactly one 'done'.
 */
function flushPending(): void {
  const held = pending;
  if (!held) return;
  pending = null;
  clearTimeout(held.timer);
  post(held.msg);
}

/** Post `msg` after `delayMs` of idle time (0 or less posts synchronously). */
function postPaced(msg: WorkerResponse, delayMs: number): void {
  if (!(delayMs > 0)) {
    post(msg);
    return;
  }
  const timer = setTimeout(() => {
    pending = null;
    post(msg);
  }, delayMs);
  pending = { timer, msg };
}

function replayHistory(pos: Position, history: readonly Move[]): number[] {
  const hashes: number[] = [pos.hash];
  for (const mv of history) {
    if (pos.board[mv.from] === 0) break; // malformed history: stop replaying
    pos.makeMove(objToMove(pos, mv));
    hashes.push(pos.hash);
  }
  return hashes;
}

function handle(req: WorkerRequest): void {
  // never let a new message jump the queue ahead of a held result
  flushPending();

  if (req.kind === 'stop') {
    stopped = true;
    return;
  }
  if (stopped) {
    stopped = false;
    // a stop arrived before this request was handled: report an empty done
    post({ kind: 'done', reqId: req.reqId, best: null, scoreCp: 0, depth: 0, nodes: 0, pv: [] });
    return;
  }

  const pos = Position.fromFen(req.fen);
  const historyHashes = replayHistory(pos, req.history);

  const isAnalyze = req.kind === 'analyze';
  // handheld trims the whole think budget; analysis is never trimmed (review
  // accuracy must not depend on the device it is read on)
  const timeMs =
    !isAnalyze && req.handheld ? Math.min(req.timeMs, HANDHELD_MAX_THINK_MS) : req.timeMs;
  const result = searchMove(pos, historyHashes, {
    timeMs,
    seed: isAnalyze ? 1 : req.seed,
    difficulty: isAnalyze ? 'hard' : req.difficulty,
    useBook: !isAnalyze, // analysis must reflect real search, never book
    onIteration: (info) => {
      post({
        kind: 'info',
        reqId: req.reqId,
        depth: info.depth,
        scoreCp: info.scoreCp,
        nodes: info.nodes,
        pv: info.pv,
      });
    },
  });

  // game moves think for their full AI_TIME budget: any slice the search did
  // not need is waited out on a timer, asleep. Analysis answers immediately.
  postPaced(
    {
      kind: 'done',
      reqId: req.reqId,
      best: result.move,
      scoreCp: result.scoreCp,
      depth: result.depth,
      nodes: result.nodes,
      pv: result.pv,
    },
    isAnalyze ? 0 : result.paceMs,
  );
}

(globalThis as unknown as { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null }).onmessage =
  (e: MessageEvent<WorkerRequest>) => handle(e.data);
