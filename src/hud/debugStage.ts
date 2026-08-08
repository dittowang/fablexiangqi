/**
 * HUD debug stage (?hud=1) — mounts the Hud over the placeholder scene with
 * a fabricated mid-game state driver, for capture-based iteration.
 *
 * URL params:
 *   &screen=menu|play|check|end|review|glyphs   (default play)
 *
 * `glyphs` renders the seal glyph sheet: every authored glyph at 96px+
 * with a small system-font reference underneath (debug-only) so captures
 * can verify legibility char by char.
 */
import { bus } from '../core/events';
import { fxHooks, type MountContext } from '../core/hooks';
import { parseFen, START_FEN } from '../core/notation';
import {
  BLACK,
  RED,
  sq,
  type GameResult,
  type MoveQuality,
  type Piece,
  type RecordedMove,
  type Side,
} from '../core/types';
import { Hud } from './Hud';
import { buildLabel } from './notation';
import { drawGlyph, glyphKeys } from './sealGlyphs';

// ---------------------------------------------------------------------------
// fabricated game — a plausible opening, applied on a real board tracker so
// buildLabel sees honest positions (tandem, captures included)
// ---------------------------------------------------------------------------

interface ScriptMove {
  from: [number, number];
  to: [number, number];
  check?: boolean;
}

const SCRIPT: ScriptMove[] = [
  { from: [7, 2], to: [4, 2] }, // 炮二平五
  { from: [7, 9], to: [6, 7] }, // 馬8進7
  { from: [7, 0], to: [6, 2] }, // 傌二進三
  { from: [8, 9], to: [7, 9] }, // 車9平8
  { from: [8, 0], to: [7, 0] }, // 俥一平二
  { from: [1, 9], to: [2, 7] }, // 馬2進3
  { from: [2, 3], to: [2, 4] }, // 兵七進一
  { from: [6, 6], to: [6, 5] }, // 卒7進1
  { from: [7, 0], to: [7, 6] }, // 俥二進六
  { from: [7, 7], to: [8, 7] }, // 砲8平9
  { from: [7, 6], to: [6, 6], check: true }, // 俥二平三
  { from: [8, 7], to: [8, 8] }, // 砲9退1
  { from: [1, 0], to: [2, 2] }, // 傌八進七
  { from: [3, 9], to: [4, 8] }, // 士4進5
  { from: [1, 2], to: [0, 2] }, // 炮八平九
  { from: [7, 9], to: [7, 4] }, // 車8進5
  { from: [0, 0], to: [1, 0] }, // 俥九平八
  { from: [2, 9], to: [4, 7] }, // 象3進5
  { from: [6, 6], to: [6, 5] }, // 俥三退一 (captures 卒)
  { from: [7, 4], to: [4, 4] }, // 車8平5
  { from: [5, 0], to: [4, 1] }, // 仕四進五
  { from: [0, 9], to: [1, 9] }, // 車1平2
  { from: [0, 2], to: [0, 6] }, // 炮九進四 (captures 卒)
  { from: [1, 9], to: [1, 0], check: true }, // 車2進9 (captures 俥)
];

/** extra moves the driver appends live — includes a tandem 前炮 label */
const EXTRA: ScriptMove[] = [
  { from: [0, 6], to: [4, 6] }, // 炮九平五 → doubles cannons on file 五
  { from: [4, 4], to: [5, 4] }, // 車5平6
  { from: [4, 6], to: [4, 7], check: true }, // 前炮進一 (captures 象)
  { from: [6, 7], to: [7, 9] }, // 馬7退8
];

interface FakeGame {
  pieces: Piece[];
  records: RecordedMove[];
}

function buildFakeGame(script: ScriptMove[], evals: (i: number) => number): FakeGame {
  const pieces = parseFen(START_FEN).pieces.map((p) => ({ ...p }));
  const records: RecordedMove[] = [];
  const qualities: (MoveQuality | undefined)[] = [
    'good',
    'good',
    'strong',
    undefined,
    'good',
    'inaccuracy',
  ];
  for (let i = 0; i < script.length; i++) {
    const m = script[i];
    const from = sq(m.from[0], m.from[1]);
    const to = sq(m.to[0], m.to[1]);
    const mover = pieces.find((p) => p.alive && p.x === m.from[0] && p.y === m.from[1]);
    if (!mover) throw new Error(`fake script: no piece at ${m.from[0]},${m.from[1]} (ply ${i})`);
    const victim = pieces.find((p) => p.alive && p.x === m.to[0] && p.y === m.to[1]);
    const boardBefore = pieces.map((p) => ({ ...p }));
    const rec: RecordedMove = {
      move: { from, to, captured: victim ? victim.type : -1 },
      side: mover.side,
      type: mover.type,
      label: '',
      check: !!m.check,
      evalAfter: evals(i),
      quality: i > 5 ? qualities[i % qualities.length] : undefined,
    };
    rec.label = buildLabel(rec, boardBefore);
    if (victim) victim.alive = false;
    mover.x = m.to[0];
    mover.y = m.to[1];
    records.push(rec);
  }
  return { pieces, records };
}

// ---------------------------------------------------------------------------
// glyph sheet
// ---------------------------------------------------------------------------

function renderGlyphSheet(canvas: HTMLCanvasElement, page: number, cols = 3, only = ''): void {
  const dpr = Math.min(devicePixelRatio || 1, 2.5);
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = innerWidth;
  const H = innerHeight;
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(0, 0, W, H);

  // audit layout: every registry glyph, authored version DIRECTLY beside a
  // same-size system-font reference so structure can be compared stroke by
  // stroke. cols = pairs per row.
  // `only` splits per char, or on commas so display-variant ids (楚@slab) work
  const keys = only
    ? (only.includes(',') ? only.split(',') : [...only]).filter((k) => k.trim())
    : glyphKeys();
  const cellW = (W - 30) / cols;
  const size = Math.min((cellW - 36) / 2, cols <= 2 ? 400 : 220);
  const cellH = size + 34;
  const rowsPerPage = Math.max(1, Math.floor((H - 30) / cellH));
  const perPage = cols * rowsPerPage;
  const pages = Math.ceil(keys.length / perPage);
  const slice = keys.slice(page * perPage, (page + 1) * perPage);

  for (let i = 0; i < slice.length; i++) {
    const key = slice[i];
    const cx = 15 + (i % cols) * cellW;
    const cy = 12 + Math.floor(i / cols) * cellH;
    // faint cell frame + divider between authored and reference
    ctx.strokeStyle = 'rgba(107,95,80,0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx + 2, cy + 2, cellW - 6, cellH - 6);
    ctx.beginPath();
    ctx.moveTo(cx + 14 + size + 4, cy + 8);
    ctx.lineTo(cx + 14 + size + 4, cy + cellH - 8);
    ctx.stroke();
    // authored (left, ink)
    drawGlyph(ctx, key, cx + 10, cy + 6, size, {
      color: '#1a1410',
      jitterSeed: 3,
    });
    // debug-only reference: system font at the SAME size (right, red)
    ctx.fillStyle = 'rgba(110,32,24,0.9)';
    ctx.font = `${Math.round(size * 0.92)}px "Songti SC", "STSong", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText([...key][0], cx + 14 + size + 8 + size / 2, cy + 6 + size * 0.54);
    ctx.textBaseline = 'alphabetic';
  }
  ctx.fillStyle = 'rgba(26,20,16,0.6)';
  ctx.font = '13px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    `seal glyph audit — page ${page + 1}/${pages} — ${keys.length} glyphs (ink = authored, red = system reference)`,
    16,
    H - 6,
  );
}

// ---------------------------------------------------------------------------
// mount
// ---------------------------------------------------------------------------

export function mount(_ctx: MountContext): void {
  const canvas = document.getElementById('hud') as HTMLCanvasElement | null;
  if (!canvas) {
    console.error('hud debug stage: #hud canvas missing');
    return;
  }
  // main.ts hides #hud for the other debug stages; this stage draws on it
  canvas.style.display = '';
  const params = new URLSearchParams(location.search);
  const screen = params.get('screen') ?? 'play';

  if (screen === 'glyphs') {
    const page = parseInt(params.get('page') ?? '0', 10);
    const cols = parseInt(params.get('cols') ?? '3', 10);
    const only = params.get('only') ?? '';
    const paint = (): void => renderGlyphSheet(canvas, page, cols, only);
    fxHooks.updaters.add(paint);
    paint();
    const fx = (window as unknown as { __fx?: { debug: Record<string, unknown> } }).__fx;
    if (fx) fx.debug['hud'] = { mode: 'glyphs', page };
    return;
  }

  const hud = new Hud(canvas);
  const game = buildFakeGame(SCRIPT, (i) => Math.round(Math.sin(i * 0.7) * 180));

  // fabricate state per screen
  bus.emit('game:new', { difficulty: 'medium', resumed: false });
  const emitMoves = (upTo: number): void => {
    for (let i = 0; i < Math.min(upTo, game.records.length); i++) {
      const rec = game.records[i];
      bus.emit('move:made', {
        move: rec.move,
        piece: { id: 0, side: rec.side, type: rec.type, x: 0, y: 0, alive: true },
        captured: null,
        byAi: rec.side === BLACK,
        check: rec.check,
        record: rec,
      });
      // the HUD holds notation back until the choreography resolves
      bus.emit('move:animEnd', { move: rec.move });
    }
  };

  let extraGame: FakeGame | null = null;
  let extraIdx = 0;
  let t = 0;
  let lastAppend = 0;
  let thinkingPhase = false;
  /** when set (via debug hooks), the driver stops sweeping the eval */
  let evalLock: number | null = null;

  const driver = (dt: number): void => {
    t += dt;
    if (screen === 'play' || screen === 'check') {
      // eval sweeps -300..+300 (unless locked from the debug hooks)
      bus.emit('eval:update', {
        scoreCp: evalLock ?? Math.round(Math.sin(t * 0.35) * 300),
      });
      // thinking toggles
      const think = Math.sin(t * 0.55) > 0.15;
      if (think !== thinkingPhase) {
        thinkingPhase = think;
        if (think) bus.emit('ai:thinking', { depth: 8, scoreCp: 20, nodes: 120000 });
        else bus.emit('ai:done', {});
      }
      // phases cycle
      const phases = ['opening', 'development', 'middlegame', 'endgame'] as const;
      bus.emit('game:phase', { phase: phases[Math.floor(t / 6) % 4] });
      // append the extra tandem moves over time
      if (t - lastAppend > 5 && extraIdx < EXTRA.length) {
        lastAppend = t;
        if (!extraGame) extraGame = buildFakeGame([...SCRIPT, ...EXTRA], (i) => Math.round(Math.sin(i * 0.7) * 180));
        const rec = extraGame.records[SCRIPT.length + extraIdx];
        extraIdx++;
        bus.emit('move:made', {
          move: rec.move,
          piece: { id: 0, side: rec.side, type: rec.type, x: 0, y: 0, alive: true },
          captured: null,
          byAi: rec.side === BLACK,
          check: rec.check,
          record: rec,
        });
        bus.emit('move:animEnd', { move: rec.move });
        if (rec.check) {
          bus.emit('check', { side: (1 - rec.side) as Side, generalSquare: 0 });
        }
      }
    }
    hud.update(dt);
  };

  switch (screen) {
    case 'menu':
      hud.showMenu(true);
      break;
    case 'check':
      emitMoves(24);
      bus.emit('eval:update', { scoreCp: 120 });
      bus.emit('check', { side: BLACK, generalSquare: sq(4, 9) });
      break;
    case 'end': {
      emitMoves(24);
      const result: GameResult = { winner: RED, reason: 'checkmate' };
      bus.emit('game:end', { result });
      hud.showEnd(); // in the real game integration reveals this post-finale
      break;
    }
    case 'review': {
      emitMoves(24);
      bus.emit('review:enter', {});
      const ply = 18;
      bus.emit('review:step', { ply, record: game.records[ply - 1] });
      hud.setBestLineLabels([
        { label: '俥三退一', side: RED },
        { label: '車5平6', side: BLACK },
        { label: '傌七進六', side: RED },
      ]);
      hud.setAnalysisProgress(11, 24);
      break;
    }
    case 'intro':
      emitMoves(6);
      bus.emit('intro:start', {});
      break;
    default:
      emitMoves(24);
      bus.emit('eval:update', { scoreCp: 40 });
      break;
  }

  fxHooks.updaters.add(driver);

  // pointer wiring (integration will route these in the real game)
  addEventListener('pointermove', (e: PointerEvent) => hud.pointerMove(e.clientX, e.clientY));
  addEventListener('pointerdown', (e: PointerEvent) => hud.pointerDown(e.clientX, e.clientY));
  addEventListener('pointerup', (e: PointerEvent) => {
    const action = hud.pointerUp(e.clientX, e.clientY);
    if (!action) return;
    switch (action) {
      case 'takeback':
        bus.emit('move:undone', { plies: 2 });
        break;
      case 'hint':
        bus.emit('hint', { move: { from: 0, to: 1, captured: -1 } });
        break;
      case 'review':
        bus.emit('review:enter', {});
        break;
      case 'newgame':
      case 'end-new':
        bus.emit('game:new', { difficulty: hud.state.difficulty, resumed: false });
        emitMoves(0);
        break;
      case 'sound':
        bus.emit('ui:sound', { on: !hud.state.soundOn });
        break;
      case 'skip-intro':
        bus.emit('intro:end', { skipped: true });
        break;
      case 'menu-easy':
        bus.emit('game:new', { difficulty: 'easy', resumed: false });
        break;
      case 'menu-medium':
        bus.emit('game:new', { difficulty: 'medium', resumed: false });
        break;
      case 'menu-hard':
        bus.emit('game:new', { difficulty: 'hard', resumed: false });
        break;
      case 'menu-resume':
        bus.emit('game:new', { difficulty: hud.state.difficulty, resumed: true });
        break;
      case 'end-review':
        bus.emit('review:enter', {});
        break;
      case 'review-prev':
        bus.emit('review:step', {
          ply: Math.max(1, hud.state.reviewPly - 1),
          record: game.records[Math.max(0, hud.state.reviewPly - 2)] ?? null,
        });
        break;
      case 'review-next':
        bus.emit('review:step', {
          ply: Math.min(game.records.length, hud.state.reviewPly + 1),
          record: game.records[Math.min(game.records.length - 1, hud.state.reviewPly)] ?? null,
        });
        break;
      case 'review-exit':
        bus.emit('review:exit', {});
        break;
    }
  });

  // debug hooks for capture scenarios
  const fx = (window as unknown as { __fx?: { debug: Record<string, unknown> } }).__fx;
  if (fx) {
    fx.debug['hud'] = {
      setEval: (cp: number) => {
        evalLock = cp;
        bus.emit('eval:update', { scoreCp: cp });
      },
      unlockEval: () => {
        evalLock = null;
      },
      hover: (x: number, y: number) => hud.pointerMove(x, y),
      press: (x: number, y: number) => hud.pointerDown(x, y),
      release: (x: number, y: number) => hud.pointerUp(x, y),
      hitTest: (x: number, y: number) => hud.hitTest(x, y),
      setVisible: (on: boolean) => hud.setVisible(on),
      state: () => ({ ...hud.state, moves: hud.state.moves.length }),
    };
  }
}
