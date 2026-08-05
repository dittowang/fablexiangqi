/**
 * wiring.ts — subscribes the audio subsystem to the event bus.
 *
 * Mapping (all via bus, never called directly by game logic):
 *   move:animEnd   → piece-land knock, mass class by the moved piece's type
 *   select         → guzheng pluck, pentatonic pitch by piece type
 *   check          → war drum double-hit; check:cleared → soft damped bell
 *   capture:beat 2 → capture impact (crack + gong bloom)
 *   capture:beat 3 → pigment disperse (granular scatter)
 *   game:end       → victory/defeat fanfare relative to the human (= Red)
 *   game:phase     → underscore.setPhase
 *   move:made      → recompute remaining material → underscore.setIntensity
 *   ui:sound       → engine mute toggle
 *
 * Movement loops (hoofbeat / chariot rumble) are NOT auto-wired — wave-2
 * choreography drives them via engine.startMovementLoop/stopMovementLoop.
 */
import { bus } from '../core/events';
import { PieceType, RED } from '../core/types';
import type { AudioEngine } from './AudioEngine';
import type { Underscore } from './underscore';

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

  un.push(
    bus.on('game:new', () => {
      aliveCount = 32;
      pendingLand.clear();
      underscore.setIntensity(1);
      const ctx = engine.context;
      const dest = engine.musicDest;
      if (ctx && dest && !underscore.running && !engine.isMuted) underscore.start(ctx, dest);
    }),
  );

  un.push(
    bus.on('move:made', ({ move, piece, captured }) => {
      pendingLand.set(`${move.from}-${move.to}`, piece.type);
      if (captured) aliveCount = Math.max(2, aliveCount - 1);
      underscore.setIntensity(materialIntensity(aliveCount));
    }),
  );

  un.push(
    bus.on('move:animEnd', ({ move }) => {
      const key = `${move.from}-${move.to}`;
      const type = pendingLand.get(key) ?? PieceType.Soldier;
      pendingLand.delete(key);
      engine.play('piece-land', { mass: MASS[type] });
    }),
  );

  un.push(
    bus.on('select', ({ piece }) => {
      if (piece) engine.play('select-pluck', { pitch: piece.type });
    }),
  );

  un.push(bus.on('check', () => engine.play('war-drum')));
  un.push(bus.on('check:cleared', () => engine.play('check-clear')));

  un.push(
    bus.on('capture:beat', ({ beat }) => {
      if (beat === 2) engine.play('capture-impact');
      else if (beat === 3) engine.play('pigment-disperse');
    }),
  );

  un.push(
    bus.on('game:end', ({ result }) => {
      underscore.stop(0.9);
      engine.stopAllLoops();
      if (result.winner === RED) engine.play('victory');
      else if (result.winner === -1) engine.play('check-clear'); // draw: neutral bell
      else engine.play('defeat');
    }),
  );

  un.push(bus.on('game:phase', ({ phase }) => underscore.setPhase(phase)));

  un.push(
    bus.on('ui:sound', ({ on }) => {
      engine.setMuted(!on);
      if (!on) underscore.stop(0.3);
      else {
        const ctx = engine.context;
        const dest = engine.musicDest;
        if (ctx && dest && !underscore.running) underscore.start(ctx, dest);
      }
    }),
  );

  return {
    dispose() {
      for (const u of un) u();
      un.length = 0;
    },
  };
}
