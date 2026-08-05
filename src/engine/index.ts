/**
 * Engine public API — everything the main thread (GameController, UI
 * legality highlighting) and the test suites need. Pure TS: no DOM, no
 * three.js; safe to import from the worker, the main thread and vitest.
 */
export {
  Position,
  packMove,
  moveFrom,
  moveTo,
  moveCapCode,
  moveToObj,
  objToMove,
  pieceCode,
  codeSide,
  codeType,
  type MoveInt,
} from './board';
export {
  generateLegal,
  generatePseudo,
  hasLegalMove,
  isLegal,
  legalMoves,
  legalMovesFrom,
} from './movegen';
export { evaluate, evaluateSTM } from './eval';
export { searchMove, MATE, type SearchOpts, type SearchResult } from './search';
export { adjudicate, type MoveCheckFlag } from './rules';
export { BOOK_LINES, buildBook, probeBook, type BookLine, type BookEntry } from './book';
export { combineHash } from './zobrist';
