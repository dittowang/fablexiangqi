/**
 * Typed event bus — the spine between game logic, scene, camera, HUD, audio.
 * Subsystems communicate ONLY through these events plus the public class
 * APIs; no reaching into each other's internals.
 */
import type {
  Difficulty,
  GameResult,
  MatchPhase,
  Move,
  Piece,
  RecordedMove,
  Side,
} from './types';

export interface EventMap {
  /** A new game began (after menu / resume). */
  'game:new': { difficulty: Difficulty; resumed: boolean };
  /** Intro formation march begins / ends (or was skipped). */
  'intro:start': Record<string, never>;
  'intro:end': { skipped: boolean };
  'game:phase': { phase: MatchPhase };
  'game:end': { result: GameResult };

  /** Logical move accepted; scene should animate it. byAi tells HUD/camera. */
  'move:made': {
    move: Move;
    piece: Piece;
    captured: Piece | null;
    byAi: boolean;
    check: boolean;
    record: RecordedMove;
  };
  /** Scene finished animating the move (incl. capture choreography). */
  'move:animEnd': { move: Move };
  /** Takeback applied: scene should snap/quick-restore to the given ply. */
  'move:undone': { plies: number };

  /** Capture choreography beats, fired by the animation director. */
  'capture:beat': { beat: 1 | 2 | 3; attacker: Piece; victim: Piece };

  'check': { side: Side; generalSquare: number };
  'check:cleared': { side: Side };

  /** Selection/hover for board highlights + piece lift. */
  'select': { piece: Piece | null; legalTargets: number[] };
  'hover': { square: number | null; piece: Piece | null };

  'ai:thinking': { depth: number; scoreCp: number; nodes: number };
  'ai:done': Record<string, never>;

  'hint': { move: Move };
  'eval:update': { scoreCp: number }; // red-positive

  /** Review mode */
  'review:enter': Record<string, never>;
  'review:step': { ply: number; record: RecordedMove | null };
  'review:exit': Record<string, never>;

  /** UI intents (HUD buttons → controller) */
  'ui:newGame': { difficulty: Difficulty };
  'ui:takeback': Record<string, never>;
  'ui:hint': Record<string, never>;
  'ui:skipIntro': Record<string, never>;
  'ui:enterReview': Record<string, never>;
  'ui:reviewStep': { dir: -1 | 1 };
  'ui:exitReview': Record<string, never>;
  'ui:sound': { on: boolean };
  /** language switched (core/i18n setLang); HUD repaints + flushes caches */
  'ui:lang': { lang: 'zh' | 'en' };

  /** Choreography → audio sync (emitted by anim/choreography, consumed by audio) */
  'unit:footfall': { pieceId: number; kind: 'foot' | 'hoof' | 'heavy' | 'wheel' };
  'unit:moveLoop': { pieceId: number; kind: 'hoof' | 'rumble'; on: boolean };
  'cannon:fire': { from: number; to: number };
  'cannon:impact': { square: number };
  /** a choreographed sequence's mover physically parked on its square —
   *  fires AFTER move:animEnd for long trebuchet walk-ons (audio knocks) */
  'unit:parked': { pieceId: number };
}

export type EventKey = keyof EventMap;
type Handler<K extends EventKey> = (payload: EventMap[K]) => void;

export class EventBus {
  private handlers = new Map<EventKey, Set<Handler<EventKey>>>();

  on<K extends EventKey>(key: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(key);
    if (!set) {
      set = new Set();
      this.handlers.set(key, set);
    }
    set.add(fn as Handler<EventKey>);
    return () => set!.delete(fn as Handler<EventKey>);
  }

  emit<K extends EventKey>(key: K, payload: EventMap[K]): void {
    const set = this.handlers.get(key);
    if (!set) return;
    for (const fn of [...set]) fn(payload);
  }
}

/** The single shared bus instance. */
export const bus = new EventBus();
