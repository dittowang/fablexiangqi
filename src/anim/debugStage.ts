/**
 * Animation debug stage (?anim=1) — owned by the animation system.
 * Mounts debug rigs playing generated clips for capture-based iteration.
 */
import type { MountContext } from '../core/hooks';

export function mount(_ctx: MountContext): void {
  console.warn('anim debug stage not built yet');
}
