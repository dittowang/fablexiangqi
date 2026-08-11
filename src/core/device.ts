/**
 * Device capability detection — the single source of truth for "is this a
 * phone/tablet" across input, layout and render tiers.
 *
 * Detection is by CAPABILITY, never by user-agent string: UA sniffing rots
 * (every new device string breaks it) and misses desktops with touch
 * screens and tablets in desktop mode. We ask three orthogonal questions
 * and combine them:
 *
 *   - coarse pointer  → the primary input is a finger, not a mouse
 *   - no hover        → hover affordances (lift-on-hover) can never fire
 *   - small viewport  → layout must reflow, independent of input
 *
 * A desktop with a touchscreen reports fine pointer + hover, so it keeps
 * the desktop layout while still accepting touch input (both paths are
 * always live — we never disable mouse handling on a touch device).
 */

/** the pointer that can hover is absent → treat hover affordances as dead */
export function hasHover(): boolean {
  if (typeof matchMedia !== 'function') return true;
  return matchMedia('(hover: hover)').matches;
}

/** primary pointer is coarse (finger/stylus) */
export function isCoarsePointer(): boolean {
  if (typeof matchMedia !== 'function') return false;
  return matchMedia('(pointer: coarse)').matches;
}

/** any touch capability at all (a desktop touchscreen also reports true) */
export function hasTouch(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
}

/** viewport short edge in CSS px — the axis that forces a layout reflow */
export function shortEdge(): number {
  if (typeof window === 'undefined') return 1500;
  return Math.min(innerWidth, innerHeight);
}

/**
 * Handheld = coarse primary pointer AND a small short edge. Both are
 * required: a coarse-pointer kiosk with a 1080p screen keeps the desktop
 * layout, and a narrow desktop window keeps mouse affordances.
 */
export function isHandheld(): boolean {
  return isCoarsePointer() && shortEdge() < 820;
}

/** portrait = taller than wide; drives the HUD layout branch, not the tier */
export function isPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  return innerHeight > innerWidth;
}

export type RenderTier = 'desktop' | 'handheld';

/**
 * Render tier. Separate from `isHandheld()` on purpose: the tier is latched
 * at boot because switching MSAA / shadow-map size mid-session would mean
 * rebuilding render targets, while layout re-evaluates on every resize.
 */
let latched: RenderTier | null = null;
export function renderTier(): RenderTier {
  if (latched === null) latched = isHandheld() ? 'handheld' : 'desktop';
  return latched;
}

/** test hook: force a tier before anything reads it (capture harness) */
export function forceRenderTier(tier: RenderTier | null): void {
  latched = tier;
}
