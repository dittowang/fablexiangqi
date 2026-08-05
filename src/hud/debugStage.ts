/**
 * HUD debug stage (?hud=1) — owned by the HUD system. Mounts the HUD with
 * a fake state driver for capture-based iteration.
 */
import type { MountContext } from '../core/hooks';

export function mount(_ctx: MountContext): void {
  console.warn('hud debug stage not built yet');
}
