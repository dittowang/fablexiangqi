/**
 * Seal glyph guard — ART REGISTER ONLY.
 *
 * The hand-authored registry is retired for UI text (every interface hanzi
 * renders through the system Kaiti stack in hud/paintKit.ts); the only
 * remaining consumer is world art: the river slab inscriptions in
 * scene/board.ts makeSlabTexture, which draw the researched 说文小篆
 * display variants 楚@slab / 漢@slab plus 河 / 界 (the @slab-suffixed key
 * is preferred; the plain key is the fallback the slab painter uses).
 *
 * Runs the real drawGlyph/paintStroke path against a recording stub 2D
 * context, so an art glyph whose strokes collapse (all dots off-box,
 * empty polylines) fails here before it ever ships blank to a capture.
 */
import { describe, expect, it } from 'vitest';
import { drawGlyph, hasGlyph } from '../src/hud/sealGlyphs';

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

/**
 * Every glyph key a world-art consumer still draws:
 * scene/board.ts slab faces — 楚河 / 漢界 with @slab display variants.
 */
const ART_GLYPHS = ['楚@slab', '漢@slab', '河', '界'];

describe('seal glyph art register (river slabs)', () => {
  it('registers every slab inscription key', () => {
    const missing = ART_GLYPHS.filter((k) => !hasGlyph(k));
    expect(missing).toEqual([]);
  });

  it('every slab art glyph renders non-empty, in-box ink at 24px', () => {
    const SIZE = 24;
    for (const key of ART_GLYPHS) {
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
