/**
 * Bases — the octagonal plinth every unit stands on (BOARD.baseRadius /
 * baseHeight, army lacquer ring, engraved top roundel placeholder for the
 * seal character), and the general's two-step command dais.
 */
import * as THREE from 'three';
import { BOARD } from '../../core/config';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import { facetedLathe, ring, shaft, xf } from './common';

/** Octagonal plinth at unit origin; top face at y = BOARD.baseHeight. */
export function addPlinth(asm: UnitAssembler, army: Army, bone: THREE.Bone): void {
  const R = BOARD.baseRadius;
  const H = BOARD.baseHeight;
  // stone body — chamfered octagon, flat facet facing +Z
  const body = facetedLathe(
    [
      [0, 0],
      [R * 0.98, 0],
      [R, H * 0.16],
      [R, H * 0.42],
      [R * 0.9, H * 0.6],
      [R * 0.87, H],
      [R * 0.66, H],
    ],
    8,
    Math.PI / 8,
  );
  asm.rigid('stone', body, bone);
  // army lacquer ring band
  const band = facetedLathe(
    [
      [R * 1.0, H * 0.42],
      [R * 1.04, H * 0.52],
      [R * 0.92, H * 0.66],
    ],
    8,
    Math.PI / 8,
  );
  asm.rigid(army.lacquer, band, bone);
  // engraved top roundel placeholder — recessed ivory disc + concentric
  // groove. Profile runs OUTER→CENTER so the lathe's up-facing surfaces
  // actually face +Y (center-out winding flipped every face downward: the
  // plinth top was invisible from above, reading as a see-through hole in
  // silhouette mode and letting the ground show through the base in-game).
  const roundel = facetedLathe(
    [
      [R * 0.66, H * 1.0],
      [R * 0.65, H * 1.0],
      [R * 0.62, H * 0.86],
      [R * 0.58, H * 0.94],
      [R * 0.45, H * 0.94],
      [R * 0.42, H * 0.88],
      [0, H * 0.88],
    ],
    8,
    Math.PI / 8,
  );
  asm.rigid('ivory', roundel, bone);
  // gold inlay band lying flat in the roundel recess — wide enough to
  // survive minification at the far ranks (the old thin raised rim crossed
  // the recess lip and dissolved into a scatter of gold dots at distance)
  const rim = ring(R * 0.515, R * 0.055, 8, H * 0.05);
  xf(rim, { p: [0, H * 0.905, 0] });
  asm.rigid('gold', rim, bone);
}

export const DAIS = {
  step1R: 0.255,
  step2R: 0.195,
  stepH: 0.06,
};

/**
 * General's command dais on top of the plinth: two steps (Han square,
 * Chu octagonal), corner posts with gold caps. Returns the standing
 * height (top surface y).
 */
export function addDais(asm: UnitAssembler, army: Army, bone: THREE.Bone): number {
  const base = BOARD.baseHeight;
  const seg = army.square ? 4 : 8;
  const phase = army.square ? Math.PI / 4 : Math.PI / 8;
  let y = base;
  for (const [r, h] of [
    [DAIS.step1R, DAIS.stepH],
    [DAIS.step2R, DAIS.stepH],
  ] as [number, number][]) {
    const step = facetedLathe(
      [
        [r, 0],
        [r, h * 0.72],
        [r * 0.92, h],
        [0, h],
      ],
      seg,
      phase,
    );
    xf(step, { p: [0, y, 0] });
    asm.rigid('timber', step, bone);
    // lacquer edge trim
    const trim = facetedLathe(
      [
        [r * 1.01, h * 0.6],
        [r * 1.03, h * 0.78],
        [r * 0.94, h * 1.02],
      ],
      seg,
      phase,
    );
    xf(trim, { p: [0, y, 0] });
    asm.rigid(army.lacquer, trim, bone);
    y += h;
  }
  // corner posts on the lower step
  const n = army.square ? 4 : 4;
  for (let i = 0; i < n; i++) {
    const phi = (i / n) * Math.PI * 2 + Math.PI / 4;
    const r = DAIS.step1R * 0.88;
    const post = shaft(0.014, 0.12, army.square ? 4 : 6, 1);
    xf(post, { p: [Math.sin(phi) * r, base + DAIS.stepH + 0.05, Math.cos(phi) * r] });
    asm.rigid(army.lacquer, post, bone);
    const cap = facetedLathe([[0, 0], [0.02, 0.008], [0.016, 0.02], [0, 0.028]], army.square ? 4 : 6, army.square ? Math.PI / 4 : 0);
    xf(cap, { p: [Math.sin(phi) * r, base + DAIS.stepH + 0.11, Math.cos(phi) * r] });
    asm.rigid('gold', cap, bone);
  }
  return y;
}
