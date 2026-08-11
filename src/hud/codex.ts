/**
 * codex — renderers for the 图鉴 (piece codex) and 棋规 (rules primer)
 * screens, painted in the HUD's gongbi language (silk panels, seal stamps,
 * deckled edges, ink and gold).
 *
 * TEXT REGISTER (2026-08-09): ALL zh text on these screens — piece
 * headline characters, stamp buttons, faction stamps, the 棋子图鉴 title,
 * diagram piece dots AND sentence copy — renders through the system Kaiti
 * stack (paintKit kaiText / KAI_STACK). The hand-authored sealGlyphs
 * registry is retired for UI text (repeated native-reader misread
 * reports); the platform font guarantees correctness and one face
 * unifies display and body registers. The zero-asset law forbids font
 * FILES, not the platform's own text facility. All copy lives in
 * codexContent.ts (i18n contract) — nothing here inlines a visible string.
 *
 * DIAGRAM LAW: every movement dot is derived from the real engine —
 * Position.fromFen(spec.fen) + legalMovesFrom(pos, focus). `blocked`
 * squares are verified ABSENT from the legal set and every legal move is
 * verified to fall inside the drawn zone; violations surface through
 * diagramProbe() (wired to __fx.debug.codex) and console.error, so a
 * teaching diagram can never silently contradict the rules.
 */
import { legalMovesFrom, Position } from '../engine';
import {
  CHECK_PULSE,
  CINNABAR,
  CRIMSON_DEEP,
  GOLD,
  GOLD_BRIGHT,
  GOLD_DEEP,
  INK,
  OCHRE,
  SHELL_WHITE,
  SILK,
} from '../core/palette';
import { parseFen } from '../core/notation';
import {
  PIECE_CHARS,
  RED,
  sq,
  sqX,
  sqY,
  type PieceType,
  type Side,
} from '../core/types';
import { getLang } from '../core/i18n';
import {
  CODEX_ARMIES,
  CODEX_TAB_ORDER,
  PIECE_PAGES,
  RULES_PAGES,
  czh,
  czhArt,
  type DiagramSpec,
} from './codexContent';
import {
  KAI_STACK,
  KIT,
  LATIN_STACK,
  css,
  deckledPath,
  inkArrow,
  inkStroke,
  kaiText,
  latinText,
  sealStamp,
  silkPanel,
  type Rect,
} from './paintKit';

/** current-language body-copy stack (zh: the unified Kaiti stack) */
function copyFont(): string {
  return getLang() === 'en' ? LATIN_STACK : KAI_STACK;
}

export interface CodexEnv {
  hover: string | null;
  pressed: string | null;
  dpr: number;
  addButton(id: string, r: Rect): void;
  /** portrait (stacked) layout instead of the three-column one */
  portrait?: boolean;
  /** minimum interactive stamp height in CSS px (0 = fine pointer) */
  tapMin?: number;
  /** safe-area insets (notch / home indicator) */
  safe?: { top: number; right: number; bottom: number; left: number };
  /** vertical scroll of the piece text panel, CSS px (portrait) */
  panelScroll?: number;
  /** the renderer reports how far the panel can scroll (portrait) */
  setPanelScrollMax?(max: number): void;
}

const NO_SAFE = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Codex screen geometry. One function so the painter, the pointer hit tests
 * and the 3D showcase framing can never disagree about where the window is.
 *
 * LANDSCAPE  three columns: piece tabs | live 3D window | text panel.
 * PORTRAIT   stacked: a horizontal tab strip, the window, the army stamps,
 *            then a scrolling text panel — 390px cannot carry three columns.
 */
export interface CodexLayout {
  portrait: boolean;
  /** portrait, or a landscape too short for the vertical tab rail: the tabs
   *  run as a horizontal strip, the copy keeps a readability floor and the
   *  text panel scrolls */
  compact: boolean;
  /** live 3D showcase window (the silk is punched out here) */
  win: Rect;
  /** piece text panel */
  panel: Rect;
  /** tab strip: stamp height + the run's origin */
  tab: { h: number; x: number; y: number; gap: number; vertical: boolean };
  /** army stamp row */
  army: { size: number; y: number };
  /** exit cross centre */
  exit: { x: number; y: number };
  /** title baseline (top) */
  titleY: number;
}

export function codexLayout(
  W: number,
  H: number,
  u: number,
  portrait: boolean,
  tapMin = 0,
  safe = NO_SAFE,
): CodexLayout {
  const tapH = Math.max(42, tapMin);
  if (!portrait && H < 560) {
    // landscape handheld: seven two-character tabs stacked at finger size
    // need ~520px of rail, which a 390px-high phone does not have. The rail
    // becomes a top strip of single-character stamps and the columns keep
    // their side-by-side reading.
    const panelW = Math.min(360, Math.max(260, W * 0.42));
    const tabY = safe.top + 6;
    const bodyY = tabY + tapH + 8;
    const asz = tapH;
    const left = 12 + safe.left;
    const right = 12 + safe.right;
    const winH = Math.max(120, H - bodyY - asz - 14 - safe.bottom);
    return {
      portrait: false,
      compact: true,
      win: { x: left, y: bodyY, w: Math.max(160, W - panelW - left - right - 14), h: winH },
      panel: {
        x: W - panelW - right,
        y: bodyY,
        w: panelW,
        h: Math.max(120, H - bodyY - 8 - safe.bottom),
      },
      tab: { h: tapH, x: left, y: tabY, gap: 0, vertical: false },
      army: { size: asz, y: bodyY + winH + 6 },
      exit: { x: W - right - 12, y: tabY + tapH / 2 },
      titleY: tabY,
    };
  }
  if (!portrait) {
    const panelW = 392 * u;
    const railW = 128 * u;
    const tabH = Math.max(46 * u, tapMin);
    return {
      portrait: false,
      compact: false,
      win: { x: railW + 34 * u, y: 84 * u, w: W - panelW - railW - 78 * u, h: H - 178 * u },
      panel: { x: W - panelW - 16 * u, y: 30 * u, w: panelW, h: H - 54 * u },
      tab: { h: tabH, x: (railW - tabH) / 2 + 14 * u, y: 0, gap: 0, vertical: true },
      army: { size: Math.max(44 * u, tapMin), y: 0 },
      exit: { x: W - 30 * u, y: 30 * u },
      titleY: 26 * u,
    };
  }
  // portrait: everything stacks, and interactive stamps are finger-sized
  const uu = Math.max(1, u);
  const m = 12 + Math.max(safe.left, safe.right);
  const tabH = Math.max(42 * uu, tapMin);
  const asz = Math.max(40 * uu, tapMin);
  const titleY = safe.top + 8;
  const tabY = titleY + 30 * uu;
  const enGap = getLang() === 'en' ? 12 * uu : 0;
  const winY = tabY + tabH + enGap + 10;
  // the window takes about a third of the height, the panel keeps the rest
  const winH = Math.max(160, Math.min(H * 0.3, 320 * uu));
  const panelY = winY + winH + asz + 22;
  const panelBottom = H - safe.bottom - 10;
  return {
    portrait: true,
    compact: true,
    win: { x: m, y: winY, w: W - m * 2, h: winH },
    panel: { x: m - 2, y: panelY, w: W - (m - 2) * 2, h: Math.max(120, panelBottom - panelY) },
    tab: { h: tabH, x: m, y: tabY, gap: 0, vertical: false },
    army: { size: asz, y: winY + winH + 10 },
    exit: { x: W - m - 10 - safe.right, y: titleY + 12 * uu },
    titleY,
  };
}

// ---------------------------------------------------------------------------
// engine-derived diagram computation
// ---------------------------------------------------------------------------

interface ComputedDiagram {
  legal: { x: number; y: number; capture: boolean }[];
  violations: string[];
}

const diagramCache = new Map<string, ComputedDiagram>();

function computeDiagram(spec: DiagramSpec): ComputedDiagram {
  const hit = diagramCache.get(spec.key);
  if (hit) return hit;
  const violations: string[] = [];
  const legal: ComputedDiagram['legal'] = [];
  try {
    const pos = Position.fromFen(spec.fen);
    if (spec.focus) {
      const from = sq(spec.focus[0], spec.focus[1]);
      if (pos.board[from] === 0) violations.push(`no piece on focus square ${from}`);
      for (const m of legalMovesFrom(pos, from)) {
        const x = sqX(m.to);
        const y = sqY(m.to);
        legal.push({ x, y, capture: m.captured >= 0 });
        const [x0, y0, x1, y1] = spec.zone;
        if (x < x0 || x > x1 || y < y0 || y > y1) {
          violations.push(`legal move to (${x},${y}) falls outside the drawn zone`);
        }
      }
      for (const [bx, by] of spec.blocked ?? []) {
        if (legal.some((l) => l.x === bx && l.y === by)) {
          violations.push(`blocked square (${bx},${by}) is actually legal`);
        }
      }
    }
  } catch (e) {
    violations.push(`fen rejected: ${String(e)}`);
  }
  const out = { legal, violations };
  if (violations.length) {
    console.error(`[codex] diagram ${spec.key} contradicts the engine:`, violations.join('; '));
  }
  diagramCache.set(spec.key, out);
  return out;
}

/** harness probe: engine-derived dots + verification verdict per diagram */
export function diagramProbe(key: string): {
  found: boolean;
  fen?: string;
  legal?: { x: number; y: number; capture: boolean }[];
  blocked?: [number, number][];
  violations?: string[];
} {
  const specs: DiagramSpec[] = [];
  for (const page of Object.values(PIECE_PAGES)) specs.push(...page.diagrams);
  for (const page of RULES_PAGES) specs.push(...page.diagrams);
  const spec = specs.find((s) => s.key === key);
  if (!spec) return { found: false };
  const c = computeDiagram(spec);
  return {
    found: true,
    fen: spec.fen,
    legal: c.legal,
    blocked: spec.blocked ?? [],
    violations: c.violations,
  };
}

/** every diagram key (harness: iterate + assert zero violations) */
export function diagramKeys(): string[] {
  const keys: string[] = [];
  for (const page of Object.values(PIECE_PAGES)) for (const d of page.diagrams) keys.push(d.key);
  for (const page of RULES_PAGES) for (const d of page.diagrams) keys.push(d.key);
  return keys;
}

// ---------------------------------------------------------------------------
// diagram painting (cached to offscreen canvases — static content)
// ---------------------------------------------------------------------------

function paintDiagramInto(
  ctx: CanvasRenderingContext2D,
  spec: DiagramSpec,
  w: number,
  h: number,
): void {
  const [x0, y0, x1, y1] = spec.zone;
  const cols = x1 - x0;
  const rows = y1 - y0;
  const cell = Math.min(w / (cols + 1.15), h / (rows + 1.15));
  const gw = cols * cell;
  const gh = rows * cell;
  const ox = (w - gw) / 2;
  const oy = (h - gh) / 2;
  const px = (x: number): number => ox + (x - x0) * cell;
  const py = (y: number): number => oy + (y1 - y) * cell;
  const seed = 500 + spec.key.length * 13 + spec.key.charCodeAt(0);

  // parchment ground
  silkPanel(ctx, { x: 0, y: 0, w, h }, { seed, alpha: 0.95, weave: 0.35, rag: 2, dark: true });

  const spansRiver = y0 <= 4 && y1 >= 5;
  ctx.save();
  ctx.strokeStyle = css(INK, 0.55);
  ctx.lineWidth = Math.max(1, cell * 0.028);
  // horizontals
  for (let y = y0; y <= y1; y++) {
    ctx.beginPath();
    ctx.moveTo(px(x0), py(y));
    ctx.lineTo(px(x1), py(y));
    ctx.stroke();
  }
  // verticals — interior files break at the river, edge files continue
  for (let x = x0; x <= x1; x++) {
    const edge = x === 0 || x === 8;
    if (spansRiver && !edge) {
      ctx.beginPath();
      ctx.moveTo(px(x), py(y1));
      ctx.lineTo(px(x), py(5));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px(x), py(4));
      ctx.lineTo(px(x), py(y0));
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(px(x), py(y1));
      ctx.lineTo(px(x), py(y0));
      ctx.stroke();
    }
  }
  // palace diagonals (whichever palaces the zone contains)
  const palace = (yl: number, yh: number): void => {
    if (x0 > 3 || x1 < 5 || y0 > yl || y1 < yh) return;
    ctx.beginPath();
    ctx.moveTo(px(3), py(yl));
    ctx.lineTo(px(5), py(yh));
    ctx.moveTo(px(5), py(yl));
    ctx.lineTo(px(3), py(yh));
    ctx.stroke();
  };
  palace(0, 2);
  palace(7, 9);
  ctx.restore();

  // river inscription on wide zones
  if (spansRiver && cols >= 6) {
    const ry = (py(5) + py(4)) / 2;
    const gs = cell * 0.52;
    kaiText(ctx, '楚河', px(x0 + 1) - gs, ry - gs / 2, gs, css(INK, 0.42), {
      jitterSeed: seed + 1,
      gap: gs * 0.12,
    });
    kaiText(ctx, '漢界', px(x1 - 2) - gs * 0.2, ry - gs / 2, gs, css(INK, 0.42), {
      jitterSeed: seed + 2,
      gap: gs * 0.12,
    });
  }

  // pieces
  const pieces = parseFen(spec.fen).pieces;
  const focus = spec.focus;
  for (const p of pieces) {
    if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
    const cx = px(p.x);
    const cy = py(p.y);
    const r = cell * 0.38;
    const red = p.side === RED;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = red ? css(CINNABAR, 0.96) : css(INK, 0.94);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.strokeStyle = red ? css(CRIMSON_DEEP, 0.9) : css(0x000000, 0.6);
    ctx.stroke();
    const ch = PIECE_CHARS[p.type][p.side];
    const gs = r * 1.42;
    kaiText(ctx, ch, cx, cy - gs / 2, gs, red ? css(SHELL_WHITE, 0.97) : css(SILK, 0.95), {
      align: 'center',
      jitterSeed: seed + p.x * 7 + p.y,
      jitter: 0.4,
      weight: 600,
    });
    if (focus && p.x === focus[0] && p.y === focus[1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.22, 0, Math.PI * 2);
      ctx.strokeStyle = css(GOLD_BRIGHT, 0.95);
      ctx.lineWidth = Math.max(1.2, r * 0.12);
      ctx.stroke();
    }
  }

  // gold ring highlights (the cannon screen, the horse leg blocker …)
  for (const [rx, ry] of spec.ring ?? []) {
    if (rx < x0 || rx > x1 || ry < y0 || ry > y1) continue;
    ctx.beginPath();
    ctx.arc(px(rx), py(ry), cell * 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = css(GOLD, 0.8);
    ctx.setLineDash([cell * 0.12, cell * 0.09]);
    ctx.lineWidth = Math.max(1.2, cell * 0.05);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // annotation arrows
  for (const a of spec.arrows ?? []) {
    const ax = px(a.from[0]);
    const ay = py(a.from[1]);
    const bx = px(a.to[0]);
    const by = py(a.to[1]);
    const col = a.gold ? css(GOLD_DEEP, 0.92) : css(INK, 0.6);
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const bow = Math.min(cell * 0.55, len * 0.16);
    const mx = (ax + bx) / 2 + nx * bow;
    const my = (ay + by) / 2 + ny * bow;
    const wd = Math.max(1.6, cell * 0.085);
    inkStroke(
      ctx,
      [
        [ax, ay],
        [mx, my],
        [bx, by],
      ],
      wd,
      col,
      seed + a.from[0] * 3 + a.to[1],
      0.8,
    );
    // arrowhead flicks
    const tdx = bx - mx;
    const tdy = by - my;
    const tl = Math.hypot(tdx, tdy) || 1;
    const ux = tdx / tl;
    const uy = tdy / tl;
    const hs = cell * 0.32;
    for (const s of [-1, 1]) {
      const sx2 = -uy * s;
      const sy2 = ux * s;
      inkStroke(
        ctx,
        [
          [bx - ux * hs + sx2 * hs * 0.62, by - uy * hs + sy2 * hs * 0.62],
          [bx, by],
        ],
        wd * 0.9,
        col,
        seed + s + 5,
        0.5,
      );
    }
  }

  // engine-derived marks
  const computed = computeDiagram(spec);
  for (const mv of computed.legal) {
    if (mv.x < x0 || mv.x > x1 || mv.y < y0 || mv.y > y1) continue;
    const cx = px(mv.x);
    const cy = py(mv.y);
    if (mv.capture) {
      // corner ticks around the victim (board capture language)
      const t = cell * 0.3;
      const g = cell * 0.14;
      ctx.strokeStyle = css(GOLD_BRIGHT, 0.95);
      ctx.lineWidth = Math.max(1.4, cell * 0.06);
      for (const [sx2, sy2] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(cx + sx2 * (t + g), cy + sy2 * t);
        ctx.lineTo(cx + sx2 * (t + g), cy + sy2 * (t + g));
        ctx.lineTo(cx + sx2 * t, cy + sy2 * (t + g));
        ctx.stroke();
      }
    } else {
      // pressed-gold dot
      const r = cell * 0.13;
      const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.2, cx, cy, r);
      grad.addColorStop(0, css(GOLD_BRIGHT, 0.98));
      grad.addColorStop(1, css(GOLD_DEEP, 0.92));
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = css(GOLD_DEEP, 0.6);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  // forbidden marks (verified against the engine in computeDiagram)
  for (const [bx, by] of spec.blocked ?? []) {
    if (bx < x0 || bx > x1 || by < y0 || by > y1) continue;
    const cx = px(bx);
    const cy = py(by);
    const t = cell * 0.16;
    ctx.strokeStyle = css(CHECK_PULSE, 0.75);
    ctx.lineWidth = Math.max(1.6, cell * 0.07);
    ctx.beginPath();
    ctx.moveTo(cx - t, cy - t);
    ctx.lineTo(cx + t, cy + t);
    ctx.moveTo(cx + t, cy - t);
    ctx.lineTo(cx - t, cy + t);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// renderer
// ---------------------------------------------------------------------------

export class CodexRenderer {
  private diagramCanvas = new Map<string, HTMLCanvasElement>();
  private wrapCache = new Map<string, string[]>();
  /** static-chrome caches — the HUD repaints every frame, so everything
   *  that does not depend on hover/pressed state is rendered once per
   *  (state, size) into an offscreen canvas (perf: the full-screen silk
   *  weave alone costs several ms per frame when painted live) */
  private chromeCache: { canvas: HTMLCanvasElement; key: string } | null = null;
  private panelCache: { canvas: HTMLCanvasElement; key: string } | null = null;
  private rulesCache: { canvas: HTMLCanvasElement; key: string } | null = null;
  /** painted height of the cached piece panel (portrait scroll extent) */
  private panelContentH = 0;

  /**
   * Language switched (ui:lang): drop every text-bearing cache. The cache
   * keys also carry getLang(), so this is hygiene (memory + wrap entries of
   * the departed language), not correctness — but both layers are kept so
   * a future cache can't silently forget the lang key.
   */
  invalidate(): void {
    this.wrapCache.clear();
    this.chromeCache = null;
    this.panelCache = null;
    this.rulesCache = null;
  }

  private cached(
    slot: 'chromeCache' | 'panelCache' | 'rulesCache',
    key: string,
    wCss: number,
    hCss: number,
    dpr: number,
    paint: (c: CanvasRenderingContext2D) => void,
  ): HTMLCanvasElement | null {
    const hit = this[slot];
    if (hit && hit.key === key) return hit.canvas;
    const cv = hit?.canvas ?? document.createElement('canvas');
    cv.width = Math.max(1, Math.round(wCss * dpr));
    cv.height = Math.max(1, Math.round(hCss * dpr));
    const c = cv.getContext('2d');
    if (!c) return null;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, wCss, hCss);
    paint(c);
    this[slot] = { canvas: cv, key };
    return cv;
  }

  /** cached offscreen render of one diagram at the given CSS size */
  private diagram(
    ctx: CanvasRenderingContext2D,
    spec: DiagramSpec,
    r: Rect,
    dpr: number,
  ): void {
    const key = `${spec.key}|${Math.round(r.w)}x${Math.round(r.h)}|${dpr}`;
    let cv = this.diagramCanvas.get(key);
    if (!cv) {
      cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(r.w * dpr));
      cv.height = Math.max(1, Math.round(r.h * dpr));
      const c = cv.getContext('2d');
      if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintDiagramInto(c, spec, r.w, r.h);
      // bounded cache: evict oldest entries beyond a handful
      while (this.diagramCanvas.size >= 8) {
        const first = this.diagramCanvas.keys().next().value;
        if (first === undefined) break;
        this.diagramCanvas.delete(first);
      }
      this.diagramCanvas.set(key, cv);
    }
    ctx.drawImage(cv, r.x, r.y, r.w, r.h);
  }

  private wrap(
    ctx: CanvasRenderingContext2D,
    text: string,
    font: string,
    maxW: number,
  ): string[] {
    const key = `${font}|${Math.round(maxW)}|${text}`;
    const hit = this.wrapCache.get(key);
    if (hit) return hit;
    ctx.save();
    ctx.font = font;
    const lines: string[] = [];
    if (getLang() === 'en') {
      // latin word wrap — break on spaces, never inside a word
      let line = '';
      for (const word of text.split(' ')) {
        const test = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(test).width > maxW) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
    } else {
      // CJK wrap with simple kinsoku: closing punctuation never opens a line
      const closing = new Set([...'。，、：；！？）」』】”’·']);
      let line = '';
      for (const ch of text) {
        const test = line + ch;
        if (line.length > 0 && !closing.has(ch) && ctx.measureText(test).width > maxW) {
          lines.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
    }
    ctx.restore();
    this.wrapCache.set(key, lines);
    return lines;
  }

  private copy(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    size: number,
    maxW: number,
    opts: { color?: string; lineH?: number; bullet?: boolean } = {},
  ): number {
    const font = `${size.toFixed(1)}px ${copyFont()}`;
    const lineH = opts.lineH ?? size * (getLang() === 'en' ? 1.48 : 1.62);
    const lines = this.wrap(ctx, text, font, maxW - (opts.bullet ? size * 1.1 : 0));
    ctx.save();
    ctx.font = font;
    ctx.fillStyle = opts.color ?? KIT.ink;
    ctx.textBaseline = 'top';
    let yy = y;
    for (let i = 0; i < lines.length; i++) {
      const indent = opts.bullet ? size * 1.1 : 0;
      if (opts.bullet && i === 0) {
        ctx.beginPath();
        ctx.arc(x + size * 0.32, yy + size * 0.52, size * 0.16, 0, Math.PI * 2);
        const g = ctx.createRadialGradient(
          x + size * 0.28,
          yy + size * 0.48,
          size * 0.04,
          x + size * 0.32,
          yy + size * 0.52,
          size * 0.16,
        );
        g.addColorStop(0, css(GOLD_BRIGHT, 0.95));
        g.addColorStop(1, css(GOLD_DEEP, 0.9));
        ctx.fillStyle = g;
        ctx.fill();
        ctx.fillStyle = opts.color ?? KIT.ink;
      }
      ctx.fillText(lines[i], x + indent, yy);
      yy += lineH;
    }
    ctx.restore();
    return yy - y;
  }

  // -- codex screen ---------------------------------------------------------

  renderCodex(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    u: number,
    tab: PieceType,
    army: Side,
    env: CodexEnv,
  ): void {
    const L = codexLayout(W, H, u, !!env.portrait, env.tapMin ?? 0, env.safe ?? NO_SAFE);
    const win = L.win;
    const uu = L.compact ? Math.max(1, u) : u;

    // static chrome (cached): full-screen silk backing with the showcase
    // window punched out, window frame, title, rotate hint
    const lang = getLang();
    const chromeKey = `${lang}|${L.portrait ? 'p' : L.compact ? 'c' : 'l'}|${W}x${H}|${env.dpr}`;
    const chrome = this.cached('chromeCache', chromeKey, W, H, env.dpr, (c) => {
      silkPanel(
        c,
        { x: -6, y: -6, w: W + 12, h: H + 12 },
        { seed: 301, alpha: 0.93, weave: 0.55, rag: 0, border: false },
      );
      c.save();
      c.globalCompositeOperation = 'destination-out';
      deckledPath(c, win, 307, 3);
      c.fill();
      c.restore();
      // window mounting: double frame, ink inside gold
      c.save();
      deckledPath(c, win, 307, 3);
      c.strokeStyle = css(GOLD_DEEP, 0.75);
      c.lineWidth = 2.4 * u;
      c.stroke();
      const inset = 5 * u;
      deckledPath(
        c,
        { x: win.x + inset, y: win.y + inset, w: win.w - inset * 2, h: win.h - inset * 2 },
        309,
        1.4,
      );
      c.strokeStyle = css(INK, 0.5);
      c.lineWidth = 1.1 * u;
      c.stroke();
      c.restore();
      // title above the window — zh: Kaiti 棋子图鉴; en: serif
      // the compact landscape strip spends its top band on the tabs — the
      // title would collide, and the tab row already names the screen
      if (!L.compact || L.portrait) {
        const ts = L.portrait ? 22 * uu : 34 * u;
        const titleX = L.portrait ? W / 2 - 14 * uu : win.x + win.w / 2;
        const title = czh('codex.title');
        if (lang === 'en') {
          latinText(c, title, titleX, L.portrait ? L.titleY : 28 * u, L.portrait ? 20 * uu : 30 * u, {
            color: css(GOLD_DEEP, 0.95),
            weight: 600,
            align: 'center',
            tracking: L.portrait ? 1.2 : 2.2 * u,
          });
        } else {
          kaiText(c, title, titleX, L.titleY, ts, css(GOLD_DEEP, 0.95), {
            align: 'center',
            jitterSeed: 311,
            gap: ts * 0.12,
          });
        }
      }
      // rotate/zoom hint under the army stamps (landscape only — portrait
      // spends every pixel below the window on the piece text)
      if (!L.compact) {
        c.save();
        c.font = `${(13 * u).toFixed(1)}px ${copyFont()}`;
        c.fillStyle = css(INK, 0.55);
        c.textAlign = 'center';
        c.textBaseline = 'top';
        c.fillText(
          czh('codex.hint.rotate'),
          win.x + win.w / 2,
          win.y + win.h + 12 * u + 44 * u + 16 * u,
        );
        c.restore();
      }
    });
    if (chrome) ctx.drawImage(chrome, 0, 0, W, H);

    // piece tabs — a vertical rail of two-character stamps in landscape, a
    // horizontal strip of the shown army's single character in portrait (a
    // 390px row cannot carry seven two-character stamps at finger size)
    const tabH = L.tab.h;
    if (L.compact) {
      const n = CODEX_TAB_ORDER.length;
      const strip = L.portrait ? W - L.tab.x * 2 : L.win.w;
      const gapP = Math.max(4, (strip - n * tabH) / (n - 1));
      let tx = L.tab.x;
      for (let i = 0; i < n; i++) {
        const t = CODEX_TAB_ORDER[i];
        const id = `codex-tab-${t}`;
        const active = t === tab;
        const r = sealStamp(ctx, PIECE_CHARS[t][army], tx, L.tab.y, tabH, {
          seed: 320 + i,
          mode: active ? 'yin' : 'yang',
          glow: active ? 0.7 : env.pressed === id ? 0.5 : 0,
          pressed: env.pressed === id,
          alpha: active ? 0.98 : 0.8,
        });
        if (lang === 'en') {
          latinText(ctx, czh(PIECE_PAGES[t].nameKey), r.x + r.w / 2, r.y + r.h + 2, 8.5 * uu, {
            color: active ? css(GOLD_DEEP, 0.95) : css(INK, 0.62),
            weight: active ? 600 : 400,
            align: 'center',
          });
        }
        env.addButton(id, { x: r.x - 2, y: r.y - 4, w: r.w + 4, h: r.h + 10 });
        tx += tabH + gapP;
      }
    } else {
      const tabRectH = tabH * (0.52 * 2 + 0.42);
      const gap = lang === 'en' ? 19 * u : 12 * u;
      let ty = Math.max(84 * u, (H - CODEX_TAB_ORDER.length * (tabRectH + gap)) / 2);
      for (let i = 0; i < CODEX_TAB_ORDER.length; i++) {
        const t = CODEX_TAB_ORDER[i];
        const id = `codex-tab-${t}`;
        const chars = PIECE_CHARS[t][0] + PIECE_CHARS[t][1];
        const active = t === tab;
        const r = sealStamp(ctx, chars, L.tab.x, ty, tabH, {
          seed: 320 + i,
          vertical: true,
          mode: active ? 'yin' : 'yang',
          glow: active ? 0.7 : env.hover === id ? 0.5 : 0,
          lift: env.hover === id && env.pressed !== id,
          pressed: env.pressed === id,
          alpha: active ? 0.98 : 0.82,
        });
        if (lang === 'en') {
          latinText(ctx, czh(PIECE_PAGES[t].nameKey), r.x + r.w / 2, r.y + r.h + 3 * u, 9.5 * u, {
            color: active ? css(GOLD_DEEP, 0.95) : css(INK, 0.62),
            weight: active ? 600 : 400,
            align: 'center',
          });
        }
        env.addButton(id, { x: r.x - 4, y: r.y - 4, w: r.w + 8, h: r.h + 8 });
        ty += tabRectH + gap;
      }
    }

    // army stamps under the window
    const asz = L.army.size;
    const agap = L.compact ? 26 : 22 * u;
    let ax = win.x + win.w / 2 - asz - agap / 2;
    const ay = L.compact ? L.army.y : win.y + win.h + 12 * u;
    for (const a of CODEX_ARMIES) {
      const id = a.side === RED ? 'codex-army-han' : 'codex-army-chu';
      const active = a.side === army;
      const r = sealStamp(ctx, a.stamp, ax, ay, asz, {
        seed: 340 + a.side,
        mode: a.side === RED ? 'yin' : 'yang',
        charColor: a.side === RED ? undefined : css(INK, 0.95),
        glow: active ? 0.85 : env.hover === id ? 0.5 : 0,
        glowColor: css(GOLD, 0.8),
        lift: env.hover === id && env.pressed !== id,
        pressed: env.pressed === id,
        alpha: active ? 1 : 0.45,
      });
      // unmistakable selection mark: pressed-gold bar under the active army
      // (both stamps keep their identity mode — yin 漢 / yang 楚 — so glow
      // alone cannot carry the state)
      if (active) {
        inkStroke(
          ctx,
          [
            [r.x + 4 * u, r.y + r.h + 6 * u],
            [r.x + r.w - 4 * u, r.y + r.h + 6 * u],
          ],
          3.2 * u,
          css(GOLD, 0.95),
          343 + a.side,
          0.7,
        );
      }
      env.addButton(id, { x: r.x - 4, y: r.y - 4, w: r.w + 8, h: r.h + 8 });
      ax += asz + agap;
    }

    // piece panel (cached per lang/tab/army/size — fully hover-independent).
    // Portrait paints into a TALLER offscreen than the visible panel and
    // blits a window of it: the copy, two diagrams and the tip cannot fit a
    // phone's remaining height, so the panel scrolls under the finger.
    const pr = L.panel;
    const overscroll = L.compact ? 2.4 : 1;
    // a handheld caps the cache at 2× device pixels — a 3× tall panel canvas
    // costs more memory than the sharpness is worth on a phone
    const pdpr = L.compact ? Math.min(env.dpr, 2) : env.dpr;
    const panel = this.cached(
      'panelCache',
      `${lang}|${tab}|${army}|${L.portrait ? 'p' : L.compact ? 'c' : 'l'}|${Math.round(pr.w)}x${Math.round(pr.h)}|${pdpr}`,
      pr.w,
      pr.h * overscroll,
      pdpr,
      (c) => {
        this.panelContentH = this.renderPiecePanel(
          c,
          { x: 0, y: 0, w: pr.w, h: pr.h * overscroll },
          u,
          tab,
          army,
          env,
          L,
        );
      },
    );
    const maxScroll = Math.max(0, this.panelContentH - pr.h);
    env.setPanelScrollMax?.(maxScroll);
    const scroll = Math.max(0, Math.min(maxScroll, env.panelScroll ?? 0));
    if (panel) {
      ctx.drawImage(
        panel,
        0,
        scroll * pdpr,
        panel.width,
        Math.min(panel.height - scroll * pdpr, pr.h * pdpr),
        pr.x,
        pr.y,
        pr.w,
        pr.h,
      );
      if (maxScroll > 1) {
        // parchment fades where the copy runs under the panel edge, so a
        // scrolled page reads as a scroll and not as a clipped panel
        const fade = 16;
        if (scroll > 1) {
          const g = ctx.createLinearGradient(0, pr.y, 0, pr.y + fade);
          g.addColorStop(0, css(SILK, 0.95));
          g.addColorStop(1, css(SILK, 0));
          ctx.fillStyle = g;
          ctx.fillRect(pr.x, pr.y, pr.w, fade);
        }
        if (scroll < maxScroll - 1) {
          const g = ctx.createLinearGradient(0, pr.y + pr.h - fade, 0, pr.y + pr.h);
          g.addColorStop(0, css(SILK, 0));
          g.addColorStop(1, css(SILK, 0.95));
          ctx.fillStyle = g;
          ctx.fillRect(pr.x, pr.y + pr.h - fade, pr.w, fade);
        }
        // scroll cue: a gold thread down the panel's right margin
        const trackH = pr.h - 20;
        const thumb = Math.max(24, (trackH * pr.h) / this.panelContentH);
        const ty2 = pr.y + 10 + ((trackH - thumb) * scroll) / maxScroll;
        ctx.fillStyle = css(INK, 0.16);
        ctx.fillRect(pr.x + pr.w - 5, pr.y + 10, 2.5, trackH);
        ctx.fillStyle = css(GOLD_DEEP, 0.8);
        ctx.fillRect(pr.x + pr.w - 5, ty2, 2.5, thumb);
      }
    }

    // exit cross (top-right, review-strip language)
    this.exitCross(ctx, L.exit.x, L.exit.y, u, 'codex-exit', env);
  }

  /** the codex text panel rect (integration: routing scroll drags) */
  panelRect(W: number, H: number, u: number, env: CodexEnv): Rect {
    return codexLayout(W, H, u, !!env.portrait, env.tapMin ?? 0, env.safe ?? NO_SAFE).panel;
  }

  /** paints the piece page; returns the content height (portrait scrolling) */
  private renderPiecePanel(
    ctx: CanvasRenderingContext2D,
    r: Rect,
    u0: number,
    tab: PieceType,
    army: Side,
    env: CodexEnv,
    L?: CodexLayout,
  ): number {
    // READABILITY FLOOR: `u` shrinks with the viewport, but body copy on a
    // phone must not shrink with it — 15u at u=0.62 is a 9px teaching
    // sentence. A handheld pins the panel's own scale near 1 and scrolls
    // instead of shrinking (portrait has the full width; the narrower
    // landscape column takes a slightly smaller floor).
    const u = L?.portrait ? Math.max(u0, 0.95) : L?.compact ? Math.max(u0, 0.86) : u0;
    const page = PIECE_PAGES[tab];
    silkPanel(ctx, r, { seed: 350 + tab, alpha: 0.94, weave: 0.7, rag: 3.4 });
    const pad = 26 * u;
    const x = r.x + pad;
    const wAvail = r.w - pad * 2;
    let y = r.y + 22 * u;

    // headline: active army char large, twin char small, pinyin beneath.
    // EN adds the English piece name beside the hanzi (which stays as the
    // display accent) and the army it belongs to.
    const big = 62 * u;
    const small = 30 * u;
    const chActive = PIECE_CHARS[tab][army];
    const chOther = PIECE_CHARS[tab][(1 - army) as Side];
    kaiText(ctx, chActive, x, y, big, army === RED ? css(CINNABAR, 0.97) : css(INK, 0.95), {
      jitterSeed: 360 + tab,
      outline: big * 0.012,
    });
    kaiText(ctx, chOther, x + big + 14 * u, y + big - small - 4 * u, small, css(INK, 0.45), {
      jitterSeed: 361 + tab,
    });
    if (getLang() === 'en') {
      latinText(ctx, czh(page.nameKey), x + big + 14 * u, y + 2 * u, 24 * u, {
        color: css(INK, 0.92),
        weight: 600,
      });
      latinText(ctx, czh(page.pinyinKey), x + big + 14 * u + small + 10 * u, y + big - small + 4 * u, 13 * u, {
        color: css(GOLD_DEEP, 0.9),
        italic: true,
      });
    } else {
      ctx.save();
      ctx.font = `${(14 * u).toFixed(1)}px ${copyFont()}`;
      ctx.fillStyle = css(GOLD_DEEP, 0.9);
      ctx.textBaseline = 'top';
      ctx.fillText(czh(page.pinyinKey), x + big + 14 * u, y + 6 * u);
      ctx.restore();
    }
    y += big + 10 * u;
    y += this.copy(ctx, czh(page.roleKey), x, y, 15 * u, wAvail, {
      color: css(OCHRE, 0.95),
    });
    y += 4 * u;
    inkStroke(ctx, [[x, y], [r.x + r.w - pad, y]], 1.2 * u, css(INK, 0.35), 370 + tab, 0.8);
    y += 12 * u;

    // movement copy
    for (const key of page.moveKeys) {
      y += this.copy(ctx, czh(key), x, y, 15.5 * u, wAvail, { bullet: true });
      y += 3 * u;
    }
    y += 8 * u;

    // diagrams — one wide or two side by side
    const dCount = page.diagrams.length;
    const dGap = 12 * u;
    const dW = dCount === 1 ? Math.min(wAvail, 288 * u) : (wAvail - dGap) / 2;
    // measure the row first so both diagrams center on one axis and both
    // captions land on one shared baseline
    let maxDH = 0;
    const heights: number[] = [];
    for (const spec of page.diagrams) {
      const [x0, y0, x1, y1] = spec.zone;
      const aspect = (y1 - y0 + 1.15) / (x1 - x0 + 1.15);
      const dH = Math.min(dW * aspect, 236 * u);
      heights.push(dH);
      maxDH = Math.max(maxDH, dH);
    }
    // captions wrap INSIDE their diagram's width (EN captions run long;
    // clipped or colliding teaching captions are a hard fail)
    const capSize = 11.5 * u;
    const capFont = `${capSize.toFixed(1)}px ${copyFont()}`;
    const capLineH = capSize * 1.35;
    let maxCapLines = 0;
    for (let i = 0; i < dCount; i++) {
      const spec = page.diagrams[i];
      const dH = heights[i];
      const dx = dCount === 1 ? x + (wAvail - dW) / 2 : x + i * (dW + dGap);
      const dRect: Rect = { x: dx, y: y + (maxDH - dH) / 2, w: dW, h: dH };
      this.diagram(ctx, spec, dRect, env.dpr);
      if (spec.captionKey) {
        const lines = this.wrap(ctx, czh(spec.captionKey), capFont, dW - 6 * u);
        maxCapLines = Math.max(maxCapLines, lines.length);
        ctx.save();
        ctx.font = capFont;
        ctx.fillStyle = css(INK, 0.6);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        let cy = y + maxDH + 4 * u;
        for (const line of lines) {
          ctx.fillText(line, dx + dW / 2, cy);
          cy += capLineH;
        }
        ctx.restore();
      }
    }
    y += maxDH + 8 * u + maxCapLines * capLineH + 12 * u;

    // flavor + tip
    y += this.copy(ctx, czh(page.flavorKey), x, y, 14 * u, wAvail, {
      color: css(INK, 0.62),
    });
    y += 10 * u;
    y += this.copy(ctx, czh(page.tipKey), x, y, 14.5 * u, wAvail, {
      color: css(CRIMSON_DEEP, 0.88),
      bullet: true,
    });
    return y - r.y + 18 * u;
  }

  // -- rules screen ---------------------------------------------------------

  renderRules(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    u: number,
    pageIdx: number,
    env: CodexEnv,
  ): void {
    const pi = Math.max(0, Math.min(RULES_PAGES.length - 1, pageIdx));
    const portrait = !!env.portrait;
    const safe = env.safe ?? NO_SAFE;
    // a short landscape phone gets the same treatment as portrait: the page
    // takes the whole viewport so the copy can keep a readable size
    const compact = portrait || (!!env.tapMin && H < 560);

    // dim the stage (live — cheap flat fill)
    ctx.fillStyle = css(INK, 0.32);
    ctx.fillRect(0, 0, W, H);

    // portrait takes nearly the whole screen: at 390px a centred 920u page
    // would leave the diagram and the bullets fighting over ~90px each
    const pw = compact
      ? W - 16 - safe.left - safe.right
      : Math.min(920 * u, W - 70 * u);
    const ph = compact
      ? H - 16 - safe.top - safe.bottom
      : Math.min(660 * u, H - 90 * u);
    const px = (W - pw) / 2;
    const py = compact ? safe.top + 8 : (H - ph) / 2 - 8 * u;

    // the whole page is static per (page, size) — cached; only the pager
    // arrows and the exit cross react to hover and stay live
    const pageCv = this.cached(
      'rulesCache',
      `${getLang()}|${pi}|${portrait ? 'p' : compact ? 'c' : 'l'}|${Math.round(pw)}x${Math.round(ph)}|${env.dpr}`,
      pw,
      ph,
      env.dpr,
      (c) => this.paintRulesPage(c, pw, ph, u, pi, env.dpr, portrait, compact),
    );
    if (pageCv) ctx.drawImage(pageCv, px, py, pw, ph);

    const uu = compact ? Math.max(1, u) : u;
    const cy = py + ph - (compact ? 40 * uu : 46 * u);
    const asz = compact ? Math.max(26, 28 * uu) : 30 * u;
    // finger-sized hit boxes; the painted arrow keeps its drawn size
    const tr = Math.max(asz, (env.tapMin ?? 0) / 2);
    const spread = compact ? Math.min(pw / 2 - tr - 8, 118 * uu) : 130 * u;
    if (pi > 0) {
      const id = 'rules-prev';
      inkArrow(ctx, px + pw / 2 - spread, cy, asz * (env.hover === id ? 1.14 : 1), -1, env.hover === id ? css(CINNABAR, 0.95) : KIT.ink, 430);
      env.addButton(id, { x: px + pw / 2 - spread - tr, y: cy - tr, w: tr * 2, h: tr * 2 });
    }
    if (pi < RULES_PAGES.length - 1) {
      const id = 'rules-next';
      inkArrow(ctx, px + pw / 2 + spread, cy, asz * (env.hover === id ? 1.14 : 1), 1, env.hover === id ? css(CINNABAR, 0.95) : KIT.ink, 431);
      env.addButton(id, { x: px + pw / 2 + spread - tr, y: cy - tr, w: tr * 2, h: tr * 2 });
    }
    this.exitCross(ctx, px + pw - 26 * uu, py + 26 * uu, uu, 'rules-exit', env);
  }

  /** static page content, painted at panel-local coordinates */
  private paintRulesPage(
    ctx: CanvasRenderingContext2D,
    pw: number,
    ph: number,
    u0: number,
    pageIdx: number,
    dpr: number,
    portrait = false,
    compact = portrait,
  ): void {
    // same readability floor as the piece panel: rules copy is the one thing
    // a beginner must be able to read on a phone
    const u = portrait ? Math.max(u0, 0.95) : compact ? Math.max(u0, 0.82) : u0;
    if (portrait) {
      this.paintRulesPagePortrait(ctx, pw, ph, u, pageIdx, dpr);
      return;
    }
    const page = RULES_PAGES[pageIdx];
    silkPanel(ctx, { x: 0, y: 0, w: pw, h: ph }, { seed: 400 + pageIdx, alpha: 0.97, weave: 0.65, rag: 4 });

    // heading: 棋规 seal (glyph ART in both languages) + title copy + gold rule
    const hs = 40 * u;
    sealStamp(ctx, czhArt('rules.button'), 30 * u, 22 * u, hs, {
      seed: 410,
      alpha: 0.95,
    });
    ctx.save();
    ctx.font = `600 ${(27 * u).toFixed(1)}px ${copyFont()}`;
    ctx.fillStyle = KIT.ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(czh(page.titleKey), 30 * u + hs * 1.46 + 18 * u, 22 * u + hs / 2);
    ctx.restore();
    inkStroke(
      ctx,
      [
        [30 * u, 22 * u + hs + 14 * u],
        [pw - 30 * u, 22 * u + hs + 14 * u],
      ],
      1.6 * u,
      css(GOLD_DEEP, 0.7),
      420 + pageIdx,
      0.8,
    );

    // body: diagram left, bullets right
    const bodyY = 22 * u + hs + 30 * u;
    const bodyH = ph - bodyY - 92 * u;
    const spec = page.diagrams[0];
    let textX = 34 * u;
    let textW = pw - 68 * u;
    if (spec) {
      const [x0, y0, x1, y1] = spec.zone;
      const aspect = (y1 - y0 + 1.15) / (x1 - x0 + 1.15);
      let dH = bodyH - 22 * u;
      let dW = dH / aspect;
      const dMaxW = pw * 0.46;
      if (dW > dMaxW) {
        dW = dMaxW;
        dH = dW * aspect;
      }
      const dRect: Rect = { x: 34 * u, y: bodyY + (bodyH - 22 * u - dH) / 2, w: dW, h: dH };
      this.diagram(ctx, spec, dRect, dpr);
      if (spec.captionKey) {
        const capSize = 12.5 * u;
        const capFont = `${capSize.toFixed(1)}px ${copyFont()}`;
        const lines = this.wrap(ctx, czh(spec.captionKey), capFont, dW + 24 * u);
        ctx.save();
        ctx.font = capFont;
        ctx.fillStyle = css(INK, 0.6);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        let capY = dRect.y + dH + 6 * u;
        for (const line of lines) {
          ctx.fillText(line, dRect.x + dW / 2, capY);
          capY += capSize * 1.35;
        }
        ctx.restore();
      }
      textX = 34 * u + dW + 30 * u;
      textW = pw - textX - 34 * u;
    }
    let yy = bodyY + 8 * u;
    for (const key of page.bodyKeys) {
      yy += this.copy(ctx, czh(key), textX, yy, 16 * u, textW, { bullet: true });
      yy += 9 * u;
    }

    // pips + counter (static)
    const cy = ph - 46 * u;
    const pipGap = 20 * u;
    let pipX = pw / 2 - ((RULES_PAGES.length - 1) * pipGap) / 2;
    for (let i = 0; i < RULES_PAGES.length; i++) {
      ctx.beginPath();
      ctx.arc(pipX, cy + 0.5 * u, (i === pageIdx ? 4.6 : 3) * u, 0, Math.PI * 2);
      ctx.fillStyle = i === pageIdx ? css(GOLD_DEEP, 0.95) : css(INK, 0.35);
      ctx.fill();
      pipX += pipGap;
    }
    const counter = String(pageIdx + 1);
    const cs = 15 * u;
    if (getLang() === 'en') {
      // latin digits in the serif register (seal digits are the zh voice)
      latinText(ctx, `${counter} / ${RULES_PAGES.length}`, pw / 2, cy - 33 * u, cs, {
        color: KIT.inkSoft,
        align: 'center',
      });
    } else {
      // latin serif digits over the painted slash (digits = latin voice)
      const cw = latinText(ctx, counter, pw / 2 - 24 * u, cy - 34 * u, cs, {
        color: KIT.inkSoft,
      });
      inkStroke(
        ctx,
        [
          [pw / 2 - 24 * u + cw + 4 * u, cy - 34 * u + cs],
          [pw / 2 - 24 * u + cw + 12 * u, cy - 34 * u],
        ],
        1.6 * u,
        KIT.inkSoft,
        441,
        0.6,
      );
      latinText(ctx, String(RULES_PAGES.length), pw / 2 - 24 * u + cw + 17 * u, cy - 34 * u, cs, {
        color: css(INK, 0.5),
      });
    }
  }

  /**
   * Portrait rules page: the two-column (diagram | bullets) body cannot
   * survive a 390px width — the text column would be ~90px. It stacks
   * instead: heading, diagram sized from whatever the bullets leave over,
   * then the bullets, with the pips and pager beneath.
   */
  private paintRulesPagePortrait(
    ctx: CanvasRenderingContext2D,
    pw: number,
    ph: number,
    u: number,
    pageIdx: number,
    dpr: number,
  ): void {
    const page = RULES_PAGES[pageIdx];
    silkPanel(ctx, { x: 0, y: 0, w: pw, h: ph }, { seed: 400 + pageIdx, alpha: 0.97, weave: 0.65, rag: 4 });
    const pad = 16 * u;
    const hs = 34 * u;
    sealStamp(ctx, czhArt('rules.button'), pad, 14 * u, hs, { seed: 410, alpha: 0.95 });
    ctx.save();
    ctx.font = `600 ${(21 * u).toFixed(1)}px ${copyFont()}`;
    ctx.fillStyle = KIT.ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(czh(page.titleKey), pad + hs * 1.46 + 12 * u, 14 * u + hs / 2);
    ctx.restore();
    const ruleY = 14 * u + hs + 12 * u;
    inkStroke(ctx, [[pad, ruleY], [pw - pad, ruleY]], 1.6 * u, css(GOLD_DEEP, 0.7), 420 + pageIdx, 0.8);

    // measure the bullets first — the diagram takes whatever is left
    const bodySize = 15.5 * u;
    const lineH = bodySize * (getLang() === 'en' ? 1.48 : 1.62);
    const textW = pw - pad * 2;
    let bulletsH = 0;
    for (const key of page.bodyKeys) {
      const lines = this.wrap(ctx, czh(key), `${bodySize.toFixed(1)}px ${copyFont()}`, textW - bodySize * 1.1);
      bulletsH += lines.length * lineH + 8 * u;
    }
    const bodyTop = ruleY + 12 * u;
    const pagerH = 62 * u;
    const avail = ph - bodyTop - pagerH - bulletsH;
    const spec = page.diagrams[0];
    let y = bodyTop;
    if (spec && avail > 90) {
      const [x0, y0, x1, y1] = spec.zone;
      const aspect = (y1 - y0 + 1.15) / (x1 - x0 + 1.15);
      const capSize = 12 * u;
      // the teaching diagram takes every pixel the copy does not need
      let dH = Math.min(avail - capSize * 2.8, 360 * u);
      let dW = dH / aspect;
      if (dW > textW) {
        dW = textW;
        dH = dW * aspect;
      }
      const dRect: Rect = { x: (pw - dW) / 2, y, w: dW, h: dH };
      this.diagram(ctx, spec, dRect, dpr);
      y += dH + 5 * u;
      if (spec.captionKey) {
        const capFont = `${capSize.toFixed(1)}px ${copyFont()}`;
        const lines = this.wrap(ctx, czh(spec.captionKey), capFont, textW);
        ctx.save();
        ctx.font = capFont;
        ctx.fillStyle = css(INK, 0.6);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (const line of lines) {
          ctx.fillText(line, pw / 2, y);
          y += capSize * 1.35;
        }
        ctx.restore();
      }
      y += 8 * u;
    }
    for (const key of page.bodyKeys) {
      y += this.copy(ctx, czh(key), pad, y, bodySize, textW, { bullet: true });
      y += 8 * u;
    }

    // pips + counter
    const cy = ph - 30 * u;
    const pipGap = 18 * u;
    let pipX = pw / 2 - ((RULES_PAGES.length - 1) * pipGap) / 2;
    for (let i = 0; i < RULES_PAGES.length; i++) {
      ctx.beginPath();
      ctx.arc(pipX, cy, (i === pageIdx ? 4.6 : 3) * u, 0, Math.PI * 2);
      ctx.fillStyle = i === pageIdx ? css(GOLD_DEEP, 0.95) : css(INK, 0.35);
      ctx.fill();
      pipX += pipGap;
    }
    latinText(ctx, `${pageIdx + 1} / ${RULES_PAGES.length}`, pw / 2, cy - 22 * u, 13 * u, {
      color: KIT.inkSoft,
      align: 'center',
    });
  }

  private exitCross(
    ctx: CanvasRenderingContext2D,
    ex: number,
    ey: number,
    u: number,
    id: string,
    env: CodexEnv,
  ): void {
    const hov = env.hover === id;
    const col = hov ? css(CINNABAR, 0.95) : KIT.inkSoft;
    inkStroke(ctx, [[ex - 10 * u, ey - 10 * u], [ex + 10 * u, ey + 10 * u]], 3 * u, col, 450, 0.8);
    inkStroke(ctx, [[ex + 10 * u, ey - 10 * u], [ex - 10 * u, ey + 10 * u]], 3 * u, col, 451, 0.8);
    const tr = Math.max(22 * u, (env.tapMin ?? 0) / 2);
    env.addButton(id, { x: ex - tr, y: ey - tr, w: tr * 2, h: tr * 2 });
  }
}
