/**
 * Army design language.
 *
 * Han 汉 — 汉代陶俑 gravity. Square right-angled construction, level
 * shoulder shelf, broad and settled, big square lamellar plates in level
 * courses, 回纹 meander ornament, straight weapons, tight short war-skirt,
 * cinnabar lacquer over ochre cloth.
 *
 * Chu 楚 — 楚漆器 elasticity. S-curve silhouette, sloped shoulders and
 * curled terminations, small scales in staggered diagonal overlap, 卷云纹
 * scrollwork, curved blades, long sleeves with a sash and rear streamers,
 * ink lacquer with gold contour over azurite cloth.
 *
 * The unit CONCEPT never changes across armies (a 炮 is a trebuchet on both
 * sides, a 象 is an elephant on both sides) and piece-type readability
 * outranks army readability — these fields tune proportion, ornament and
 * terminations, never what a piece is.
 *
 * `square` is retained as the legacy silhouette flag (`square === (line ===
 * 'square')`); the other twelve unit builders still branch on it and must
 * stay byte-identical in output until they are rebuilt in turn.
 */
import type { MaterialFamily } from '../core/palette';

/** Proportion multipliers applied on top of a unit's base proportions. */
export interface ArmyProportions {
  /** figure height */
  height: number;
  /** shoulder joint separation */
  shoulder: number;
  /** distance between the feet */
  stance: number;
  /** ground→hip as a fraction of height: low centre vs lifted centre */
  legFrac: number;
  /** lead foot: right leg chain set forward, as a fraction of height */
  leadFoot: number;
}

/** Lamellar construction — the single loudest armour difference. */
export interface ArmyPlate {
  /** plates per course around the torso */
  count: number;
  /** plate height, fraction of figure height */
  height: number;
  /** bottom-width taper (1 = rectangular) */
  taper: number;
  /** corner chamfer fraction of min(w,h) */
  chamfer: number;
  /** outward tilt of the plate bottoms */
  flare: number;
  /** per-plate roll — diagonal overlap */
  roll: number;
  /** alternating course offset, fraction of plate height */
  stagger: number;
}

export interface Army {
  id: 'han' | 'chu';
  lacquer: MaterialFamily;
  cloth: MaterialFamily;
  /** secondary cloth (banners, caparisons) */
  clothAlt: MaterialFamily;
  horse: MaterialFamily;
  /** LEGACY square/angular shape flag — read by the not-yet-rebuilt units */
  square: boolean;

  /** silhouette language */
  line: 'square' | 'curve';
  /** section corner exponent for torso fronts: <1 flattens toward planes */
  planeK: number;
  /** shoulder fall-away, fraction of height (0 = level Han shelf) */
  shoulderSlope: number;
  /** sleeves run to the wrist rather than mid-forearm */
  longSleeve: boolean;
  /** face register */
  facialHair: 'moustache' | 'none';
  /** low-relief ornament family */
  motif: 'hui' | 'cloud';
  /** blade curvature: 0 straight, 1 fully curved */
  curve: number;
  prop: ArmyProportions;
  plate: ArmyPlate;
}

export const HAN: Army = {
  id: 'han',
  lacquer: 'lacquerRed',
  cloth: 'clothRed',
  clothAlt: 'clothRed',
  horse: 'horsePale',
  square: true,

  line: 'square',
  planeK: 0.72,
  shoulderSlope: 0,
  longSleeve: false,
  facialHair: 'moustache',
  motif: 'hui',
  curve: 0,
  prop: { height: 0.97, shoulder: 1.08, stance: 1.22, legFrac: 0.442, leadFoot: 0 },
  plate: {
    count: 7,
    height: 0.082,
    taper: 0.99,
    chamfer: 0.16,
    flare: 0.08,
    roll: 0,
    stagger: 0,
  },
};

export const CHU: Army = {
  id: 'chu',
  lacquer: 'lacquerBlack',
  cloth: 'clothBlue',
  clothAlt: 'clothGreen',
  horse: 'horseDark',
  square: false,

  line: 'curve',
  planeK: 0.95,
  shoulderSlope: 0.026,
  longSleeve: true,
  facialHair: 'none',
  motif: 'cloud',
  curve: 1,
  prop: { height: 1.04, shoulder: 0.94, stance: 0.84, legFrac: 0.474, leadFoot: 0.042 },
  plate: {
    count: 13,
    height: 0.055,
    taper: 0.80,
    chamfer: 0.36,
    flare: 0.22,
    roll: 0.30,
    stagger: 0.30,
  },
};
