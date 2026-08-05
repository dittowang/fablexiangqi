/**
 * Character gallery debug stage (?gallery=1) — owned by the character
 * system. Mounts all 14 units in review formation for capture-based
 * iteration. Replaced wholesale by the character agent.
 */
import type { MountContext } from '../core/hooks';

export function mount(_ctx: MountContext): void {
  console.warn('character gallery not built yet');
}
