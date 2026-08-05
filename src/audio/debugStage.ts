/**
 * Audio debug stage (?audio=1) — owned by the audio system. Registers
 * fxHooks.audioProbe and a keyboard cue trigger for manual listening.
 */
import type { MountContext } from '../core/hooks';

export function mount(_ctx: MountContext): void {
  console.warn('audio debug stage not built yet');
}
