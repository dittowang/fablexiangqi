/**
 * Seal glyph guard — every registered glyph must have stroke data and must
 * actually put ink down when drawn at 24px (no blank/degenerate glyphs),
 * and every character the HUD/board vocabulary uses must be registered.
 *
 * Runs the real drawGlyph/paintStroke path against a recording stub 2D
 * context, so a glyph whose strokes collapse (all dots off-box, empty
 * polylines) fails here before it ever ships blank to a capture.
 */
import { describe, expect, it } from 'vitest';
import { drawGlyph, glyphKeys, hasGlyph } from '../src/hud/sealGlyphs';

/** minimal recording stand-in for CanvasRenderingContext2D */
interface Recorded {
  inkOps: number;
  points: [number, number][];
}

function makeStubCtx(rec: Recorded): CanvasRenderingContext2D {
  const track = (x: number, y: number): void => {
    rec.points.push([x, y]);
  };
  const stub = {
    strokeStyle: '',
    fillStyle: '',
    lineCap: 'round',
    lineJoin: 'round',
    lineWidth: 1,
    beginPath: () => {},
    moveTo: track,
    lineTo: (x: number, y: number) => {
      track(x, y);
      rec.inkOps++;
    },
    arc: (x: number, y: number) => {
      track(x, y);
      rec.inkOps++;
    },
    stroke: () => {},
    fill: () => {},
    strokeRect: () => {
      // unknown-glyph fallback box — counts as ink but is flagged separately
      rec.inkOps++;
    },
  };
  return stub as unknown as CanvasRenderingContext2D;
}

/** every character painted by Hud.ts / notation.ts / board.ts */
const USED_VOCAB =
  '一二三四五六七八九0123456789' +
  '進退平前後中' +
  '帥將仕士相象馬傌車俥炮砲兵卒' +
  '楚河漢界汉' +
  '争霸' + // menu title 《楚汉争霸》
  '勝敗和妙缓失佳' +
  '悔棋提示复盘新局音跳过' +
  '图鉴规' + // codex 图鉴 / rules 棋规 seals + 棋子图鉴 title
  '初高死毙困长投子' +
  '将帅马车进后胜败'; // simplified aliases used via move labels/UI

describe('seal glyph registry', () => {
  it('covers every character the HUD and board vocabulary uses', () => {
    const missing = [...USED_VOCAB].filter((ch) => !hasGlyph(ch));
    expect(missing).toEqual([]);
  });

  it('every registered glyph renders non-empty, in-box ink at 24px', () => {
    const SIZE = 24;
    for (const key of glyphKeys()) {
      const rec: Recorded = { inkOps: 0, points: [] };
      drawGlyph(makeStubCtx(rec), key, 0, 0, SIZE, { jitter: 0 });
      // real ink was laid down (several segments, not a lone dot)
      expect(rec.inkOps, `glyph ${key} is blank/degenerate`).toBeGreaterThan(3);
      // and it stays inside a sane em box (allow bleed for jitter/taper)
      for (const [x, y] of rec.points) {
        expect(Number.isFinite(x) && Number.isFinite(y), `glyph ${key} has NaN geometry`).toBe(
          true,
        );
        expect(x, `glyph ${key} ink far left of box`).toBeGreaterThan(-SIZE * 0.3);
        expect(x, `glyph ${key} ink far right of box`).toBeLessThan(SIZE * 1.3);
        expect(y, `glyph ${key} ink far above box`).toBeGreaterThan(-SIZE * 0.3);
        expect(y, `glyph ${key} ink far below box`).toBeLessThan(SIZE * 1.3);
      }
    }
  });
});
