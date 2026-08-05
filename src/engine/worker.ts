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
 */
import type {
  Move,
  WorkerRequest,
  WorkerResponse,
} from '../core/types';
import { objToMove, Position } from './board';
import { searchMove } from './search';

const post = (msg: WorkerResponse): void => {
  (globalThis as unknown as { postMessage(m: WorkerResponse): void }).postMessage(msg);
};

let stopped = false;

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
  const result = searchMove(pos, historyHashes, {
    timeMs: req.timeMs,
    seed: isAnalyze ? 1 : req.seed,
    difficulty: isAnalyze ? 'hard' : req.difficulty,
    useBook: !isAnalyze, // analysis must reflect real search, never book
    pace: !isAnalyze, // game moves think for their full AI_TIME budget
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

  post({
    kind: 'done',
    reqId: req.reqId,
    best: result.move,
    scoreCp: result.scoreCp,
    depth: result.depth,
    nodes: result.nodes,
    pv: result.pv,
  });
}

(globalThis as unknown as { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null }).onmessage =
  (e: MessageEvent<WorkerRequest>) => handle(e.data);
