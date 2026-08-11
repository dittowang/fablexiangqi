/**
 * Safe-area insets + handheld layout constants.
 *
 * `env(safe-area-inset-*)` is only reachable from CSS, so index.html carries
 * a zero-sized hidden probe whose padding is set from the four env values;
 * we read them back off its computed style. On anything without a notch (a
 * desktop browser, the capture harness) every inset is 0 and the layout is
 * unchanged — the insets only ever ADD margin.
 *
 * The value is cached and refreshed on resize/orientationchange: the insets
 * swap when a phone rotates (a notch that was on top becomes a side inset).
 */

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const ZERO: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

let cached: Insets | null = null;

function read(): Insets {
  if (typeof document === 'undefined') return ZERO;
  const el = document.getElementById('safe-area-probe');
  if (!el) return ZERO;
  const cs = getComputedStyle(el);
  const px = (v: string): number => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };
  return {
    top: px(cs.paddingTop),
    right: px(cs.paddingRight),
    bottom: px(cs.paddingBottom),
    left: px(cs.paddingLeft),
  };
}

/** current safe-area insets in CSS px (cached; call invalidate on resize) */
export function safeInsets(): Insets {
  if (!cached) cached = read();
  return cached;
}

export function invalidateSafeInsets(): void {
  cached = null;
}

if (typeof window !== 'undefined') {
  addEventListener('resize', invalidateSafeInsets);
  addEventListener('orientationchange', invalidateSafeInsets);
}

/**
 * Minimum comfortable finger target, CSS px. Apple's HIG says 44pt, and a
 * seal stamp's paste field is its whole hit area, so the stamp HEIGHT is
 * floored at this on coarse-pointer devices (a 2-char stamp is 1.46× as
 * wide as it is tall, so width follows for free).
 */
export const TAP_MIN = 44;
