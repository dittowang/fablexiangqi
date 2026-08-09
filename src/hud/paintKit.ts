/**
 * HUD paint kit — silk panels, seal stamps, ink washes. Everything the HUD
 * shows is painted through these helpers in the gongbi language: aged silk
 * grounds with deckled edges, cinnabar seal paste, lamp-black ink, gold.
 * Nothing may read as a crisp default rectangle.
 */
import { Rng } from '../core/rng';
import {
  CINNABAR,
  CINNABAR_LIGHT,
  CRIMSON_DEEP,
  GOLD,
  GOLD_DEEP,
  INK,
  INK_MID,
  SHELL_WHITE,
  SILK,
  SILK_DARK,
} from '../core/palette';
import { paintStroke } from './sealGlyphs';

export function css(hex: number, alpha = 1): string {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

export const KIT = {
  ink: css(INK),
  inkSoft: css(INK, 0.72),
  inkMid: css(INK_MID),
  cinnabar: css(CINNABAR),
  cinnabarLight: css(CINNABAR_LIGHT),
  crimson: css(CRIMSON_DEEP),
  gold: css(GOLD),
  goldDeep: css(GOLD_DEEP),
  silk: css(SILK),
  silkDark: css(SILK_DARK),
  shell: css(SHELL_WHITE),
};

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// latin text (English UI) — system serif in the ink palette. The zero-asset
// law forbids font FILES, not the platform's own text facility; every latin
// string the EN interface shows passes through here so size/stack/tracking
// stay consistent across surfaces.
// ---------------------------------------------------------------------------

/** system serif stack for EN interface text */
export const LATIN_STACK = 'Georgia,"Times New Roman",serif';

export function latinFont(size: number, weight = 400, italic = false): string {
  return `${italic ? 'italic ' : ''}${weight} ${size.toFixed(1)}px ${LATIN_STACK}`;
}

/** true when a label should render through the latin path, not the CJK kai path */
export function isLatinLabel(text: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e–—‘’“”·…!-~]*$/.test(text) && /[A-Za-z]/.test(text);
}

export interface LatinTextOptions {
  color?: string;
  weight?: number;
  italic?: boolean;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  /** extra letterspacing in px (small caps headings) */
  tracking?: number;
  /** soft glow color behind the glyphs — keeps text readable over the 3D
   *  frame (e.g. the Check! word landing on dark armor) */
  halo?: string;
}

/**
 * Paint one line of latin serif text. Returns the painted width.
 * `y` is the TOP of the em box when baseline is left at the default 'top'.
 */
export function latinText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  o: LatinTextOptions = {},
): number {
  ctx.save();
  ctx.font = latinFont(size, o.weight ?? 400, o.italic ?? false);
  ctx.fillStyle = o.color ?? KIT.ink;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = o.baseline ?? 'top';
  if (o.halo) {
    ctx.shadowColor = o.halo;
    ctx.shadowBlur = size * 0.45;
  }
  const passes = o.halo ? 3 : 1; // stacked passes thicken the halo
  let w = 0;
  if (o.tracking && o.tracking > 0) {
    // manual tracking (letterSpacing canvas support varies)
    const chars = [...text];
    let total = 0;
    for (const ch of chars) total += ctx.measureText(ch).width + o.tracking;
    total -= o.tracking;
    const x0 = o.align === 'center' ? x - total / 2 : o.align === 'right' ? x - total : x;
    ctx.textAlign = 'left';
    for (let p = 0; p < passes; p++) {
      let cx = x0;
      for (const ch of chars) {
        ctx.fillText(ch, cx, y);
        cx += ctx.measureText(ch).width + o.tracking;
      }
    }
    w = total;
  } else {
    for (let p = 0; p < passes; p++) ctx.fillText(text, x, y);
    w = ctx.measureText(text).width;
  }
  ctx.restore();
  return w;
}

/** measured width of latin text at the given size/weight (no painting) */
export function latinWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  size: number,
  weight = 400,
  tracking = 0,
): number {
  ctx.save();
  ctx.font = latinFont(size, weight);
  let w: number;
  if (tracking > 0) {
    w = -tracking;
    for (const ch of text) w += ctx.measureText(ch).width + tracking;
  } else {
    w = ctx.measureText(text).width;
  }
  ctx.restore();
  return w;
}

// ---------------------------------------------------------------------------
// CJK text (zh UI) — system Kaiti 楷体 via canvas fillText.
//
// The hand-authored seal-glyph register (sealGlyphs drawGlyph/drawTextH) is
// RETIRED for interface text: after repeated native-reader reports of
// misread hand-authored forms, character correctness is delegated to the
// platform font and the interface typeface is unified (统一字体并且保证汉字
// 的正确性). The zero-asset law forbids font FILES, not the platform's own
// text facility — the same reading the latin path above has always used.
// Font-fallback honesty: on systems without any Kaiti face the stack falls
// through to a serif CJK family (Noto/Source Han Serif, then generic
// serif) — the calligraphic flavor softens but every character remains
// CORRECT, which is the point. Hand-authored seal forms survive ONLY as
// world art (the river slab inscriptions in scene/board.ts).
// ---------------------------------------------------------------------------

/** system Kaiti (楷体) stack for every zh interface character */
export const KAI_STACK =
  '"Kaiti SC","STKaiti","KaiTi","TW-Kai","Noto Serif CJK SC","Source Han Serif SC",serif';

export function kaiFont(size: number, weight = 400): string {
  return `${weight} ${size.toFixed(1)}px ${KAI_STACK}`;
}

export interface KaiTextOptions {
  /** css font weight (Kaiti ships one cut; heavier weights synthesize) */
  weight?: number;
  align?: CanvasTextAlign;
  /** extra px between characters (default 8% of size) */
  gap?: number;
  /** soft glow color behind the glyphs — text over the 3D frame */
  halo?: string;
  /** seed for the hand-pressed per-char jitter; same seed = frame-stable ink */
  jitterSeed?: number;
  /** jitter amplitude multiplier (0 disables) */
  jitter?: number;
  /** same-color stroke pass thickening glyphs by ~this many px (display sizes) */
  outline?: number;
}

const isAsciiDigit = (ch: string): boolean => ch >= '0' && ch <= '9';

/** per-char font — arabic digits keep the project's latin serif voice */
function kaiCharFont(ch: string, size: number, weight: number): string {
  return isAsciiDigit(ch) ? latinFont(size * 0.78, Math.max(weight, 500)) : kaiFont(size, weight);
}

/**
 * Paint one horizontal run of CJK text. `x, y` is the TOP-LEFT of the em
 * box (matching the retired drawTextH call convention) unless `align`
 * recenters; `size` the em height. Every char lands in its own advance box
 * with a subtle seeded press (offset + rotation) so the ink reads
 * hand-stamped, never desktop-crisp. Returns the total advance.
 */
export function kaiText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color?: string,
  o: KaiTextOptions = {},
): number {
  const chars = [...text];
  if (chars.length === 0) return 0;
  const gap = o.gap ?? size * 0.08;
  const weight = o.weight ?? 400;
  ctx.save();
  const advs = chars.map((ch) => {
    ctx.font = kaiCharFont(ch, size, weight);
    return ctx.measureText(ch).width;
  });
  const total = advs.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
  const x0 = o.align === 'center' ? x - total / 2 : o.align === 'right' ? x - total : x;
  ctx.fillStyle = color ?? KIT.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (o.halo) {
    ctx.shadowColor = o.halo;
    ctx.shadowBlur = size * 0.42;
  }
  const passes = o.halo ? 3 : 1; // stacked passes thicken the halo
  const jm = o.jitter ?? 1;
  const seedBase = ((o.jitterSeed ?? 7) * 2654435761) >>> 0;
  for (let p = 0; p < passes; p++) {
    let cx = x0;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      ctx.font = kaiCharFont(ch, size, weight);
      const rng = new Rng((seedBase + i * 40503 + (ch.codePointAt(0) ?? 0) * 131) >>> 0);
      const jx = rng.noise() * size * 0.008 * jm;
      const jy = rng.noise() * size * 0.008 * jm;
      const rot = rng.noise() * 0.011 * jm;
      ctx.save();
      ctx.translate(cx + advs[i] / 2 + jx, y + size / 2 + jy);
      if (rot !== 0) ctx.rotate(rot);
      ctx.fillText(ch, 0, 0);
      if (o.outline && o.outline > 0) {
        ctx.strokeStyle = ctx.fillStyle as string;
        ctx.lineWidth = o.outline;
        ctx.lineJoin = 'round';
        ctx.strokeText(ch, 0, 0);
      }
      ctx.restore();
      cx += advs[i] + gap;
    }
  }
  ctx.restore();
  return total;
}

/** measured advance kaiText would take (no painting) */
export function kaiWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  size: number,
  weight = 400,
  gap?: number,
): number {
  const chars = [...text];
  if (chars.length === 0) return 0;
  const g = gap ?? size * 0.08;
  ctx.save();
  let w = -g;
  for (const ch of chars) {
    ctx.font = kaiCharFont(ch, size, weight);
    w += ctx.measureText(ch).width + g;
  }
  ctx.restore();
  return w;
}

/**
 * Vertical column (top→bottom) — the traditional move-record register.
 * `x` is the LEFT of a `size`-wide column; chars center in it. Arabic
 * digits drop to the latin voice in a shortened box so mixed labels
 * (馬8進7) keep the column rhythm. Returns the painted column height.
 */
export function kaiTextV(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color?: string,
  o: KaiTextOptions = {},
): number {
  const chars = [...text];
  if (chars.length === 0) return 0;
  const gap = o.gap ?? size * 0.14;
  const weight = o.weight ?? 400;
  ctx.save();
  ctx.fillStyle = color ?? KIT.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (o.halo) {
    ctx.shadowColor = o.halo;
    ctx.shadowBlur = size * 0.42;
  }
  const jm = o.jitter ?? 1;
  const seedBase = ((o.jitterSeed ?? 7) * 2654435761) >>> 0;
  let cy = y;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const boxH = isAsciiDigit(ch) ? size * 0.72 : size;
    ctx.font = kaiCharFont(ch, size, weight);
    const rng = new Rng((seedBase + i * 40503 + (ch.codePointAt(0) ?? 0) * 131) >>> 0);
    const jx = rng.noise() * size * 0.008 * jm;
    const jy = rng.noise() * size * 0.008 * jm;
    const rot = rng.noise() * 0.011 * jm;
    ctx.save();
    ctx.translate(x + size / 2 + jx, cy + boxH / 2 + jy);
    if (rot !== 0) ctx.rotate(rot);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    cy += boxH + gap;
  }
  ctx.restore();
  return cy - y - gap;
}

/**
 * Build a deckled-edge (torn silk) path. `rag` is edge raggedness in px.
 * Deterministic per seed — panels do not boil between frames.
 */
export function deckledPath(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  seed: number,
  rag = 3,
): void {
  const rng = new Rng((seed * 747796405 + 2891336453) >>> 0);
  const step = 14;
  ctx.beginPath();
  const edge = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    first: boolean,
  ): void => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(2, Math.round(len / step));
    const nx = (y1 - y0) / len;
    const ny = -(x1 - x0) / len;
    for (let i = first ? 0 : 1; i <= n; i++) {
      const t = i / n;
      const endFade = Math.min(1, Math.min(t, 1 - t) * 6); // calm corners
      const off = rng.noise() * rag * endFade;
      const x = x0 + (x1 - x0) * t + nx * off;
      const y = y0 + (y1 - y0) * t + ny * off;
      if (first && i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };
  edge(r.x, r.y, r.x + r.w, r.y, true);
  edge(r.x + r.w, r.y, r.x + r.w, r.y + r.h, false);
  edge(r.x + r.w, r.y + r.h, r.x, r.y + r.h, false);
  edge(r.x, r.y + r.h, r.x, r.y, false);
  ctx.closePath();
}

export interface SilkPanelOptions {
  seed?: number;
  alpha?: number;
  rag?: number;
  /** darker aged silk */
  dark?: boolean;
  /** paint the double ink border line */
  border?: boolean;
  /** silk weave visibility */
  weave?: number;
}

/** Aged translucent silk panel with deckled edges and faint weave. */
export function silkPanel(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  o: SilkPanelOptions = {},
): void {
  const seed = o.seed ?? 1;
  const alpha = o.alpha ?? 0.8;
  ctx.save();
  deckledPath(ctx, r, seed, o.rag ?? 3);
  ctx.clip();
  // ground wash — slightly graded so it reads painted, not flat
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.25, r.y + r.h);
  grad.addColorStop(0, css(o.dark ? SILK_DARK : SILK, alpha));
  grad.addColorStop(1, css(o.dark ? 0xa8967a : SILK_DARK, alpha * 0.96));
  ctx.fillStyle = grad;
  ctx.fillRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8);
  // weave: sparse warp/weft lines
  const weave = o.weave ?? 0.5;
  if (weave > 0) {
    ctx.globalAlpha = 0.05 * weave * alpha;
    ctx.strokeStyle = css(INK_MID);
    ctx.lineWidth = 0.6;
    for (let y = r.y + 2.5; y < r.y + r.h; y += 3.4) {
      ctx.beginPath();
      ctx.moveTo(r.x, y);
      ctx.lineTo(r.x + r.w, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.035 * weave * alpha;
    for (let x = r.x + 2.5; x < r.x + r.w; x += 3.4) {
      ctx.beginPath();
      ctx.moveTo(x, r.y);
      ctx.lineTo(x, r.y + r.h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // mottled age spots
  const rng = new Rng((seed * 69069 + 12345) >>> 0);
  ctx.globalAlpha = 0.045 * alpha;
  ctx.fillStyle = css(0x8a7454);
  const spots = Math.round((r.w * r.h) / 9000);
  for (let i = 0; i < spots; i++) {
    const sx = r.x + rng.next() * r.w;
    const sy = r.y + rng.next() * r.h;
    const sr = 3 + rng.next() * 9;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // ink border — hand-drawn double line just inside the deckle
  if (o.border !== false) {
    const inset = 5;
    const b: Rect = { x: r.x + inset, y: r.y + inset, w: r.w - inset * 2, h: r.h - inset * 2 };
    ctx.save();
    ctx.globalAlpha = 0.5;
    deckledPath(ctx, b, seed + 7, 1.2);
    ctx.strokeStyle = css(INK, 0.75);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();
  }
}

export interface SealStampOptions {
  /** 'yin' = cinnabar field, silk characters (default). 'yang' = silk field, cinnabar characters. */
  mode?: 'yin' | 'yang';
  seed?: number;
  /** 0..1 outer glow strength (gold) */
  glow?: number;
  glowColor?: string;
  /** pressed-down state */
  pressed?: boolean;
  /** hover lift */
  lift?: boolean;
  alpha?: number;
  /** vertical text instead of horizontal for 2 chars */
  vertical?: boolean;
  /** override character ink color */
  charColor?: string;
  /**
   * Render `chars` through the latin serif path instead of the CJK kai
   * path (EN interface). The stamp WIDENS to fit the measured text — same
   * paste field, deckle and frame; a wider rounded stamp.
   */
  latin?: boolean;
}

/** latin stamp label font size for a stamp of height h */
function latinStampSize(h: number): number {
  return h * 0.36;
}

/**
 * Width a sealStamp will take for this label — lets layouts center or
 * right-align stamps before painting (latin stamps measure their text).
 */
export function sealStampWidth(
  ctx: CanvasRenderingContext2D,
  chars: string,
  h: number,
  o: { vertical?: boolean; latin?: boolean } = {},
): number {
  if (o.latin) {
    const tw = latinWidth(ctx, chars, latinStampSize(h), 600, h * 0.012);
    return Math.max(h * 0.95, tw + h * 0.55);
  }
  const n = Math.max(1, [...chars].length);
  return o.vertical ? h : n === 1 ? h : h * (0.52 * n + 0.42);
}

/**
 * Seal stamp — chars pressed in seal paste. `x,y` is top-left; `h` the
 * stamp height; width adapts to the char count (or the measured latin
 * text). Returns the stamp rect.
 */
export function sealStamp(
  ctx: CanvasRenderingContext2D,
  chars: string,
  x: number,
  y: number,
  h: number,
  o: SealStampOptions = {},
): Rect {
  const n = Math.max(1, [...chars].length);
  const vertical = o.vertical ?? false;
  const w = o.latin
    ? sealStampWidth(ctx, chars, h, { latin: true })
    : vertical
      ? h
      : n === 1
        ? h
        : h * (0.52 * n + 0.42);
  const rect: Rect = vertical && !o.latin ? { x, y, w, h: h * (0.52 * n + 0.42) } : { x, y, w, h };
  const seed = o.seed ?? 3;
  const mode = o.mode ?? 'yin';
  const lift = o.lift ? 3 : 0;
  const alpha = o.alpha ?? 1;
  const press = o.pressed ? 1 : 0;
  const rx = rect.x;
  const ry = rect.y - lift + press * 2;
  const drawRect: Rect = { x: rx, y: ry, w: rect.w, h: rect.h };

  ctx.save();
  if (o.glow && o.glow > 0) {
    ctx.save();
    ctx.shadowColor = o.glowColor ?? css(GOLD, 0.85);
    ctx.shadowBlur = 14 * o.glow;
    deckledPath(ctx, drawRect, seed, 1.8);
    ctx.fillStyle = css(GOLD, 0.14 * o.glow);
    ctx.fill();
    ctx.restore();
  }
  if (lift > 0) {
    ctx.save();
    deckledPath(ctx, { ...drawRect, y: drawRect.y + lift + 2 }, seed, 1.8);
    ctx.fillStyle = css(INK, 0.22);
    ctx.filter = 'blur(3px)';
    ctx.fill();
    ctx.restore();
  }
  // paste field
  deckledPath(ctx, drawRect, seed, 2.2);
  if (mode === 'yin') {
    const g = ctx.createLinearGradient(rx, ry, rx + drawRect.w, ry + drawRect.h);
    g.addColorStop(0, css(press ? CRIMSON_DEEP : CINNABAR, 0.94 * alpha));
    g.addColorStop(1, css(press ? 0x581a12 : 0x943020, 0.94 * alpha));
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = css(SILK, 0.92 * alpha);
  }
  ctx.fill();
  // paste mottling — pin-holes where paste missed
  const rng = new Rng((seed * 1103515245 + 12345) >>> 0);
  ctx.save();
  deckledPath(ctx, drawRect, seed, 2.2);
  ctx.clip();
  ctx.globalAlpha = 0.16 * alpha;
  ctx.fillStyle = mode === 'yin' ? css(0x6a2014) : css(SILK_DARK);
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    ctx.arc(
      rx + rng.next() * drawRect.w,
      ry + rng.next() * drawRect.h,
      0.8 + rng.next() * 2.4,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // inner frame line
  ctx.save();
  const inset = Math.max(3, rect.h * 0.07);
  deckledPath(
    ctx,
    { x: rx + inset, y: ry + inset, w: drawRect.w - inset * 2, h: drawRect.h - inset * 2 },
    seed + 11,
    1,
  );
  ctx.strokeStyle = mode === 'yin' ? css(SHELL_WHITE, 0.5 * alpha) : css(CINNABAR, 0.6 * alpha);
  ctx.lineWidth = Math.max(1, rect.h * 0.028);
  ctx.stroke();
  ctx.restore();
  // characters
  const inkColor =
    o.charColor ?? (mode === 'yin' ? css(SHELL_WHITE, 0.96 * alpha) : css(CINNABAR, 0.95 * alpha));
  if (o.latin) {
    latinText(ctx, chars, rx + drawRect.w / 2, ry + drawRect.h / 2 + rect.h * 0.02, latinStampSize(h), {
      color: inkColor,
      weight: 600,
      align: 'center',
      baseline: 'middle',
      tracking: h * 0.012,
    });
    ctx.restore();
    return rect;
  }
  // seal-paste chrome above is unchanged; the character itself is Kaiti
  // (slightly larger than the retired authored-glyph size — the platform
  // font carries side bearings inside its em box)
  const cs = rect.h * (n === 1 ? 0.68 : 0.52);
  if (vertical) {
    const colH = cs * n + cs * 0.14 * (n - 1);
    kaiTextV(ctx, chars, rx + (drawRect.w - cs) / 2, ry + (drawRect.h - colH) / 2, cs, inkColor, {
      jitterSeed: seed,
      weight: 600,
      gap: cs * 0.14,
    });
  } else {
    kaiText(ctx, chars, rx + drawRect.w / 2, ry + (drawRect.h - cs) / 2, cs, inkColor, {
      align: 'center',
      jitterSeed: seed,
      weight: 600,
      gap: cs * 0.1,
    });
  }
  ctx.restore();
  return rect;
}

/** Free-hand ink line (reuses the glyph stroke painter). */
export function inkStroke(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  width: number,
  color = KIT.ink,
  seed = 5,
  jitter = 1.2,
): void {
  paintStroke(ctx, pts, width, color, seed, jitter);
}

/** Painted triangle arrow (for review stepping). dir: -1 left, +1 right. */
export function inkArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  dir: -1 | 1,
  color = KIT.ink,
  seed = 9,
): void {
  const s = size / 2;
  const tip: [number, number] = [cx + dir * s, cy];
  const a: [number, number] = [cx - dir * s * 0.7, cy - s * 0.85];
  const b: [number, number] = [cx - dir * s * 0.7, cy + s * 0.85];
  paintStroke(ctx, [a, tip], size * 0.16, color, seed, 0.8);
  paintStroke(ctx, [b, tip], size * 0.16, color, seed + 1, 0.8);
  paintStroke(ctx, [a, b], size * 0.14, color, seed + 2, 0.8);
}
