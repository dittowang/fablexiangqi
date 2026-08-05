/**
 * Audio debug stage (?audio=1) — owned by the audio system.
 *
 * - registers fxHooks.audioProbe: offline-render any cue by name @48kHz
 *   → { durationS, rms[20], peak } (works headless, no user gesture);
 * - live keyboard triggers (first keypress unlocks the AudioContext):
 *   1..9 and q..p fire cues, 'u' toggles the generative underscore,
 *   'm' toggles mute — the mapping is console.log'd on mount;
 * - wires the event bus (wiring.ts) so future integrated events sound.
 */
import type { MountContext } from '../core/hooks';
import { fxHooks } from '../core/hooks';
import { AudioEngine, probeCue } from './AudioEngine';
import { Underscore } from './underscore';
import { wireAudio } from './wiring';

const KEY_MAP: Array<[string, string]> = [
  ['1', 'piece-land-light'],
  ['2', 'piece-land-mid'],
  ['3', 'piece-land-heavy'],
  ['4', 'armor-shift'],
  ['5', 'hoofbeat'],
  ['6', 'chariot-rumble'],
  ['7', 'elephant-step'],
  ['8', 'trebuchet-fire'],
  ['9', 'stone-impact'],
  ['q', 'capture-impact'],
  ['w', 'pigment-disperse'],
  ['e', 'war-drum'],
  ['r', 'check-clear'],
  ['t', 'victory'],
  ['y', 'defeat'],
  ['i', 'ui-tap'],
  ['o', 'select-pluck'],
  ['p', 'underscore'], // fires the 8s probe phrase as a one-shot
];

export function mount(_ctx: MountContext): void {
  fxHooks.audioProbe = (cue) => probeCue(cue);

  const engine = new AudioEngine();
  const underscore = new Underscore();
  wireAudio(engine, underscore);

  const lines = KEY_MAP.map(([k, c]) => `  ${k} → ${c}`).join('\n');
  console.log(
    `[audio] debug stage mounted. keys:\n${lines}\n  u → underscore toggle\n  m → mute toggle`,
  );

  const cueByKey = new Map(KEY_MAP);
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    engine.unlock(); // any key counts as the user gesture
    if (e.key === 'u') {
      const ctx = engine.context;
      const dest = engine.musicDest;
      if (!ctx || !dest) return;
      if (underscore.running) {
        underscore.stop();
        console.log('[audio] underscore off');
      } else {
        underscore.start(ctx, dest);
        console.log('[audio] underscore on');
      }
      return;
    }
    if (e.key === 'm') {
      engine.setMuted(!engine.isMuted);
      console.log(`[audio] muted: ${engine.isMuted}`);
      return;
    }
    const cue = cueByKey.get(e.key);
    if (cue) {
      engine.play(cue);
      console.log(`[audio] cue: ${cue}`);
    }
  });
  window.addEventListener('pointerdown', () => engine.unlock());
}
