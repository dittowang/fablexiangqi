/**
 * Hud — the painted interface. Canvas-2D over the 3D frame, entirely in
 * the gongbi language: aged silk panels, seal stamps, hand-pressed glyphs,
 * ink and gold. Snapshot-driven: bus events mutate a state snapshot, and
 * update(dt) repaints from it.
 *
 * Panels:
 *  RIGHT       vertical 棋谱 move scroll (columns top→bottom, right→left)
 *  LEFT-TOP    difficulty seal + 漢/楚 turn stamps + thinking spinner
 *  LEFT-MID    evaluation silk strip (ink bleeds toward the losing side)
 *  LEFT-LOW    seal-stamp buttons 悔棋|提示|复盘|新局|音 docked under the
 *              eval strip — the bottom-center is reserved for the near rank
 *              of pieces (low/endgame cameras frame the player's general there)
 *  TOP CENTER  跳过 hint during the intro
 *  plus start menu, end panel, review strip.
 *
 * Script-register convention (documented, intentional): everything
 * in-world or naming the period fiction — board plaques, the move record
 * notation, the faction stamps 漢/楚, result cards 勝/敗 — uses
 * traditional forms; interactive modern-UI verbs (悔棋/提示/复盘/新局)
 * use simplified. 汉 must never appear on screen alongside 漢 — sole
 * exception: the menu title 《楚汉争霸》 uses the player-chosen simplified
 * 汉, and the menu screen shows no traditional 漢 beside it.
 *
 * TYPOGRAPHY (2026-08-09): every zh interface character renders through
 * the system Kaiti path (paintKit kaiText/kaiTextV/sealStamp) — the
 * hand-authored seal-glyph register is retired for UI text after repeated
 * native-reader misread reports; correctness is guaranteed by the
 * platform font and the face is unified. Hand-authored 说文 seal forms
 * survive only as world art (river slabs, scene/board.ts).
 *
 * LANGUAGE LAYER (core/i18n): every surface renders in zh or en from
 * getLang(). EN text goes through the latin serif path (paintKit
 * latinText / sealStamp{latin}); hanzi seal stamps stay as decorative
 * accents (big 勝 over VICTORY, the 將 check stamp, difficulty seals,
 * faction stamps). The move record shows WXF notation in EN
 * (wxfLabelOfRecord). Every text cache keys on getLang() AND flushes on
 * the ui:lang bus event. World-art (river slabs 楚河/漢界, banners, the
 * title plaque) stays Chinese in both languages.
 */
import { bus } from '../core/events';
import {
  BLACK,
  RED,
  type Difficulty,
  type GameResult,
  type MatchPhase,
  type RecordedMove,
  type Side,
} from '../core/types';
import {
  CHECK_PULSE,
  CINNABAR,
  GAMBOGE,
  GOLD,
  GOLD_BRIGHT,
  GOLD_DEEP,
  INK,
  INK_MID,
  INK_PALE,
  MALACHITE_DEEP,
  OCHRE,
  SHELL_WHITE,
  SILK,
  SILK_DARK,
} from '../core/palette';
import { getLang, reasonKey, t } from '../core/i18n';
import {
  KIT,
  css,
  deckledPath,
  inkArrow,
  inkStroke,
  kaiText,
  kaiTextV,
  kaiWidth,
  latinText,
  latinWidth,
  sealStamp,
  sealStampWidth,
  silkPanel,
  type Rect,
} from './paintKit';
import { CodexRenderer, codexLayout, type CodexEnv } from './codex';
import { RULES_PAGES, czhArt } from './codexContent';
import { wxfLabelOfRecord } from './wxf';
import { PieceType } from '../core/types';
import { hasHover, isCoarsePointer, isPortrait } from '../core/device';
import { TAP_MIN, safeInsets, type Insets } from './safeArea';

export type HudAction =
  | 'takeback'
  | 'hint'
  | 'review'
  | 'newgame'
  | 'sound'
  | 'skip-intro'
  | 'menu-easy'
  | 'menu-medium'
  | 'menu-hard'
  | 'menu-resume'
  | 'end-review'
  | 'end-new'
  | 'review-prev'
  | 'review-next'
  | 'review-exit'
  // codex (图鉴) + rules primer (棋规) — see codex.ts / codexContent.ts
  | 'codex-open'
  | 'codex-open-play'
  | 'codex-exit'
  | 'codex-army-han'
  | 'codex-army-chu'
  | 'codex-tab-0'
  | 'codex-tab-1'
  | 'codex-tab-2'
  | 'codex-tab-3'
  | 'codex-tab-4'
  | 'codex-tab-5'
  | 'codex-tab-6'
  | 'rules-open'
  | 'rules-exit'
  | 'rules-prev'
  | 'rules-next'
  // language toggle (EN/中 seal — menu corner + play rail)
  | 'lang-toggle';

type HudScreen = 'menu' | 'play' | 'end' | 'review' | 'codex' | 'rules';

interface HudStateSnapshot {
  screen: HudScreen;
  hasSave: boolean;
  difficulty: Difficulty;
  sideToMove: Side;
  phase: MatchPhase;
  intro: boolean;
  thinking: boolean;
  thinkDepth: number;
  checkSide: Side | null;
  result: GameResult | null;
  moves: RecordedMove[];
  evalTarget: number;
  reviewPly: number;
  reviewRecord: RecordedMove | null;
  soundOn: boolean;
  hintFlash: number;
  /** codex screen: selected piece type tab + shown army variant */
  codexTab: PieceType;
  codexArmy: Side;
  /** rules primer page cursor */
  rulesPage: number;
}

const DIFF_CHAR: Record<Difficulty, string> = { easy: '初', medium: '中', hard: '高' };

/** the play-chrome bands the board must stay clear of, CSS px per edge */
export interface BoardReserve {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_RESERVE: BoardReserve = { top: 0, right: 0, bottom: 0, left: 0 };

/** one seal button in a flowed row */
interface SealDef {
  id: HudAction;
  label: string;
  latin: boolean;
}

/** resolved play-chrome band geometry (see Hud.bands) */
interface Bands {
  mode: 'rail' | 'portrait' | 'compact';
  u: number;
  topBar: Rect;
  record: Rect;
  buttonsY: number;
  buttonsH: number;
  sealH: number;
  rowX: number;
  rowW: number;
  gap: number;
  reserve: BoardReserve;
}

export class Hud {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private visible = true;
  private t = 0;
  private evalShown = 0;
  private scrollX = 0;
  private scrollTarget = 0;
  private hover: HudAction | null = null;
  private pressed: HudAction | null = null;
  private buttons: { id: HudAction; r: Rect }[] = [];
  private textCache = new Map<string, HTMLCanvasElement>();
  private scrollCache: { canvas: HTMLCanvasElement; key: string } | null = null;
  private bestLineLabels: { label: string; side: Side }[] = [];
  private analysisDone = 0;
  private analysisTotal = 0;
  private unsubs: (() => void)[] = [];
  /** records committed but still animating — pushed to the scroll at move:animEnd */
  private pendingRecords: RecordedMove[] = [];
  /** seconds since the end card was revealed (fade-in) */
  private endFade = 1;
  /** remaining seconds of the 将 check announcement stamp */
  private checkAnnounce = 0;
  /** codex/rules renderer (diagram + copy caches live inside) */
  private codex = new CodexRenderer();
  /** where the codex/rules overlay returns to on exit */
  private overlayReturn: 'menu' | 'play' = 'menu';
  /** a game:end arrived while the codex/rules overlay was open */
  private endPending = false;

  readonly state: HudStateSnapshot = {
    screen: 'play',
    hasSave: false,
    difficulty: 'medium',
    sideToMove: RED,
    phase: 'development',
    intro: false,
    thinking: false,
    thinkDepth: 0,
    checkSide: null,
    result: null,
    moves: [],
    evalTarget: 0,
    reviewPly: 0,
    reviewRecord: null,
    soundOn: true,
    hintFlash: 0,
    codexTab: PieceType.General,
    codexArmy: RED,
    rulesPage: 0,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('hud: no 2d context');
    this.ctx = ctx;
    this.resize();
    addEventListener('resize', this.resize);
    this.subscribe();
  }

  dispose(): void {
    removeEventListener('resize', this.resize);
    for (const u of this.unsubs) u();
    this.unsubs = [];
  }

  private resize = (): void => {
    this.dpr = Math.min(devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.round(innerWidth * this.dpr);
    this.canvas.height = Math.round(innerHeight * this.dpr);
    this.scrollCache = null;
  };

  private subscribe(): void {
    const s = this.state;
    const on = bus.on.bind(bus);
    this.unsubs.push(
      on('game:new', (p) => {
        s.screen = 'play';
        s.difficulty = p.difficulty;
        if (!p.resumed) s.moves = [];
        s.result = null;
        s.checkSide = null;
        s.sideToMove = RED;
        this.pendingRecords = [];
        this.checkAnnounce = 0;
        this.scrollCache = null;
      }),
      on('intro:start', () => (s.intro = true)),
      on('intro:end', () => (s.intro = false)),
      on('game:phase', (p) => (s.phase = p.phase)),
      on('game:end', (p) => {
        // store the result only; the end card is revealed via showEnd()
        // once the finale set piece has played out (integration calls it)
        s.result = p.result;
      }),
      on('move:made', (p) => {
        // notation is held back until the move's choreography resolves —
        // pushing at commit would spoil captures ~2s before contact
        s.sideToMove = (1 - p.record.side) as Side;
        this.pendingRecords.push(p.record);
      }),
      on('move:animEnd', () => {
        const rec = this.pendingRecords.shift();
        if (rec) {
          s.moves.push(rec);
          this.scrollCache = null;
        }
      }),
      on('move:undone', (p) => {
        this.pendingRecords = [];
        s.moves.splice(Math.max(0, s.moves.length - p.plies), p.plies);
        s.sideToMove = (s.moves.length % 2) as Side;
        s.checkSide = null;
        this.scrollCache = null;
      }),
      on('check', (p) => {
        // announce only fresh checks (the controller re-emits while a
        // standing check persists across state refreshes)
        if (s.checkSide !== p.side && !s.result) this.checkAnnounce = 1.6;
        s.checkSide = p.side;
      }),
      on('check:cleared', () => (s.checkSide = null)),
      on('ai:thinking', (p) => {
        s.thinking = true;
        s.thinkDepth = p.depth;
      }),
      on('ai:done', () => (s.thinking = false)),
      on('eval:update', (p) => (s.evalTarget = p.scoreCp)),
      on('hint', () => (s.hintFlash = 1.6)),
      on('review:enter', () => {
        s.screen = 'review';
        s.reviewPly = s.moves.length;
      }),
      on('review:step', (p) => {
        s.reviewPly = p.ply;
        s.reviewRecord = p.record;
      }),
      on('review:exit', () => (s.screen = s.result ? 'end' : 'play')),
      on('ui:sound', (p) => (s.soundOn = p.on)),
      on('ui:lang', () => {
        // full repaint with flushed text caches — every cache key also
        // carries getLang(), so this covers both layers of the contract
        this.scrollCache = null;
        this.textCache.clear();
        this.codex.invalidate();
      }),
    );
  }

  // -- layout --------------------------------------------------------------
  //
  // Two layouts, chosen per frame (never latched — a phone rotates mid-game):
  //
  //  LANDSCAPE/DESKTOP  the historical three-column chrome; its rails sit on
  //                     the board's empty corners on purpose, so it reserves
  //                     nothing from the camera framing.
  //  PORTRAIT           bands: a top plaque (difficulty · turn · eval strip),
  //                     a bottom move ticker and a flowed seal-button row.
  //                     Both bands are opaque, so both are reserved and the
  //                     camera fits the board into what is left.
  //
  // `u` is the paint scale. Touch targets are NOT scaled by it: on a coarse
  // pointer every interactive stamp is floored at TAP_MIN CSS px.

  private portrait = false;
  private safe: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private tapMin = 0;

  private syncLayout(): void {
    this.portrait = isPortrait();
    this.safe = safeInsets();
    this.tapMin = isCoarsePointer() ? TAP_MIN : 0;
  }

  /**
   * Where the play-chrome controls live.
   *  rail     — the historical left column (desktop): the whole stack fits
   *             under the top panel, so nothing moves.
   *  compact  — landscape handheld: touch-sized stamps are far too tall to
   *             stack in a 390px-high rail, so they flow into a bottom row
   *             while the difficulty/turn panel and eval strip keep the rail.
   *  portrait — the stacked bands.
   */
  private layoutMode(W: number, H: number, u: number): 'rail' | 'portrait' | 'compact' {
    if (this.portrait) return 'portrait';
    const gap = 12 * u;
    const en = getLang() === 'en';
    const bh = this.tap(en ? 38 * u : 44 * u);
    const stackH = bh * 6 + this.tap(30 * u) + gap * 6;
    // the rail below the difficulty/turn panel (14u top margin + 208u panel)
    const railTop = 222 * u;
    return stackH > H - railTop - 24 * u ? 'compact' : 'rail';
  }

  /** floor an interactive stamp's height at a comfortable finger target */
  private tap(h: number): number {
    return Math.max(h, this.tapMin);
  }

  private unit(W: number, H: number): number {
    return this.portrait
      ? Math.max(0.62, Math.min(W / 760, H / 1500))
      : Math.max(0.62, Math.min(W / 1500, H / 940));
  }

  /** seal-button height for the portrait control row */
  private portraitSealH(u: number): number {
    return this.tap(Math.round(42 * u));
  }

  /**
   * Pack seal labels into centred rows no wider than `maxW`. EN labels
   * measure much wider than the zh two-character stamps, so the row count is
   * derived, never assumed.
   */
  private flowSeals(
    defs: SealDef[],
    maxW: number,
    h: number,
    gap: number,
  ): { def: SealDef; w: number }[][] {
    const rows: { def: SealDef; w: number }[][] = [];
    let row: { def: SealDef; w: number }[] = [];
    let used = 0;
    for (const def of defs) {
      const w = sealStampWidth(this.ctx, def.label, h, { latin: def.latin });
      const need = row.length ? used + gap + w : w;
      if (row.length && need > maxW) {
        rows.push(row);
        row = [];
        used = 0;
      }
      row.push({ def, w });
      used = row.length === 1 ? w : used + gap + w;
    }
    if (row.length) rows.push(row);
    return rows;
  }

  /** band geometry for the touch layouts — shared by the painter and by
   *  boardReserve(), so the camera can never disagree with the paint */
  private bands(W: number, H: number): Bands {
    const u = this.unit(W, H);
    const mode = this.layoutMode(W, H, u);
    const uu = Math.max(1, u);
    const rowX = 10 + this.safe.left;
    const rowW = Math.max(120, W - 20 - this.safe.left - this.safe.right);
    const sealH = this.tap(Math.round(42 * u));
    const gap = Math.round(8 * uu);
    const rows =
      mode === 'rail' ? [] : this.flowSeals(this.playSealDefs(), rowW, sealH, gap);
    const buttonsH = rows.length ? rows.length * sealH + (rows.length - 1) * gap : 0;
    const buttonsY = H - this.safe.bottom - 10 - buttonsH;
    const topBar: Rect = {
      x: rowX,
      y: this.safe.top + 8,
      w: rowW,
      h: Math.round(34 * uu + 16 * u + 30),
    };
    const recordH = Math.round(56 * uu);
    const record: Rect = { x: rowX, y: buttonsY - 10 - recordH, w: rowW, h: recordH };
    const reserve: BoardReserve =
      mode === 'portrait'
        ? {
            top: Math.round(topBar.y + topBar.h + 8),
            bottom: Math.round(H - record.y + 8),
            left: 0,
            right: 0,
          }
        : mode === 'compact'
          ? { top: 0, bottom: Math.round(H - buttonsY + 8), left: 0, right: 0 }
          : { ...NO_RESERVE };
    return { mode, u, topBar, record, buttonsY, buttonsH, sealH, rowX, rowW, gap, reserve };
  }

  /**
   * The edges the play chrome paints over, in CSS px. Integration feeds this
   * to the camera rig so the fitted framing keeps the whole board clear of
   * the HUD. Always the PLAY reserve — opening the menu or the codex must
   * not re-frame the board underneath.
   */
  boardReserve(): BoardReserve {
    this.syncLayout();
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    if (W < 2 || H < 2) return { ...NO_RESERVE };
    return this.bands(W, H).reserve;
  }

  // -- public control ------------------------------------------------------

  setVisible(onOff: boolean): void {
    this.visible = onOff;
    if (!onOff) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  showMenu(hasSave: boolean): void {
    this.state.screen = 'menu';
    this.state.hasSave = hasSave;
  }

  /**
   * Reveal the result card. Called by integration after the finale set
   * piece (general's fall + victory ripple) completes so the modal never
   * covers it; fades in from endFade = 0.
   */
  showEnd(): void {
    if (!this.state.result || this.state.screen === 'end') return;
    // never yank the player out of the codex/rules overlay mid-read — the
    // result card lands the moment the overlay closes
    if (this.state.screen === 'codex' || this.state.screen === 'rules') {
      this.endPending = true;
      return;
    }
    this.state.screen = 'end';
    this.endFade = 0;
  }

  // -- codex (图鉴) + rules primer (棋规) overlays ---------------------------

  /** open the piece codex; `from` decides where exit returns */
  openCodex(from: 'menu' | 'play'): void {
    this.overlayReturn = from;
    this.state.screen = 'codex';
  }

  /** open the rules primer (menu entry) */
  openRules(from: 'menu' | 'play'): void {
    this.overlayReturn = from;
    this.state.rulesPage = 0;
    this.state.screen = 'rules';
  }

  /** leave codex/rules, returning to the opening screen (or a held end card) */
  closeOverlay(): void {
    if (this.state.screen !== 'codex' && this.state.screen !== 'rules') return;
    if (this.endPending && this.state.result) {
      this.endPending = false;
      this.state.screen = 'end';
      this.endFade = 0;
      return;
    }
    this.state.screen = this.overlayReturn === 'menu' ? 'menu' : 'play';
  }

  setCodexTab(tab: PieceType): void {
    this.state.codexTab = tab;
    this.resetCodexScroll();
  }

  setCodexArmy(side: Side): void {
    this.state.codexArmy = side;
    this.resetCodexScroll();
  }

  rulesStep(dir: -1 | 1): void {
    this.state.rulesPage = Math.max(
      0,
      Math.min(RULES_PAGES.length - 1, this.state.rulesPage + dir),
    );
  }

  /** harness access to the live button rects (synthetic pointer targeting) */
  buttonRects(): { id: HudAction; r: Rect }[] {
    return this.buttons.map((b) => ({ id: b.id, r: { ...b.r } }));
  }

  /** the move labels exactly as the record panel shows them (lang-aware) */
  recordLabels(): string[] {
    const en = getLang() === 'en';
    return this.state.moves.map((r) => (en ? wxfLabelOfRecord(r) : r.label));
  }

  /** best-line row for the review strip; labels are colored by mover side */
  setBestLineLabels(labels: { label: string; side: Side }[]): void {
    this.bestLineLabels = labels;
  }

  /** replace the move list wholesale (review entry after snapped replays) */
  setMoves(records: readonly RecordedMove[]): void {
    this.state.moves = [...records];
    this.pendingRecords = [];
    this.scrollCache = null;
  }

  /** review analysis progress: `done` of `total` plies annotated */
  setAnalysisProgress(done: number, total: number): void {
    this.analysisDone = done;
    this.analysisTotal = total;
    this.scrollCache = null; // quality stamps may have landed
  }

  hitTest(x: number, y: number): HudAction | null {
    for (const b of this.buttons) {
      if (x >= b.r.x && x <= b.r.x + b.r.w && y >= b.r.y && y <= b.r.y + b.r.h) return b.id;
    }
    return null;
  }

  pointerMove(x: number, y: number): void {
    // no hovering pointer → no hover state: on touch, pointermove only fires
    // during a drag, so a hover would latch onto whatever the finger last
    // crossed and stay lit forever
    this.hover = hasHover() ? this.hitTest(x, y) : null;
  }

  pointerDown(x: number, y: number): void {
    this.pressed = this.hitTest(x, y);
  }

  /** the gesture was taken away (second finger, pointercancel, capture loss) */
  pointerCancel(): void {
    this.pressed = null;
    this.hover = null;
  }

  /** returns the activated action, if press and release landed on it */
  pointerUp(x: number, y: number): HudAction | null {
    const a = this.hitTest(x, y);
    const hit = a && a === this.pressed ? a : null;
    this.pressed = null;
    return hit;
  }

  // -- frame ---------------------------------------------------------------

  update(dt: number): void {
    this.t += dt;
    const s = this.state;
    // eval spring
    const k = 1 - Math.exp(-dt * 3.2);
    this.evalShown += (s.evalTarget - this.evalShown) * k;
    this.scrollX += (this.scrollTarget - this.scrollX) * (1 - Math.exp(-dt * 6));
    if (s.hintFlash > 0) s.hintFlash = Math.max(0, s.hintFlash - dt);
    if (this.checkAnnounce > 0) this.checkAnnounce = Math.max(0, this.checkAnnounce - dt);
    if (s.screen === 'end') this.endFade = Math.min(1, this.endFade + dt);
    if (!this.visible) return;
    this.render();
  }

  private render(): void {
    const ctx = this.ctx;
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    this.buttons = [];
    this.syncLayout();
    const u = this.unit(W, H);
    const s = this.state;

    switch (s.screen) {
      case 'menu':
        this.renderMenu(W, H, u);
        break;
      case 'end':
        this.renderPlayChrome(W, H, u, false);
        this.renderEnd(W, H, u);
        break;
      case 'review':
        this.renderPlayChrome(W, H, u, false);
        this.renderReviewStrip(W, H, u);
        break;
      case 'codex':
        this.codex.renderCodex(this.ctx, W, H, u, s.codexTab, s.codexArmy, this.codexEnv());
        break;
      case 'rules':
        this.codex.renderRules(this.ctx, W, H, u, s.rulesPage, this.codexEnv());
        break;
      default:
        this.renderPlayChrome(W, H, u, true);
        break;
    }
  }

  private codexEnv(): CodexEnv {
    return {
      hover: this.hover,
      pressed: this.pressed,
      dpr: this.dpr,
      addButton: (id, r) => this.buttons.push({ id: id as HudAction, r }),
      portrait: this.portrait,
      tapMin: this.tapMin,
      safe: this.safe,
      panelScroll: this.panelScroll,
      setPanelScrollMax: (m) => {
        this.panelScrollMax = m;
        if (this.panelScroll > m) this.panelScroll = m;
      },
    };
  }

  // -- codex text panel scrolling (portrait) --------------------------------

  private panelScroll = 0;
  private panelScrollMax = 0;

  /** the codex piece-text panel rect, for routing scroll drags */
  codexPanelRect(): Rect {
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    return this.codex.panelRect(W, H, this.unit(W, H), this.codexEnv());
  }

  /** the live 3D showcase window — integration frames the unit into it */
  showcaseWindow(): Rect {
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    this.syncLayout();
    return codexLayout(W, H, this.unit(W, H), this.portrait, this.tapMin, this.safe).win;
  }

  /** drag the codex text panel (portrait); returns true if it moved */
  scrollCodexPanel(dy: number): boolean {
    if (!this.portrait || this.panelScrollMax <= 0) return false;
    const next = Math.max(0, Math.min(this.panelScrollMax, this.panelScroll - dy));
    const moved = next !== this.panelScroll;
    this.panelScroll = next;
    return moved;
  }

  /** the codex opened on a different piece: start the panel at the top */
  resetCodexScroll(): void {
    this.panelScroll = 0;
  }

  /** harness probe: portrait codex panel scroll position + extent */
  codexScroll(): { scroll: number; max: number } {
    return { scroll: this.panelScroll, max: this.panelScrollMax };
  }

  // -- play chrome ---------------------------------------------------------

  private renderPlayChrome(W: number, H: number, u: number, withButtons: boolean): void {
    const b = this.bands(W, H);
    if (b.mode === 'portrait') {
      this.renderTopBarPortrait(b.topBar, u);
      // the review strip owns the bottom band while reviewing
      if (this.state.screen !== 'review') this.renderMoveStripPortrait(b.record, u);
    } else {
      this.renderLeftPanel(W, H, u);
      // compact keeps the eval strip in the rail but stops it above the row
      this.renderEvalBar(W, H, u, b.mode === 'compact' ? b.buttonsY - 30 * u : H);
      this.renderMoveScroll(W, H, u, b.mode === 'compact' ? b.buttonsY : H);
    }
    if (withButtons) {
      if (b.mode === 'rail') this.renderButtons(W, H, u);
      else this.renderSealRow(b);
    }
    const topY = b.mode === 'portrait' ? b.topBar.y + b.topBar.h + 14 * u : 96 * u;
    if (withButtons) this.renderCheckAnnounce(W, H, u, topY);
    if (this.state.intro && withButtons) {
      this.renderSkipHint(W, H, u, b.mode === 'portrait' ? topY : 16 * u);
    }
  }

  /**
   * Portrait top plaque: difficulty seal at the left, turn stamps at the
   * right, the thinking brush between them, and the evaluation as a thin
   * horizontal ink strip along the bottom — 楚 bleeding from the left, 漢
   * from the right, reading the same direction as the river inscription on
   * the board below it.
   */
  private renderTopBarPortrait(r: Rect, u: number): void {
    const ctx = this.ctx;
    const s = this.state;
    const en = getLang() === 'en';
    silkPanel(ctx, r, { seed: 21, alpha: 0.82, weave: 0.6 });
    const pad = 10 * Math.max(1, u);
    const ss = 34 * Math.max(1, u);
    const rowY = r.y + 8;

    // difficulty
    sealStamp(ctx, DIFF_CHAR[s.difficulty], r.x + pad, rowY, ss, { seed: 41, alpha: 0.96 });
    if (en) {
      const diffKey =
        s.difficulty === 'easy' ? 'menu.easy' : s.difficulty === 'hard' ? 'menu.hard' : 'menu.medium';
      latinText(ctx, t(diffKey).toUpperCase(), r.x + pad + ss + 6, rowY + ss / 2, 9.5 * Math.max(1, u), {
        color: css(INK, 0.66),
        weight: 600,
        baseline: 'middle',
        tracking: 1.2,
      });
    }

    // turn stamps, right-aligned
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3.4);
    const checkPulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(this.t * 7));
    const glowFor = (side: Side): { glow: number; color?: string } => {
      if (s.checkSide === side) return { glow: checkPulse, color: css(CHECK_PULSE, 0.9) };
      if (s.sideToMove === side) return { glow: 0.55 + 0.35 * pulse };
      return { glow: 0 };
    };
    const bx = r.x + r.w - pad - ss * 2 - 8;
    const gr = glowFor(RED);
    sealStamp(ctx, '漢', bx, rowY, ss, {
      seed: 42,
      glow: gr.glow,
      glowColor: gr.color,
      alpha: s.sideToMove === RED ? 1 : 0.72,
    });
    const gb = glowFor(BLACK);
    sealStamp(ctx, '楚', bx + ss + 8, rowY, ss, {
      seed: 43,
      mode: 'yang',
      charColor: css(INK, s.sideToMove === BLACK ? 0.98 : 0.85),
      glow: gb.glow,
      glowColor: gb.color ?? css(GOLD, 0.75),
      alpha: s.sideToMove === BLACK ? 1 : 0.78,
    });

    // thinking brush / hint flash, centred between the two groups
    const cx = r.x + r.w / 2;
    const cy = rowY + ss / 2;
    if (s.thinking) {
      const rr = 11 * Math.max(1, u);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const phase = (this.t * 1.4 - i / 8) % 1;
        const al = 0.12 + 0.55 * (phase < 0 ? phase + 1 : phase);
        ctx.fillStyle = css(INK, al);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2.2 + 0.8 * al, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (s.hintFlash > 0) {
      const al = Math.min(1, s.hintFlash);
      sealStamp(ctx, '示', cx - ss * 0.4, cy - ss * 0.4, ss * 0.8, {
        seed: 44,
        mode: 'yang',
        alpha: al,
        glow: al * 0.8,
      });
    }

    // evaluation strip
    const gs = 13 * Math.max(1, u);
    const ex = r.x + pad + gs + 4;
    const ew = r.w - (pad + gs + 4) * 2;
    const eh = 13 * Math.max(1, u);
    const ey = r.y + r.h - eh - 9;
    const score = Math.max(-420, Math.min(420, this.evalShown));
    const tEdge = 0.5 - score / 840; // 0 = all silk (red crushing), 1 = all ink
    const edgeX = ex + ew * tEdge;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ex, ey, ew, eh);
    ctx.clip();
    const washG = ctx.createLinearGradient(ex + ew, 0, ex, 0);
    washG.addColorStop(0, css(CINNABAR, 0.42));
    washG.addColorStop(1, css(SILK, 0.25));
    ctx.fillStyle = washG;
    ctx.fillRect(ex, ey, ew, eh);
    for (let l = 0; l < 3; l++) {
      const spread = (l / 2) * 7;
      ctx.fillStyle = css(INK, l === 0 ? 0.88 : 0.24 - l * 0.05);
      ctx.beginPath();
      ctx.moveTo(ex - 2, ey - 2);
      ctx.lineTo(ex - 2, ey + eh + 2);
      const seg = 6;
      for (let i = seg; i >= 0; i--) {
        const yy = ey + (i / seg) * eh;
        const n =
          Math.sin(i * 2.1 + this.t * 0.7 + l * 1.7) * 2.2 + Math.sin(i * 4.7 - this.t * 0.45 + l) * 1.4;
        ctx.lineTo(edgeX + spread + n, yy);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    inkStroke(
      ctx,
      [
        [ex + ew / 2, ey - 3],
        [ex + ew / 2, ey + eh + 3],
      ],
      1.4,
      css(GOLD_DEEP, 0.8),
      77,
      0.5,
    );
    kaiText(ctx, '楚', r.x + pad, ey + (eh - gs) / 2, gs, KIT.inkSoft, { jitterSeed: 5 });
    kaiText(ctx, '漢', r.x + r.w - pad - gs, ey + (eh - gs) / 2, gs, css(CINNABAR, 0.9), {
      jitterSeed: 5,
    });
  }

  /**
   * Portrait move record: a horizontal ticker, newest entry hard against the
   * right edge and older ones running left off the parchment. The full
   * vertical 棋谱 scroll cannot survive a 390px width — this keeps the last
   * exchanges (with their check dots and analysis stamps) in view, and the
   * complete record stays in the review strip.
   */
  private renderMoveStripPortrait(r: Rect, u: number): void {
    const ctx = this.ctx;
    const s = this.state;
    const en = getLang() === 'en';
    silkPanel(ctx, r, { seed: 51, alpha: 1, weave: 0, border: false });
    silkPanel(ctx, r, { seed: 51, alpha: 0.9, weave: 0.7 });
    const uu = Math.max(1, u);
    const title = en ? t('record.title').toUpperCase() : '棋局';
    const titleSize = 11 * uu;
    if (en) {
      latinText(ctx, title, r.x + 10 * uu, r.y + 6 * uu, titleSize, {
        color: css(GOLD_DEEP, 0.9),
        weight: 600,
        tracking: 1.6,
      });
    } else {
      kaiText(ctx, title, r.x + 10 * uu, r.y + 5 * uu, titleSize, css(GOLD_DEEP, 0.9), {
        jitterSeed: 8,
        gap: 1.5,
      });
    }
    const inner: Rect = {
      x: r.x + 10 * uu,
      y: r.y + 20 * uu,
      w: r.w - 20 * uu,
      h: r.h - 26 * uu,
    };
    if (!s.moves.length) return;
    const nq = s.moves.reduce((a, m) => a + (m.quality ? 1 : 0), 0);
    const key = `strip|${getLang()}|${s.moves.length}|${nq}|${Math.round(inner.w)}x${Math.round(inner.h)}|${uu.toFixed(2)}`;
    const dpr = this.dpr;
    if (!this.scrollCache || this.scrollCache.key !== key) {
      const cv = this.scrollCache?.canvas ?? document.createElement('canvas');
      cv.width = Math.max(1, Math.round(inner.w * dpr));
      cv.height = Math.max(1, Math.round(inner.h * dpr));
      const c = cv.getContext('2d');
      if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, inner.w, inner.h);
      const size = 15 * uu;
      const numSize = 9.5 * uu;
      const my = inner.h / 2;
      let x = inner.w; // fill right→left, newest first
      for (let i = s.moves.length - 1; i >= 0 && x > -40; i--) {
        const rec = s.moves[i];
        const newest = i === s.moves.length - 1;
        const label = en ? wxfLabelOfRecord(rec) : rec.label;
        const color =
          rec.side === RED ? css(CINNABAR, newest ? 1 : 0.85) : css(INK, newest ? 0.95 : 0.78);
        // measure, then place the entry so its right edge lands at x
        const lw = en
          ? latinWidth(c, label, size, newest ? 600 : 400)
          : kaiWidth(c, label, size, newest ? 600 : 400, 1.4);
        const numW = latinWidth(c, String(i + 1), numSize) + 6;
        const ew = lw + numW + 12 * uu;
        const ex = x - ew;
        // only whole entries: half a move number bleeding out of the parchment
        // reads as a rendering fault, not as a scroll running off the edge
        if (ex < 2) break;
        if (newest) {
          c.fillStyle = css(GAMBOGE, 0.14);
          c.fillRect(ex + 2, 0, ew - 4, inner.h);
        }
        latinText(c, String(i + 1), ex + 4, my, numSize, {
          color: css(GOLD_DEEP, 0.85),
          baseline: 'middle',
        });
        if (en) {
          latinText(c, label, ex + numW, my, size, {
            color,
            weight: newest ? 600 : 400,
            baseline: 'middle',
          });
        } else {
          kaiText(c, label, ex + numW, my - size / 2, size, color, {
            jitterSeed: 60 + i * 7,
            gap: 1.4,
            weight: newest ? 600 : 400,
          });
        }
        if (rec.check) {
          c.fillStyle = css(CHECK_PULSE, 0.9);
          c.beginPath();
          c.arc(ex + numW + lw + 4 * uu, my - size * 0.44, 2.4 * uu, 0, Math.PI * 2);
          c.fill();
        }
        const ann = this.annotationOf(rec);
        if (ann) {
          kaiText(c, ann.ch, ex + numW + lw + 1.5 * uu, my + size * 0.06, 10 * uu, ann.color, {
            jitterSeed: 210 + i,
            weight: 700,
          });
        }
        if (newest) {
          inkStroke(
            c,
            [
              [ex + numW, my + size * 0.62],
              [ex + numW + lw, my + size * 0.62],
            ],
            1.5 * uu,
            css(GOLD, 0.9),
            90 + i,
            0.6,
          );
        }
        x = ex - 6 * uu;
      }
      // parchment fade at the old end
      const fade = 22 * uu;
      const g = c.createLinearGradient(0, 0, fade, 0);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = g;
      c.fillRect(0, 0, fade, inner.h);
      c.globalCompositeOperation = 'source-over';
      this.scrollCache = { canvas: cv, key };
    }
    ctx.drawImage(this.scrollCache.canvas, inner.x, inner.y, inner.w, inner.h);
  }

  /** the flowed seal row (portrait + landscape handheld), bottom-docked */
  private renderSealRow(b: Bands): void {
    const gap = b.gap;
    const rows = this.flowSeals(this.playSealDefs(), b.rowW, b.sealH, gap);
    let y = b.buttonsY;
    let seed = 70;
    for (const row of rows) {
      const total = row.reduce((a, e) => a + e.w, 0) + (row.length - 1) * gap;
      let x = b.rowX + (b.rowW - total) / 2;
      for (const { def, w } of row) {
        const r = sealStamp(this.ctx, def.label, x, y, b.sealH, {
          seed: seed++,
          mode: def.id === 'lang-toggle' ? 'yang' : 'yin',
          latin: def.latin,
          lift: this.hover === def.id && this.pressed !== def.id,
          pressed: this.pressed === def.id,
          glow: this.hover === def.id || this.pressed === def.id ? 0.8 : 0,
          alpha: 0.94,
        });
        if (def.id === 'sound' && !this.state.soundOn) {
          inkStroke(
            this.ctx,
            [
              [r.x + 7, r.y + r.h - 7],
              [r.x + r.w - 7, r.y + 7],
            ],
            3.2,
            css(INK, 0.85),
            99,
            1.2,
          );
        }
        this.buttons.push({ id: def.id, r: { x: r.x, y: r.y - 3, w: r.w, h: r.h + 6 } });
        x += w + gap;
      }
      y += b.sealH + gap;
    }
  }

  /** 将 stamp card on a fresh check — brief, near the top so a casual
   *  player cannot miss entering check; fades after ~1s. */
  private renderCheckAnnounce(W: number, H: number, u: number, topY: number): void {
    const k = this.checkAnnounce;
    if (k <= 0 || this.state.result) return;
    const total = 1.6;
    const aIn = Math.min(1, (total - k) / 0.12); // fast stamp-down
    const aOut = Math.min(1, k / 0.45); // ~0.45s fade at the tail
    const a = Math.min(aIn, aOut);
    const settle = 1 + 0.08 * Math.max(0, 1 - (total - k) / 0.18); // press-in
    const sz = Math.min(92 * u, W * 0.22) * settle;
    this.ctx.save();
    this.ctx.globalAlpha = a;
    sealStamp(this.ctx, '將', (W - sz) / 2, topY, sz, {
      seed: 210,
      glow: 0.55 * a,
      alpha: 0.97,
    });
    if (getLang() === 'en') {
      // the 將 seal stays as the stamp art; the word lands beneath it
      latinText(this.ctx, t('state.check'), W / 2, topY + sz + 14 * u, 22 * u, {
        color: css(CHECK_PULSE, 0.95),
        weight: 600,
        align: 'center',
        tracking: 1.6 * u,
        halo: css(SHELL_WHITE, 0.9),
      });
    }
    this.ctx.restore();
  }

  private renderLeftPanel(W: number, H: number, u: number): void {
    const ctx = this.ctx;
    const s = this.state;
    const px = 14 * u + this.safe.left;
    const py = 14 * u + this.safe.top;
    const pw = 128 * u;
    const ph = 208 * u;
    silkPanel(ctx, { x: px, y: py, w: pw, h: ph }, { seed: 21, alpha: 0.78, weave: 0.6 });

    // difficulty seal (EN: small serif caption under the authored seal)
    const ds = 52 * u;
    sealStamp(ctx, DIFF_CHAR[s.difficulty], px + (pw - ds) / 2, py + 14 * u, ds, {
      seed: 41,
      alpha: 0.96,
    });
    const en = getLang() === 'en';
    if (en) {
      const diffKey =
        s.difficulty === 'easy' ? 'menu.easy' : s.difficulty === 'hard' ? 'menu.hard' : 'menu.medium';
      latinText(ctx, t(diffKey).toUpperCase(), px + pw / 2, py + 14 * u + ds + 2.5 * u, 8.5 * u, {
        color: css(INK, 0.62),
        weight: 600,
        align: 'center',
        tracking: 1.4 * u,
      });
    }

    // turn stamps 汉 / 楚
    const ts = 42 * u;
    const gap = 14 * u;
    const tx = px + (pw - ts * 2 - gap) / 2;
    const ty = py + 14 * u + ds + 16 * u;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3.4);
    const checkPulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(this.t * 7));
    const glowFor = (side: Side): { glow: number; color?: string } => {
      if (s.checkSide === side) return { glow: checkPulse, color: css(CHECK_PULSE, 0.9) };
      if (s.sideToMove === side) return { glow: 0.55 + 0.35 * pulse };
      return { glow: 0 };
    };
    const checkRing = (rx: number, ry: number, side: Side): void => {
      if (s.checkSide !== side) return;
      const ringR = 6 * u + 3 * u * checkPulse;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.5 * checkPulse;
      deckledPath(
        ctx,
        { x: rx - ringR, y: ry - ringR, w: ts + ringR * 2, h: ts + ringR * 2 },
        47,
        2,
      );
      ctx.strokeStyle = css(CHECK_PULSE, 0.95);
      ctx.lineWidth = 3 * u;
      ctx.stroke();
      ctx.restore();
    };
    const gr = glowFor(RED);
    sealStamp(ctx, '漢', tx, ty, ts, {
      seed: 42,
      glow: gr.glow,
      glowColor: gr.color,
      alpha: s.sideToMove === RED ? 1 : 0.75,
    });
    checkRing(tx, ty, RED);
    const gb = glowFor(BLACK);
    sealStamp(ctx, '楚', tx + ts + gap, ty, ts, {
      seed: 43,
      mode: 'yang',
      charColor: css(INK, s.sideToMove === BLACK ? 0.98 : 0.85),
      glow: gb.glow,
      glowColor: gb.color ?? css(GOLD, 0.75),
      alpha: s.sideToMove === BLACK ? 1 : 0.8,
    });
    checkRing(tx + ts + gap, ty, BLACK);
    if (en) {
      // the faction stamps stay glyph art; EN names them beneath
      latinText(ctx, t('state.redTurn'), tx + ts / 2, ty + ts + 4 * u, 9 * u, {
        color: css(CINNABAR, s.sideToMove === RED ? 0.95 : 0.6),
        weight: s.sideToMove === RED ? 600 : 400,
        align: 'center',
      });
      latinText(ctx, t('state.blackTurn'), tx + ts + gap + ts / 2, ty + ts + 4 * u, 9 * u, {
        color: css(INK, s.sideToMove === BLACK ? 0.9 : 0.55),
        weight: s.sideToMove === BLACK ? 600 : 400,
        align: 'center',
      });
    }

    // thinking spinner — ink dabs circling like a loaded brush
    const sy = ty + ts + (en ? 36 : 30) * u;
    if (s.thinking) {
      const cx = px + pw / 2;
      const rr = 13 * u;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const phase = (this.t * 1.4 - i / 8) % 1;
        const al = 0.12 + 0.55 * (phase < 0 ? phase + 1 : phase);
        ctx.fillStyle = css(INK, al);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rr, sy + Math.sin(a) * rr, 2.6 * u + 0.9 * u * al, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (s.hintFlash > 0) {
      const al = Math.min(1, s.hintFlash);
      sealStamp(ctx, '示', px + (pw - 30 * u) / 2, sy - 15 * u, 30 * u, {
        seed: 44,
        mode: 'yang',
        alpha: al,
        glow: al * 0.8,
      });
    }
  }

  /** `bottomLimit` is the lowest y the strip (with its 漢 foot glyph) may
   *  reach — the landscape-handheld seal row docks under it */
  private renderEvalBar(W: number, H: number, u: number, bottomLimit: number): void {
    const ctx = this.ctx;
    const bx = 32 * u;
    const by = 248 * u;
    const bw = 26 * u;
    const bh = Math.min(H - by - 120 * u, 340 * u, bottomLimit - by - 26 * u);
    if (bh < 120 * u) return;

    // silk strip
    silkPanel(
      ctx,
      { x: bx - 6 * u, y: by - 8 * u, w: bw + 12 * u, h: bh + 16 * u },
      { seed: 31, alpha: 0.82, weave: 0.8, rag: 2.2 },
    );

    // ink bleeds toward the losing side; red side is the bottom.
    const score = Math.max(-420, Math.min(420, this.evalShown));
    const tEdge = 0.5 - score / 840; // 0 = all silk (red crushing), 1 = all ink
    const edgeY = by + bh * tEdge;

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip();
    // cinnabar wash lower half base
    const washG = ctx.createLinearGradient(0, by, 0, by + bh);
    washG.addColorStop(0, css(SILK, 0.25));
    washG.addColorStop(1, css(CINNABAR, 0.4));
    ctx.fillStyle = washG;
    ctx.fillRect(bx, by, bw, bh);
    // ink mass from top with diffused noisy boundary
    const layers = 4;
    for (let l = 0; l < layers; l++) {
      const spread = (l / (layers - 1)) * 10 * u;
      ctx.fillStyle = css(INK, l === 0 ? 0.88 : 0.26 - l * 0.04);
      ctx.beginPath();
      ctx.moveTo(bx - 2, by - 2);
      ctx.lineTo(bx + bw + 2, by - 2);
      // noisy bleed edge, slow drift
      const seg = 7;
      for (let i = seg; i >= 0; i--) {
        const xx = bx + (i / seg) * bw;
        const n =
          Math.sin(i * 2.1 + this.t * 0.7 + l * 1.7) * 3.4 * u +
          Math.sin(i * 4.7 - this.t * 0.45 + l) * 2.2 * u;
        ctx.lineTo(xx, edgeY + spread + n);
      }
      ctx.closePath();
      ctx.fill();
    }
    // hanging ink tendrils
    for (let i = 0; i < 3; i++) {
      const xx = bx + bw * (0.22 + i * 0.28);
      const len = (7 + 5 * Math.sin(this.t * 0.5 + i * 2.4)) * u;
      ctx.strokeStyle = css(INK, 0.3);
      ctx.lineWidth = 2.4 * u;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(xx, edgeY + 2 * u);
      ctx.quadraticCurveTo(xx + 2 * u, edgeY + len * 0.6, xx - 1.5 * u, edgeY + len + 8 * u);
      ctx.stroke();
    }
    ctx.restore();

    // center notch + side glyphs
    inkStroke(
      ctx,
      [
        [bx - 4 * u, by + bh / 2],
        [bx + bw + 4 * u, by + bh / 2],
      ],
      1.6 * u,
      css(GOLD_DEEP, 0.8),
      77,
      0.6,
    );
    kaiText(this.ctx, '楚', bx + bw / 2, by - 26 * u, 16 * u, KIT.inkSoft, {
      align: 'center',
      jitterSeed: 5,
    });
    kaiText(this.ctx, '漢', bx + bw / 2, by + bh + 8 * u, 16 * u, css(CINNABAR, 0.85), {
      align: 'center',
      jitterSeed: 5,
    });
  }

  // -- move scroll ---------------------------------------------------------

  private renderMoveScroll(W: number, H: number, u: number, bottomLimit: number): void {
    const ctx = this.ctx;
    const s = this.state;
    const pw = 168 * u;
    const px = W - pw - 12 * u - this.safe.right;
    const py = 64 * u + this.safe.top;
    const ph = Math.min(H - py - 130 * u, bottomLimit - py - 10);
    if (ph < 160 * u) return;
    // double-stamped parchment ground: the 3D scene (chariot wheels,
    // trebuchet frames) must not ghost through the move text. Same seed →
    // identical deckle outline; the second pass keeps the graded wash.
    silkPanel(ctx, { x: px, y: py, w: pw, h: ph }, { seed: 51, alpha: 1, weave: 0, border: false });
    silkPanel(ctx, { x: px, y: py, w: pw, h: ph }, { seed: 51, alpha: 0.9, weave: 0.7 });

    // heading — zh 棋局 (棋 + 谱 not authored), en 'Moves' in the serif voice
    if (getLang() === 'en') {
      latinText(ctx, t('record.title').toUpperCase(), px + pw / 2, py + 12 * u, 15 * u, {
        color: css(GOLD_DEEP, 0.9),
        weight: 600,
        align: 'center',
        tracking: 3 * u,
      });
    } else {
      kaiText(ctx, '棋局', px + pw / 2, py + 10 * u, 20 * u, css(GOLD_DEEP, 0.9), {
        align: 'center',
        jitterSeed: 8,
        gap: 2.4 * u,
      });
    }
    inkStroke(
      ctx,
      [
        [px + 16 * u, py + 36 * u],
        [px + pw - 16 * u, py + 36 * u],
      ],
      1.2 * u,
      css(INK, 0.4),
      52,
      1,
    );

    const inner: Rect = {
      x: px + 12 * u,
      y: py + 44 * u,
      w: pw - 24 * u,
      h: ph - 56 * u,
    };
    this.renderScrollContent(inner, u);
  }

  private renderScrollContent(inner: Rect, u: number): void {
    const s = this.state;
    const en = getLang() === 'en';
    const glyph = 19 * u;
    const numH = 12 * u;
    // EN rows are horizontal WXF lines ("12 · C2=5"); zh entries are the
    // traditional vertical four-character columns
    const entryH = en ? 23 * u : numH + glyph * 4 + glyph * 0.42 + 10 * u;
    // EN column: 21u number gutter + ~30u label + annotation stamp + check
    // dot, all clear of each other; two columns fill the panel exactly
    const colW = en ? 72 * u : 38 * u;
    const perCol = Math.max(2, Math.floor(inner.h / entryH));
    const nCols = Math.max(1, Math.ceil(s.moves.length / perCol));
    const totalW = nCols * colW;
    // newest column must be visible: columns run right→left
    this.scrollTarget = Math.max(0, totalW - inner.w);
    const dpr = this.dpr;
    const nq = s.moves.reduce((a, m) => a + (m.quality ? 1 : 0), 0);
    const key = `${getLang()}|${s.moves.length}|${nq}|${Math.round(this.scrollX)}|${Math.round(inner.w)}x${Math.round(inner.h)}|${u.toFixed(2)}`;
    if (!this.scrollCache || this.scrollCache.key !== key) {
      const cv = this.scrollCache?.canvas ?? document.createElement('canvas');
      cv.width = Math.max(1, Math.round(inner.w * dpr));
      cv.height = Math.max(1, Math.round(inner.h * dpr));
      const c = cv.getContext('2d');
      if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, inner.w, inner.h);

      for (let i = 0; i < s.moves.length; i++) {
        const rec = s.moves[i];
        const col = Math.floor(i / perCol);
        const row = i % perCol;
        // column 0 sits at the right edge; higher columns extend left
        const cx = inner.w - colW * (col + 1) + this.scrollX + 4 * u;
        if (cx + colW < -colW || cx > inner.w + colW) continue;
        const cy = row * entryH;
        const newest = i === s.moves.length - 1;
        const newestCol = col === Math.ceil(s.moves.length / perCol) - 1;
        if (newestCol && (!en || row === 0)) {
          c.fillStyle = css(GAMBOGE, 0.1);
          c.fillRect(cx - 3 * u, 0, colW - 2 * u, inner.h);
        }
        if (en) {
          // one WXF line per move: number gutter · label · markers
          const midY = cy + entryH / 2 + 1 * u;
          latinText(c, String(i + 1), cx + 15 * u, midY, 10 * u, {
            color: css(GOLD_DEEP, 0.85),
            align: 'right',
            baseline: 'middle',
          });
          const color =
            rec.side === RED ? css(CINNABAR, newest ? 1 : 0.88) : css(INK, newest ? 0.95 : 0.8);
          const label = wxfLabelOfRecord(rec);
          const lw = latinText(c, label, cx + 21 * u, midY, 13 * u, {
            color,
            weight: newest ? 600 : 400,
            baseline: 'middle',
          });
          if (rec.check) {
            c.fillStyle = css(CHECK_PULSE, 0.9);
            c.beginPath();
            c.arc(cx + colW - 6 * u, midY, 2.2 * u, 0, Math.PI * 2);
            c.fill();
          }
          const ann = this.annotationOf(rec);
          if (ann) {
            kaiText(c, ann.ch, cx + colW - 21 * u, midY - 5.5 * u, 11 * u, ann.color, {
              jitterSeed: 210 + i,
              weight: 700,
            });
          }
          if (newest) {
            inkStroke(
              c,
              [
                [cx + 21 * u, midY + 8.5 * u],
                [cx + 21 * u + Math.max(24 * u, lw), midY + 8.5 * u],
              ],
              1.4 * u,
              css(GOLD, 0.9),
              90 + i,
              0.8,
            );
          }
          continue;
        }
        // move number — latin serif digits (arabic digits stay latin voice)
        const numStr = String(i + 1);
        latinText(c, numStr, cx + (colW - 4 * u) / 2, cy, numH, {
          color: css(GOLD_DEEP, 0.85),
          align: 'center',
        });
        // vertical label — Kaiti column (digits inside drop to latin)
        const color =
          rec.side === RED ? css(CINNABAR, newest ? 1 : 0.88) : css(INK, newest ? 0.95 : 0.8);
        const sz = glyph * ([...rec.label].length > 4 ? 0.85 : 1);
        const colH = kaiTextV(c, rec.label, cx + (colW - 6 * u - sz) / 2, cy + numH + 4 * u, sz, color, {
          jitterSeed: 60 + i * 7,
          gap: sz * 0.06,
        });
        const gy = cy + numH + 4 * u + colH + sz * 0.06;
        // check marker
        if (rec.check) {
          c.fillStyle = css(CHECK_PULSE, 0.9);
          c.beginPath();
          c.arc(cx + colW - 9 * u, cy + numH + 2 * u, 2.4 * u, 0, Math.PI * 2);
          c.fill();
        }
        // annotation stamp from the analysis pass (妙/缓/失; good = no stamp)
        const ann = this.annotationOf(rec);
        if (ann) {
          kaiText(c, ann.ch, cx + colW - 15 * u, cy + numH + 8 * u, 11 * u, ann.color, {
            jitterSeed: 210 + i,
            weight: 700,
          });
        }
        if (newest) {
          inkStroke(
            c,
            [
              [cx + 5 * u, gy + 3 * u],
              [cx + colW - 11 * u, gy + 3 * u],
            ],
            1.6 * u,
            css(GOLD, 0.9),
            90 + i,
            0.8,
          );
        }
      }
      // parchment fade where columns run off the panel
      const fade = 20 * u;
      const newestX = inner.w - colW * nCols + this.scrollX;
      const oldestRight = inner.w + this.scrollX;
      if (newestX < -1) {
        const g = c.createLinearGradient(0, 0, fade, 0);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.globalCompositeOperation = 'destination-out';
        c.fillStyle = g;
        c.fillRect(0, 0, fade, inner.h);
        c.globalCompositeOperation = 'source-over';
      }
      if (oldestRight > inner.w + 1) {
        const g = c.createLinearGradient(inner.w - fade, 0, inner.w, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,1)');
        c.globalCompositeOperation = 'destination-out';
        c.fillStyle = g;
        c.fillRect(inner.w - fade, 0, fade, inner.h);
        c.globalCompositeOperation = 'source-over';
      }
      // bottom fade — soft parchment end
      const gb = c.createLinearGradient(0, inner.h - fade, 0, inner.h);
      gb.addColorStop(0, 'rgba(0,0,0,0)');
      gb.addColorStop(1, 'rgba(0,0,0,0.55)');
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = gb;
      c.fillRect(0, inner.h - fade, inner.w, fade);
      c.globalCompositeOperation = 'source-over';
      this.scrollCache = { canvas: cv, key };
    }
    this.ctx.drawImage(this.scrollCache.canvas, inner.x, inner.y, inner.w, inner.h);
  }

  // -- buttons -------------------------------------------------------------

  /** the play-chrome control set, shared by both layouts */
  private playSealDefs(): SealDef[] {
    const en = getLang() === 'en';
    return [
      { id: 'takeback', label: en ? t('btn.takeback') : '悔棋', latin: en },
      { id: 'hint', label: en ? t('btn.hint') : '提示', latin: en },
      { id: 'review', label: en ? t('btn.review') : '复盘', latin: en },
      { id: 'codex-open-play', label: en ? t('btn.codex') : czhArt('codex.button'), latin: en },
      { id: 'newgame', label: en ? t('btn.newgame') : '新局', latin: en },
      { id: 'sound', label: en ? t('btn.sound') : '音', latin: en },
      // language seal: latin 'EN' on the zh screen, authored 中 on the en
      { id: 'lang-toggle', label: t('btn.lang'), latin: !en },
    ];
  }

  private renderButtons(W: number, H: number, u: number): void {
    // seal column docked in the left rail beneath the eval strip — dead
    // space at every camera. The bottom-center is where the near rank of
    // pieces (the player's own general at low/endgame framing) lives, so
    // UI must never anchor there.
    const en = getLang() === 'en';
    const gap = 12 * u;
    // EN stamps run wider (measured text) so slightly shorter keeps mass
    const bh = this.tap(en ? 38 * u : 44 * u);
    const defs: { id: HudAction; label: string; latin: boolean; h: number }[] = this.playSealDefs().map(
      (d) => ({ ...d, h: d.id === 'lang-toggle' ? this.tap(30 * u) : bh }),
    );
    const stackH = defs.reduce((a, d) => a + d.h, 0) + (defs.length - 1) * gap;
    const colCx = (14 + 128 / 2) * u; // center of the left panel column
    // just under the eval strip (its 漢 foot glyph ends ~24u below the bar)
    const evalBottom = 248 * u + Math.max(0, Math.min(H - 368 * u, 340 * u));
    let y = Math.min(evalBottom + 44 * u, H - stackH - 16 * u);
    y = Math.max(y, 14 * u);
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const bw = sealStampWidth(this.ctx, d.label, d.h, { latin: d.latin });
      const r = sealStamp(this.ctx, d.label, colCx - bw / 2, y, d.h, {
        seed: 70 + i,
        mode: d.id === 'lang-toggle' ? 'yang' : 'yin',
        latin: d.latin,
        lift: this.hover === d.id && this.pressed !== d.id,
        pressed: this.pressed === d.id,
        glow: this.hover === d.id ? 0.8 : 0,
        alpha: 0.94,
      });
      if (d.id === 'sound' && !this.state.soundOn) {
        inkStroke(
          this.ctx,
          [
            [r.x + 8 * u, r.y + r.h - 8 * u],
            [r.x + r.w - 8 * u, r.y + 8 * u],
          ],
          3.4 * u,
          css(INK, 0.85),
          99,
          1.4,
        );
      }
      this.buttons.push({ id: d.id, r: { x: r.x, y: r.y - 4, w: r.w, h: r.h + 8 } });
      y += d.h + gap;
    }
  }

  private renderSkipHint(W: number, H: number, u: number, topY: number): void {
    const h = this.tap(40 * u);
    const w = Math.max(108 * u, h * 2.4);
    const x = (W - w) / 2;
    const y = topY;
    const pulse = 0.72 + 0.28 * Math.sin(this.t * 2.6);
    this.ctx.save();
    this.ctx.globalAlpha = pulse;
    silkPanel(this.ctx, { x, y, w, h }, { seed: 81, alpha: 0.85, weave: 0.4, rag: 2 });
    if (getLang() === 'en') {
      latinText(this.ctx, t('btn.skip'), x + w / 2, y + h / 2, 19 * u, {
        color: KIT.ink,
        weight: 600,
        align: 'center',
        baseline: 'middle',
        tracking: 1.2 * u,
      });
    } else {
      kaiText(this.ctx, '跳过', x + w / 2, y + (h - 24 * u) / 2, 24 * u, KIT.ink, {
        align: 'center',
        jitterSeed: 12,
      });
    }
    this.ctx.restore();
    this.buttons.push({ id: 'skip-intro', r: { x, y, w, h } });
  }

  // -- menu ----------------------------------------------------------------

  private renderMenu(W: number, H: number, u: number): void {
    const ctx = this.ctx;
    // ink wash vignette
    const g = ctx.createRadialGradient(W / 2, H * 0.44, H * 0.2, W / 2, H * 0.5, H * 0.85);
    g.addColorStop(0, css(INK, 0.28));
    g.addColorStop(1, css(INK, 0.55));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // timber title plaque
    const pw = Math.min(620 * u, W - 24 - this.safe.left - this.safe.right);
    const ph = pw * (168 / 620);
    const px = (W - pw) / 2;
    const py = Math.max(this.safe.top + 12, H * 0.3 - ph / 2);
    ctx.save();
    deckledPath(ctx, { x: px, y: py, w: pw, h: ph }, 91, 2.5);
    const wood = ctx.createLinearGradient(0, py, 0, py + ph);
    wood.addColorStop(0, css(0x7c5c3a));
    wood.addColorStop(0.5, css(0x5a4028));
    wood.addColorStop(1, css(0x3a2a1a));
    ctx.fillStyle = wood;
    ctx.fill();
    ctx.clip();
    // grain
    for (let i = 0; i < 7; i++) {
      const yy = py + (i + 0.5) * (ph / 7);
      inkStroke(
        ctx,
        [
          [px + 8 * u, yy + Math.sin(i * 2.2) * 4 * u],
          [px + pw * 0.35, yy + Math.sin(i * 3.1) * 6 * u],
          [px + pw * 0.7, yy - Math.sin(i * 1.7) * 5 * u],
          [px + pw - 8 * u, yy + Math.sin(i * 2.8) * 4 * u],
        ],
        1.4 * u,
        css(INK, 0.18),
        120 + i,
        2,
      );
    }
    ctx.restore();
    // double gold frame
    for (const inset of [6 * u, 12 * u]) {
      deckledPath(
        ctx,
        { x: px + inset, y: py + inset, w: pw - inset * 2, h: ph - inset * 2 },
        95,
        1.2,
      );
      ctx.strokeStyle = css(inset < 8 * u ? GOLD : GOLD_DEEP, 0.8);
      ctx.lineWidth = inset < 8 * u ? 2.2 * u : 1.2 * u;
      ctx.stroke();
    }
    // title 《楚汉争霸》 in gold — player-chosen; 汉 stays in the simplified
    // form the player typed (title register is exempt from the 漢-only law).
    // The plaque is world-art and stays hanzi in BOTH languages; EN sets an
    // engraved subtitle beneath it. Kaiti with a same-color stroke pass so
    // the gold reads carved, not typeset-thin.
    const ts = Math.min(108 * u, (pw - 24 * u) / 4.55);
    kaiText(ctx, '楚汉争霸', px + pw / 2, py + (ph - ts) / 2, ts, css(GOLD_BRIGHT, 0.96), {
      align: 'center',
      gap: ts * 0.18,
      jitterSeed: 30,
      outline: ts * 0.02,
    });
    const en = getLang() === 'en';
    if (en) {
      latinText(ctx, t('menu.subtitle').toUpperCase(), W / 2, py + ph + 16 * u, 17 * u, {
        color: css(GOLD, 0.92),
        weight: 600,
        align: 'center',
        tracking: 4.5 * u,
        halo: css(INK, 0.75),
      });
    }

    // difficulty seals (authored 初/中/高 in both languages; EN captions)
    const ss = this.tap(78 * u);
    const gap = Math.min(46 * u, (W - 32 - ss * 3) / 2);
    const total = ss * 3 + gap * 2;
    let sx = (W - total) / 2;
    const sy = Math.max(py + ph + 46 * u, H * 0.55);
    const seals: { id: HudAction; ch: string; key: 'menu.easy' | 'menu.medium' | 'menu.hard' }[] = [
      { id: 'menu-easy', ch: '初', key: 'menu.easy' },
      { id: 'menu-medium', ch: '中', key: 'menu.medium' },
      { id: 'menu-hard', ch: '高', key: 'menu.hard' },
    ];
    for (let i = 0; i < seals.length; i++) {
      const d = seals[i];
      const r = sealStamp(this.ctx, d.ch, sx, sy, ss, {
        seed: 130 + i,
        lift: this.hover === d.id && this.pressed !== d.id,
        pressed: this.pressed === d.id,
        glow: this.hover === d.id ? 0.7 : 0.12,
        alpha: 0.97,
      });
      if (en) {
        latinText(ctx, t(d.key).toUpperCase(), r.x + r.w / 2, r.y + r.h + 8 * u, 11 * u, {
          color: css(SHELL_WHITE, this.hover === d.id ? 0.98 : 0.8),
          weight: 600,
          align: 'center',
          tracking: 2 * u,
        });
      }
      this.buttons.push({ id: d.id, r });
      sx += ss + gap;
    }

    // resume seal when a save exists
    let stackY = sy + ss + 42 * u;
    if (this.state.hasSave) {
      const rs = this.tap(52 * u);
      const rw = sealStampWidth(this.ctx, en ? t('menu.resume') : '复局', rs, { latin: en });
      const rx = (W - rw) / 2;
      const ry = stackY;
      stackY += rs + 26 * u;
      const r = sealStamp(this.ctx, en ? t('menu.resume') : '复局', rx, ry, rs, {
        seed: 140,
        mode: 'yang',
        latin: en,
        lift: this.hover === 'menu-resume' && this.pressed !== 'menu-resume',
        pressed: this.pressed === 'menu-resume',
        glow: this.hover === 'menu-resume' ? 0.6 : 0,
        alpha: 0.95,
      });
      this.buttons.push({ id: 'menu-resume', r });
    }

    // codex + rules primer entries beneath the difficulty row
    {
      const cs = this.tap(46 * u);
      const cgap = 30 * u;
      const cy = stackY;
      const entries: { id: HudAction; label: string }[] = [
        { id: 'codex-open', label: en ? t('btn.codex') : czhArt('codex.button') },
        { id: 'rules-open', label: en ? t('btn.rules') : czhArt('rules.button') },
      ];
      const widths = entries.map((e) => sealStampWidth(this.ctx, e.label, cs, { latin: en }));
      let cx = (W - widths[0] - widths[1] - cgap) / 2;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const r = sealStamp(this.ctx, e.label, cx, cy, cs, {
          seed: 145 + i,
          mode: 'yang',
          latin: en,
          lift: this.hover === e.id && this.pressed !== e.id,
          pressed: this.pressed === e.id,
          glow: this.hover === e.id ? 0.6 : 0,
          alpha: 0.94,
        });
        this.buttons.push({ id: e.id, r });
        cx += widths[i] + cgap;
      }
    }

    // language seal — bottom corner, reachable before any game starts
    {
      const ls = this.tap(34 * u);
      const label = t('btn.lang');
      const lx = 20 * u + this.safe.left;
      const ly = H - ls - 20 * u - this.safe.bottom;
      const r = sealStamp(this.ctx, label, lx, ly, ls, {
        seed: 148,
        mode: 'yang',
        latin: !en,
        lift: this.hover === 'lang-toggle' && this.pressed !== 'lang-toggle',
        pressed: this.pressed === 'lang-toggle',
        glow: this.hover === 'lang-toggle' ? 0.6 : 0.1,
        alpha: 0.95,
      });
      this.buttons.push({ id: 'lang-toggle', r: { x: r.x - 4, y: r.y - 4, w: r.w + 8, h: r.h + 8 } });
    }
  }

  // -- end panel -----------------------------------------------------------

  private resultChar(): { ch: string; color: string } {
    const r = this.state.result;
    if (!r || r.winner === -1) return { ch: '和', color: css(GOLD_DEEP, 0.95) };
    return r.winner === RED
      ? { ch: '勝', color: css(CINNABAR, 0.97) }
      : { ch: '敗', color: css(INK, 0.94) };
  }

  private reasonText(): string {
    const r = this.state.result;
    if (!r) return '';
    // zh strings in the table reproduce the pre-i18n end card exactly
    // (authored-glyph safe); en carries the full serif sentence
    return t(reasonKey(r.reason, r.winner === RED));
  }

  private renderEnd(W: number, H: number, u0: number): void {
    const ctx = this.ctx;
    ctx.save();
    // gentle fade-in after the finale releases the stage
    ctx.globalAlpha = Math.min(1, this.endFade / 0.6);
    ctx.fillStyle = css(INK, 0.34);
    ctx.fillRect(0, 0, W, H);
    // the card grows to the viewport in portrait (a 480u card on a phone
    // leaves the result glyph and its two seals below finger size)
    const u = this.portrait
      ? Math.max(u0, Math.min((W - 34) / 480, (H * 0.62) / 380))
      : u0;
    const pw = 480 * u;
    const ph = 380 * u;
    const px = (W - pw) / 2;
    const py = (H - ph) / 2 - 14 * u;
    silkPanel(ctx, { x: px, y: py, w: pw, h: ph }, { seed: 151, alpha: 0.94, weave: 0.7, rag: 4 });

    const en = getLang() === 'en';
    const { ch, color } = this.resultChar();
    // the big 勝/敗/和 stays a hanzi display accent in both languages; EN
    // sets the word and full reason beneath it in the serif voice
    const glyphSize = en ? 164 * u : 180 * u;
    kaiText(ctx, ch, px + pw / 2, py + (en ? 26 : 34) * u, glyphSize, color, {
      align: 'center',
      jitterSeed: 61,
      outline: glyphSize * 0.014,
    });
    if (en) {
      const r = this.state.result;
      const word =
        !r || r.winner === -1 ? t('end.draw') : r.winner === RED ? t('end.victory') : t('end.defeat');
      latinText(ctx, word.toUpperCase(), px + pw / 2, py + 206 * u, 30 * u, {
        color,
        weight: 600,
        align: 'center',
        tracking: 5 * u,
      });
      latinText(ctx, this.reasonText(), px + pw / 2, py + 248 * u, 16 * u, {
        color: KIT.inkSoft,
        align: 'center',
      });
    } else {
      const reason = this.reasonText();
      const rs = 30 * u;
      kaiText(ctx, reason, px + pw / 2, py + 232 * u, rs, KIT.inkSoft, {
        align: 'center',
        jitterSeed: 62,
      });
    }
    // buttons
    const bh = this.tap(48 * u);
    const gap = 34 * u;
    const defs: { id: HudAction; label: string }[] = [
      { id: 'end-review', label: en ? t('btn.review') : '复盘' },
      { id: 'end-new', label: en ? t('btn.newgame') : '新局' },
    ];
    const widths = defs.map((d) => sealStampWidth(ctx, d.label, bh, { latin: en }));
    let bx = px + (pw - widths[0] - widths[1] - gap) / 2;
    const by = py + ph - bh - 30 * u;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const r = sealStamp(ctx, d.label, bx, by, bh, {
        seed: 160 + i,
        latin: en,
        lift: this.hover === d.id && this.pressed !== d.id,
        pressed: this.pressed === d.id,
        glow: this.hover === d.id ? 0.6 : 0,
        alpha: 0.96,
      });
      this.buttons.push({ id: d.id, r });
      bx += widths[i] + gap;
    }
    ctx.restore();
  }

  // -- review strip --------------------------------------------------------

  private annotationOf(rec: RecordedMove | null): { ch: string; color: string } | null {
    if (!rec?.quality) return null;
    switch (rec.quality) {
      case 'strong':
        return { ch: '妙', color: css(GOLD, 0.95) };
      case 'inaccuracy':
        return { ch: '缓', color: css(OCHRE, 0.95) };
      case 'blunder':
        return { ch: '失', color: css(CHECK_PULSE, 0.95) };
      default:
        return null;
    }
  }

  /**
   * Portrait review strip — the desktop 620u-wide bar cannot hold its five
   * elements in a phone's width, so the same content stacks into two rows in
   * the bottom band: stepper + position on top, exit + engine line beneath.
   */
  private renderReviewStripPortrait(W: number, H: number, u: number): void {
    const ctx = this.ctx;
    const s = this.state;
    const en = getLang() === 'en';
    const uu = Math.max(1, u);
    const b = this.bands(W, H);
    const ph = Math.round(this.tap(44) + 46 * uu);
    const pw = b.rowW;
    const px = b.rowX;
    const py = H - this.safe.bottom - 10 - ph;
    silkPanel(ctx, { x: px, y: py, w: pw, h: ph }, { seed: 171, alpha: 0.9, weave: 0.6 });

    // stepper
    const asz = Math.max(26, 30 * uu);
    const ay = py + Math.round(ph * 0.34);
    const mkArrow = (id: HudAction, cx: number, dir: -1 | 1): void => {
      const hovered = this.hover === id || this.pressed === id;
      inkArrow(ctx, cx, ay, asz * (hovered ? 1.12 : 1), dir, hovered ? css(CINNABAR, 0.95) : KIT.ink, 180 + dir);
      const tr = Math.max(asz, this.tapMin / 2 + 2);
      this.buttons.push({ id, r: { x: cx - tr, y: ay - tr, w: tr * 2, h: tr * 2 } });
    };
    mkArrow('review-prev', px + 12 + asz, -1);
    mkArrow('review-next', px + pw - 12 - asz, 1);

    // current move + ply counter, centred between the arrows
    const cx = px + pw / 2;
    if (s.reviewRecord) {
      const color = s.reviewRecord.side === RED ? css(CINNABAR, 0.95) : KIT.ink;
      const label = en ? wxfLabelOfRecord(s.reviewRecord) : s.reviewRecord.label;
      if (en) {
        latinText(ctx, label, cx, ay - 4 * uu, 19 * uu, {
          color,
          weight: 600,
          align: 'center',
          baseline: 'middle',
        });
      } else {
        kaiText(ctx, label, cx, ay - 13 * uu, 21 * uu, color, { align: 'center', jitterSeed: 73 });
      }
    }
    latinText(ctx, `${s.reviewPly} / ${s.moves.length}`, cx, ay + 15 * uu, 12.5 * uu, {
      color: KIT.inkSoft,
      align: 'center',
      baseline: 'middle',
    });

    // annotation stamp for the current move, right of the counter
    const ann = this.annotationOf(s.reviewRecord);
    if (ann) {
      sealStamp(ctx, ann.ch, cx + 46 * uu, ay - 16 * uu, 30 * uu, {
        seed: 175,
        mode: 'yang',
        charColor: ann.color,
        alpha: 0.96,
      });
    }

    // row 2: engine line at the left, exit cross at the right (the desktop
    // strip's ink cross, floored to a finger target)
    const rowH = Math.max(30 * uu, this.tapMin * 0.7);
    const ey = py + ph - rowH - 6;
    const exx = px + pw - 12 - 11 * uu;
    const exy = ey + rowH / 2;
    const ehov = this.hover === 'review-exit' || this.pressed === 'review-exit';
    const exCol = ehov ? css(CINNABAR, 0.95) : KIT.inkSoft;
    inkStroke(ctx, [[exx - 10 * uu, exy - 10 * uu], [exx + 10 * uu, exy + 10 * uu]], 3 * uu, exCol, 190, 0.8);
    inkStroke(ctx, [[exx + 10 * uu, exy - 10 * uu], [exx - 10 * uu, exy + 10 * uu]], 3 * uu, exCol, 191, 0.8);
    const etr = Math.max(22 * uu, this.tapMin / 2);
    this.buttons.push({
      id: 'review-exit',
      r: { x: exx - etr, y: exy - etr, w: etr * 2, h: etr * 2 },
    });
    if (this.bestLineLabels.length) {
      let lx = px + 12;
      const ls = 12.5 * uu;
      const ly = ey + (rowH - ls) / 2;
      sealStamp(ctx, '佳', lx, ey + (rowH - 20 * uu) / 2, 20 * uu, { seed: 177, mode: 'yang', alpha: 0.85 });
      lx += 20 * uu + 6;
      for (let i = 0; i < this.bestLineLabels.length && lx < exx - etr - 30; i++) {
        const { label, side } = this.bestLineLabels[i];
        const color = side === RED ? css(CINNABAR, 0.78) : css(INK, 0.66);
        lx += en
          ? latinText(ctx, label, lx, ly + ls / 2, ls, { color, baseline: 'middle' })
          : kaiText(ctx, label, lx, ly, ls, color, { jitterSeed: 75 + i, gap: 1.2 });
        lx += 10;
      }
    }
    // analysis progress — quiet gold line under the ply counter
    if (this.analysisTotal > 0 && this.analysisDone < this.analysisTotal) {
      const barW = 54 * uu;
      const fx0 = cx - barW / 2;
      const fy = ay + 26 * uu;
      const k = this.analysisDone / Math.max(1, this.analysisTotal);
      inkStroke(ctx, [[fx0, fy], [fx0 + barW, fy]], 1.2 * uu, css(INK, 0.22), 208, 0.5);
      if (k > 0.02) {
        inkStroke(ctx, [[fx0, fy], [fx0 + barW * k, fy]], 2.2 * uu, css(GOLD_DEEP, 0.85), 209, 0.7);
      }
    }
  }

  private renderReviewStrip(W: number, H: number, u: number): void {
    if (this.portrait) {
      this.renderReviewStripPortrait(W, H, u);
      return;
    }
    const ctx = this.ctx;
    const s = this.state;
    const pw = 620 * u;
    const ph = 96 * u;
    const px = (W - pw) / 2;
    const py = H - ph - 18 * u;
    silkPanel(ctx, { x: px, y: py, w: pw, h: ph }, { seed: 171, alpha: 0.88, weave: 0.6 });

    // step arrows
    const asz = 34 * u;
    const ay = py + 30 * u;
    const mkArrow = (id: HudAction, cx: number, dir: -1 | 1): void => {
      const hovered = this.hover === id;
      inkArrow(
        ctx,
        cx,
        ay,
        asz * (hovered ? 1.12 : 1),
        dir,
        hovered ? css(CINNABAR, 0.95) : KIT.ink,
        180 + dir,
      );
      const tr = Math.max(asz, this.tapMin / 2);
      this.buttons.push({
        id,
        r: { x: cx - tr, y: ay - tr, w: tr * 2, h: tr * 2 },
      });
    };
    mkArrow('review-prev', px + 52 * u, -1);
    mkArrow('review-next', px + pw - 96 * u, 1);

    // ply counter  "12/24" — latin serif digits over a painted slash in
    // zh (digits are the latin voice), plain serif line in EN
    const en = getLang() === 'en';
    const total = s.moves.length;
    const counter = `${s.reviewPly}`;
    const cs = 21 * u;
    if (en) {
      latinText(ctx, `${counter} / ${total}`, px + pw / 2 - 36 * u, ay, 19 * u, {
        color: KIT.ink,
        baseline: 'middle',
      });
    } else {
      const cx0 = px + pw / 2 - 60 * u;
      let cx = cx0;
      cx += latinText(ctx, counter, cx, ay, cs, {
        color: KIT.ink,
        baseline: 'middle',
      });
      inkStroke(
        ctx,
        [
          [cx + 6 * u, ay + cs * 0.45],
          [cx + 16 * u, ay - cs * 0.5],
        ],
        2 * u,
        KIT.inkSoft,
        182,
        0.8,
      );
      latinText(ctx, String(total), cx + 22 * u, ay, cs, {
        color: KIT.inkSoft,
        baseline: 'middle',
      });
    }

    // annotation stamp for current move (EN: the word lands beside the
    // stamp, which stays as the vermilion mark)
    const ann = this.annotationOf(s.reviewRecord);
    if (ann) {
      const stampR = sealStamp(ctx, ann.ch, px + pw / 2 + 76 * u, py + 12 * u, 38 * u, {
        seed: 175,
        mode: 'yang',
        charColor: ann.color,
        alpha: 0.96,
      });
      if (en && s.reviewRecord?.quality) {
        const wordKey =
          s.reviewRecord.quality === 'strong'
            ? 'review.brilliant'
            : s.reviewRecord.quality === 'inaccuracy'
              ? 'review.inaccuracy'
              : 'review.blunder';
        latinText(ctx, t(wordKey), stampR.x + stampR.w + 9 * u, stampR.y + stampR.h / 2, 14 * u, {
          color: ann.color,
          weight: 600,
          baseline: 'middle',
        });
      }
    }
    // current move label left of counter
    if (s.reviewRecord) {
      const color = s.reviewRecord.side === RED ? css(CINNABAR, 0.95) : KIT.ink;
      if (en) {
        latinText(ctx, wxfLabelOfRecord(s.reviewRecord), px + pw / 2 - 200 * u, ay, 21 * u, {
          color,
          weight: 600,
          baseline: 'middle',
        });
      } else {
        kaiText(ctx, s.reviewRecord.label, px + pw / 2 - 200 * u, ay - 13 * u, 24 * u, color, {
          jitterSeed: 73,
        });
      }
    }

    // engine variation row — a labelled, visually subordinate suggestion
    // line (small 佳 seal, smaller muted glyphs, no second ply counter so
    // it cannot be misread as a second position)
    if (this.bestLineLabels.length) {
      const ls = 14 * u;
      const ly = py + ph - 26 * u;
      sealStamp(ctx, '佳', px + 42 * u, ly - 4 * u, 21 * u, {
        seed: 176,
        mode: 'yang',
        alpha: 0.88,
      });
      let lx = px + 42 * u + 21 * u + 4 * u;
      if (en) {
        // 佳 keeps its stamp; the EN row names it and sets serif labels
        lx += latinText(ctx, t('review.bestLine'), lx + 8 * u, ly + 1 * u, 11.5 * u, {
          color: css(GOLD_DEEP, 0.9),
          weight: 600,
          italic: true,
        });
        lx += 8 * u;
        for (let i = 0; i < Math.min(4, this.bestLineLabels.length); i++) {
          const { label, side } = this.bestLineLabels[i];
          const color = side === RED ? css(CINNABAR, 0.8) : css(INK, 0.68);
          lx += latinText(ctx, label, lx + 8 * u, ly, 13.5 * u, { color });
          lx += 10 * u;
        }
      } else {
        for (let i = 0; i < Math.min(4, this.bestLineLabels.length); i++) {
          const { label, side } = this.bestLineLabels[i];
          const color = side === RED ? css(CINNABAR, 0.72) : css(INK, 0.62);
          lx += kaiText(ctx, label, lx + 8 * u, ly, ls, color, {
            jitterSeed: 75 + i,
            gap: 1.4 * u,
          });
          lx += 15 * u;
        }
      }
    }

    // analysis progress — quiet gold fill line only (numbers would fight
    // the main ply counter above)
    if (this.analysisTotal > 0 && this.analysisDone < this.analysisTotal) {
      const barW = 62 * u;
      const fx0 = px + pw - 118 * u;
      const fy = py + ph - 22 * u;
      const k = this.analysisDone / Math.max(1, this.analysisTotal);
      inkStroke(
        ctx,
        [
          [fx0, fy],
          [fx0 + barW, fy],
        ],
        1.2 * u,
        css(INK, 0.22),
        208,
        0.5,
      );
      if (k > 0.02) {
        inkStroke(
          ctx,
          [
            [fx0, fy],
            [fx0 + barW * k, fy],
          ],
          2.2 * u,
          css(GOLD_DEEP, 0.85),
          209,
          0.7,
        );
      }
    }

    // exit — ink cross top-right, sized to be an easy target
    const ex = px + pw - 24 * u;
    const ey = py + 20 * u;
    const ehov = this.hover === 'review-exit';
    inkStroke(
      ctx,
      [
        [ex - 10 * u, ey - 10 * u],
        [ex + 10 * u, ey + 10 * u],
      ],
      3 * u,
      ehov ? css(CINNABAR, 0.95) : KIT.inkSoft,
      190,
      0.8,
    );
    inkStroke(
      ctx,
      [
        [ex + 10 * u, ey - 10 * u],
        [ex - 10 * u, ey + 10 * u],
      ],
      3 * u,
      ehov ? css(CINNABAR, 0.95) : KIT.inkSoft,
      191,
      0.8,
    );
    const etr = Math.max(22 * u, this.tapMin / 2);
    this.buttons.push({
      id: 'review-exit',
      r: { x: ex - etr, y: ey - etr, w: etr * 2, h: etr * 2 },
    });
  }
}
