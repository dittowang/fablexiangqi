/**
 * wiring.ts — subscribes the audio subsystem to the event bus.
 *
 * Mapping (all via bus, never called directly by game logic):
 *   move:animEnd   → piece-land knock, mass class by the moved piece's type
 *   select         → guzheng pluck, pentatonic pitch by piece type
 *   check          → war drum double-hit; check:cleared → soft damped bell
 *                    (gated: only after an actual check — GameController
 *                    emits check:cleared after every non-check move)
 *   capture:beat 2 → capture impact (crack + gong bloom)
 *   capture:beat 3 → pigment disperse (granular scatter)
 *   game:end       → victory/defeat fanfare relative to the human (= Red)
 *   game:phase     → underscore.setPhase (+ endgame heartbeat bed on/off)
 *   move:made      → recompute remaining material → underscore.setIntensity
 *   ui:sound       → engine mute toggle
 *
 * Wave-2 choreography sync:
 *   unit:footfall  → per-kind step cue (foot → 'footstep' alternating L/R,
 *                    hoof → 'hoof-tick', heavy → 'elephant-step',
 *                    wheel → 'wheel-click'), seeded ±6% pitch variance,
 *                    per-kind throttle of max ~10/s so marches never
 *                    machine-gun (clock.t based — deterministic-safe)
 *   unit:moveLoop  → engine.startMovementLoop/stopMovementLoop keyed by pieceId
 *   cannon:fire    → 'trebuchet-fire'; cannon:impact → 'stone-impact'
 *                    (fired ON the event — choreography owns the timing)
 *   intro:start/end→ engine.startAmbient('march') 96bpm quiet cadence bed
 *   game:phase 'endgame' → engine.startAmbient('heartbeat') (2.2s lub-dub),
 *                    stopped at game:end / phase leaving endgame
 *
 * Debug: every cue intent (even before AudioContext unlock / while muted)
 * is appended to a 200-entry ring buffer published as
 * __fx.debug.audioLog = Array<{ t, cue }>, and __fx.debug.audioEmit(key,
 * payload) re-emits a bus event so capture scenarios can drive this wiring
 * headlessly. Music marks in the same log: 'music:on' / 'music:off' /
 * 'music:phase:<phase>'. Two more music hooks: __fx.debug.musicState()
 * (live Underscore player state) and __fx.debug.musicRender(opts)
 * (offline PCM16 render of the authored score — see underscore.ts and
 * tools/scenarios/music-verify.mjs). All verification hooks only.
 */
import { clock } from '../core/clock';
import { bus, type EventKey, type EventMap } from '../core/events';
import { Rng } from '../core/rng';
import { PieceType, RED } from '../core/types';
import type { AudioEngine } from './AudioEngine';
import { renderUnderscoreOffline, type Underscore } from './underscore';

/** unit:footfall kind → cue name */
const FOOTFALL_CUE: Record<EventMap['unit:footfall']['kind'], string> = {
  foot: 'footstep',
  hoof: 'hoof-tick',
  heavy: 'elephant-step',
  wheel: 'wheel-click',
};

/** per-kind minimum spacing, seconds → max ~10 cues/s each */
const FOOTFALL_MIN_GAP_S = 0.1;

/** knock weight class per piece type, 0 = light tap → 1 = deep knock */
const MASS: Record<PieceType, number> = {
  [PieceType.Soldier]: 0.15,
  [PieceType.Advisor]: 0.3,
  [PieceType.Cannon]: 0.5,
  [PieceType.Horse]: 0.6,
  [PieceType.General]: 0.7,
  [PieceType.Elephant]: 0.9,
  [PieceType.Chariot]: 1.0,
};

/** remaining material (0..32 pieces) → underscore intensity 0.15..1 */
function materialIntensity(aliveCount: number): number {
  const x = (aliveCount - 4) / 28; // full board 1 → bare kings ~0
  return 0.15 + 0.85 * Math.max(0, Math.min(1, x));
}

export interface AudioWiring {
  dispose(): void;
}

export function wireAudio(engine: AudioEngine, underscore: Underscore): AudioWiring {
  const un: Array<() => void> = [];
  let aliveCount = 32;
  /** piece type of in-flight moves, keyed from-to (animEnd only carries move) */
  const pendingLand = new Map<string, PieceType>();

  // --- debug ring buffer + headless event driver (published lazily:
  // wireAudio runs before main.ts installs window.__fx) ---
  const audioLog: Array<{ t: number; cue: string }> = [];
  const audioEmit = (key: string, payload: unknown): void => {
    bus.emit(key as EventKey, payload as EventMap[EventKey]);
  };
  function publishDebug(): void {
    const w = window as unknown as { __fx?: { debug: Record<string, unknown> } };
    if (w.__fx && w.__fx.debug['audioLog'] !== audioLog) {
      w.__fx.debug['audioLog'] = audioLog;
      w.__fx.debug['audioEmit'] = audioEmit;
      // music verification hooks: live player state + offline score renderer
      w.__fx.debug['musicState'] = (): Record<string, unknown> => underscore.debugState();
      w.__fx.debug['musicRender'] = (
        opts: Parameters<typeof renderUnderscoreOffline>[0],
      ): ReturnType<typeof renderUnderscoreOffline> => renderUnderscoreOffline(opts);
    }
  }
  /** log the intent (works headless, pre-unlock, muted) then play it */
  function fire(cue: string, params?: Record<string, number>): void {
    audioLog.push({ t: clock.t, cue });
    if (audioLog.length > 200) audioLog.shift();
    publishDebug();
    engine.play(cue, params);
  }
  function logMark(mark: string): void {
    audioLog.push({ t: clock.t, cue: mark });
    if (audioLog.length > 200) audioLog.shift();
    publishDebug();
  }

  // --- wave-2 footfall state ---
  const pitchRng = new Rng(0xf00f);
  const lastFootfallT: Partial<Record<string, number>> = {};
  const strideAlt = new Map<number, number>(); // pieceId → step counter (L/R)
  let inEndgame = false;

  un.push(
    bus.on('game:new', () => {
      aliveCount = 32;
      pendingLand.clear();
      strideAlt.clear();
      for (const k of Object.keys(lastFootfallT)) delete lastFootfallT[k];
      inEndgame = false;
      checkActive = false;
      engine.stopAmbient('heartbeat');
      engine.stopAmbient('march');
      underscore.setIntensity(1);
      logMark('music:on'); // intent — actual start needs an unlocked context
      const ctx = engine.context;
      const dest = engine.musicDest;
      if (ctx && dest && !underscore.running && !engine.isMuted) underscore.start(ctx, dest);
      publishDebug();
    }),
  );

  /** trebuchet captures: move:animEnd fires at ~60% of the machine's
   *  walk-on, so the knock waits for the physical unit:parked instead */
  let parkKnock: { pieceId: number; type: PieceType } | null = null;

  un.push(
    bus.on('move:made', ({ move, piece, captured }) => {
      // a stale deferred knock (lost park event) fires before the next move
      if (parkKnock) {
        fire('piece-land', { mass: MASS[parkKnock.type] });
        parkKnock = null;
      }
      pendingLand.set(`${move.from}-${move.to}`, piece.type);
      if (captured && piece.type === PieceType.Cannon) {
        parkKnock = { pieceId: piece.id, type: piece.type };
      }
      if (captured) aliveCount = Math.max(2, aliveCount - 1);
      underscore.setIntensity(materialIntensity(aliveCount));
    }),
  );

  un.push(
    bus.on('move:animEnd', ({ move }) => {
      const key = `${move.from}-${move.to}`;
      const type = pendingLand.get(key) ?? PieceType.Soldier;
      pendingLand.delete(key);
      if (parkKnock && type === PieceType.Cannon) return; // knock at park
      fire('piece-land', { mass: MASS[type] });
    }),
  );

  un.push(
    bus.on('unit:parked', ({ pieceId }) => {
      if (parkKnock && parkKnock.pieceId === pieceId) {
        fire('piece-land', { mass: MASS[parkKnock.type] });
        parkKnock = null;
      }
    }),
  );

  un.push(
    bus.on('select', ({ piece }) => {
      if (piece) fire('select-pluck', { pitch: piece.type });
    }),
  );

  // GameController emits check:cleared after EVERY non-check move (it doubles
  // as the highlight refresh), so gate the relief bell on an actual
  // check → cleared transition or it would chime after every move.
  let checkActive = false;
  un.push(
    bus.on('check', () => {
      checkActive = true;
      fire('war-drum');
    }),
  );
  un.push(
    bus.on('check:cleared', () => {
      if (!checkActive) return;
      checkActive = false;
      fire('check-clear');
    }),
  );

  un.push(
    bus.on('capture:beat', ({ beat }) => {
      if (beat === 2) fire('capture-impact');
      else if (beat === 3) fire('pigment-disperse');
    }),
  );

  // --- wave-2: per-footfall step cues, throttled per kind ---
  un.push(
    bus.on('unit:footfall', ({ pieceId, kind }) => {
      const last = lastFootfallT[kind];
      if (last !== undefined && clock.t - last < FOOTFALL_MIN_GAP_S) return;
      lastFootfallT[kind] = clock.t;
      const pitch = pitchRng.range(0.94, 1.06);
      if (kind === 'foot') {
        const n = strideAlt.get(pieceId) ?? 0;
        strideAlt.set(pieceId, n + 1);
        fire('footstep', { pitch, alt: n % 2 });
      } else {
        fire(FOOTFALL_CUE[kind], { pitch });
      }
    }),
  );

  // --- wave-2: sustained movement loops keyed by pieceId ---
  un.push(
    bus.on('unit:moveLoop', ({ pieceId, kind, on }) => {
      logMark(`loop:${kind}:${pieceId}:${on ? 'on' : 'off'}`);
      if (on) engine.startMovementLoop(kind, String(pieceId));
      else engine.stopMovementLoop(kind, String(pieceId));
    }),
  );

  // --- wave-2: cannon set piece — cue fires ON the event, choreography
  // owns the beat timing ---
  un.push(bus.on('cannon:fire', () => fire('trebuchet-fire')));
  un.push(bus.on('cannon:impact', () => fire('stone-impact')));

  // --- wave-2: intro march cadence (96bpm, quiet, under the footfalls) ---
  un.push(
    bus.on('intro:start', () => {
      logMark('march:on');
      engine.startAmbient('march');
    }),
  );
  un.push(
    bus.on('intro:end', () => {
      logMark('march:off');
      engine.stopAmbient('march');
    }),
  );

  un.push(
    bus.on('game:end', ({ result }) => {
      logMark('music:off');
      underscore.stop(0.9);
      inEndgame = false;
      logMark('heartbeat:off');
      engine.stopAllLoops(); // includes ambient march/heartbeat beds
      if (result.winner === RED) fire('victory');
      else if (result.winner === -1) fire('check-clear'); // draw: neutral bell
      else fire('defeat');
    }),
  );

  un.push(
    bus.on('game:phase', ({ phase }) => {
      logMark(`music:phase:${phase}`);
      underscore.setPhase(phase); // endgame → 羽 elegy set at the next bar line
      // wave-2 endgame cadence: sparse heartbeat bed until game:end
      const wantHeartbeat = phase === 'endgame';
      if (wantHeartbeat !== inEndgame) {
        inEndgame = wantHeartbeat;
        logMark(`heartbeat:${wantHeartbeat ? 'on' : 'off'}`);
        if (wantHeartbeat) engine.startAmbient('heartbeat');
        else engine.stopAmbient('heartbeat');
      }
    }),
  );

  un.push(
    bus.on('ui:sound', ({ on }) => {
      engine.setMuted(!on); // muting also stops movement + ambient loops
      if (!on) underscore.stop(0.3);
      else {
        const ctx = engine.context;
        const dest = engine.musicDest;
        if (ctx && dest && !underscore.running) {
          logMark('music:on');
          underscore.start(ctx, dest);
        }
        if (inEndgame) engine.startAmbient('heartbeat'); // resume the bed
      }
    }),
  );

  // window.__fx is installed after wireAudio runs — publish once it exists
  queueMicrotask(publishDebug);

  return {
    dispose() {
      for (const u of un) u();
      un.length = 0;
    },
  };
}
