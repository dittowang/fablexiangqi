/**
 * Shared domain types — the single source of truth for board geometry,
 * piece identity, and moves. Every subsystem (engine, scene, anim, hud)
 * imports from here. No three.js imports allowed in this file: it is
 * shared with the engine Web Worker.
 *
 * Board frame: files x ∈ [0,8] (Red's left → right), ranks y ∈ [0,9].
 * Red (Han 汉, cinnabar) occupies ranks 0..4 and its palace is x∈[3,5], y∈[0,2].
 * Black (Chu 楚, ink) occupies ranks 5..9, palace x∈[3,5], y∈[7,9].
 * The river lies between ranks 4 and 5.
 * A square index is `x + y * 9`, range [0, 89].
 */

export type Side = 0 | 1; // 0 = Red/Han, 1 = Black/Chu
export const RED: Side = 0;
export const BLACK: Side = 1;

export enum PieceType {
  General = 0, // 帥/將
  Advisor = 1, // 仕/士
  Elephant = 2, // 相/象
  Horse = 3, // 傌/馬
  Chariot = 4, // 俥/車
  Cannon = 5, // 炮/砲
  Soldier = 6, // 兵/卒
}

export const PIECE_TYPES: PieceType[] = [0, 1, 2, 3, 4, 5, 6];

/** Traditional characters, [red, black] per type. */
export const PIECE_CHARS: Record<PieceType, [string, string]> = {
  [PieceType.General]: ['帥', '將'],
  [PieceType.Advisor]: ['仕', '士'],
  [PieceType.Elephant]: ['相', '象'],
  [PieceType.Horse]: ['傌', '馬'],
  [PieceType.Chariot]: ['俥', '車'],
  [PieceType.Cannon]: ['炮', '砲'],
  [PieceType.Soldier]: ['兵', '卒'],
};

export const FILES = 9;
export const RANKS = 10;
export const SQUARES = FILES * RANKS; // 90

export function sq(x: number, y: number): number {
  return x + y * FILES;
}
export function sqX(s: number): number {
  return s % FILES;
}
export function sqY(s: number): number {
  return (s / FILES) | 0;
}
export function inBoard(x: number, y: number): boolean {
  return x >= 0 && x < FILES && y >= 0 && y < RANKS;
}
export function inPalace(x: number, y: number, side: Side): boolean {
  if (x < 3 || x > 5) return false;
  return side === RED ? y >= 0 && y <= 2 : y >= 7 && y <= 9;
}
/** True if (x,y) is on `side`'s own half (not yet across the river). */
export function ownHalf(y: number, side: Side): boolean {
  return side === RED ? y <= 4 : y >= 5;
}
export function crossedRiver(y: number, side: Side): boolean {
  return side === RED ? y >= 5 : y <= 4;
}

/**
 * A piece on the board. `id` is stable for the whole match (0..31) and is
 * what the scene uses to bind a 3D unit to a logical piece. Red ids 0..15,
 * black ids 16..31, in initial-position order (see notation.ts).
 */
export interface Piece {
  id: number;
  side: Side;
  type: PieceType;
  x: number;
  y: number;
  alive: boolean;
}

/** A move, always expressed from/to as square indices. */
export interface Move {
  from: number;
  to: number;
  /** PieceType of the captured piece, or -1. Filled by the engine. */
  captured: number;
}

export function moveEq(a: Move | null | undefined, b: Move | null | undefined): boolean {
  return !!a && !!b && a.from === b.from && a.to === b.to;
}

export type GameResultReason =
  | 'checkmate'
  | 'stalemate' // stalemated side LOSES (困毙) — xiangqi, not western chess
  | 'perpetual-check' // the perpetually checking side LOSES
  | 'sixty-move' // 60 moves by both sides with no capture → draw
  | 'repetition' // plain repetition without perpetual check → draw
  | 'resign';

export interface GameResult {
  /** winner side, or -1 for draw */
  winner: Side | -1;
  reason: GameResultReason;
}

export type Difficulty = 'easy' | 'medium' | 'hard';

export type MatchPhase = 'opening' | 'development' | 'middlegame' | 'endgame';

/** Annotation of a played move from the eval delta across it. */
export type MoveQuality = 'strong' | 'good' | 'inaccuracy' | 'blunder';

export interface RecordedMove {
  move: Move;
  /** Moving piece type + side at the time of the move. */
  side: Side;
  type: PieceType;
  /** traditional notation string, e.g. 炮二平五 (built by hud/notation). */
  label: string;
  /** true if this move gave check. */
  check: boolean;
  /** engine eval (centi-points, red-positive) AFTER the move; NaN until analyzed. */
  evalAfter: number;
  quality?: MoveQuality;
  /** engine best line from the position BEFORE this move (for review). */
  bestLine?: Move[];
}

/**
 * The 14 distinct unit designs (7 types × 2 armies). The scene keys unit
 * builders and animation sets off this.
 */
export type UnitKind =
  | 'han-soldier'
  | 'han-advisor'
  | 'han-elephant'
  | 'han-horse'
  | 'han-chariot'
  | 'han-cannon'
  | 'han-general'
  | 'chu-soldier'
  | 'chu-advisor'
  | 'chu-elephant'
  | 'chu-horse'
  | 'chu-chariot'
  | 'chu-cannon'
  | 'chu-general';

export function unitKind(side: Side, type: PieceType): UnitKind {
  const army = side === RED ? 'han' : 'chu';
  const t = ['general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'][type];
  return `${army}-${t}` as UnitKind;
}

/** Animation states every unit supports. */
export type AnimState =
  | 'idle'
  | 'walk'
  | 'attack'
  | 'hit'
  | 'death'
  | 'victory';

/** Search request/response protocol between main thread and engine worker. */
export interface SearchRequest {
  kind: 'search';
  reqId: number;
  fen: string;
  /** moves played since fen (long algebraic from-to square indices) for repetition tracking */
  history: Move[];
  timeMs: number;
  difficulty: Difficulty;
  /** rng seed for difficulty noise (determinism in tests) */
  seed: number;
  /**
   * The requester is a handheld (phone/tablet) — set it from
   * `core/device.isHandheld()`. The worker then caps the whole think budget
   * (search + pacing) so a phone never runs the engine flat out for the full
   * desktop AI_TIME; see HANDHELD_MAX_THINK_MS in engine/worker.ts. Omitted
   * or false = desktop budget, so this is purely opt-in.
   */
  handheld?: boolean;
}

export interface AnalyzeRequest {
  kind: 'analyze';
  reqId: number;
  fen: string;
  history: Move[];
  timeMs: number;
}

export interface StopRequest {
  kind: 'stop';
}

export type WorkerRequest = SearchRequest | AnalyzeRequest | StopRequest;

export interface SearchInfo {
  kind: 'info';
  reqId: number;
  depth: number;
  scoreCp: number; // from side-to-move perspective
  nodes: number;
  pv: Move[];
}

export interface SearchDone {
  kind: 'done';
  reqId: number;
  best: Move | null; // null = no legal move (caller adjudicates)
  scoreCp: number;
  depth: number;
  nodes: number;
  pv: Move[];
}

export type WorkerResponse = SearchInfo | SearchDone;
