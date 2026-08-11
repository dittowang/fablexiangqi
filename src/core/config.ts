/**
 * Global numeric configuration — board metrics, unit scale table, timing,
 * camera presets. Tunable by critics; keep every magic number here.
 *
 * World frame: board plane is XZ, +Y up. File x maps to world X
 * (Red's left = -X), rank y maps to world -Z (Red at +Z, near the default
 * camera; Black far). World origin = board center (between rank 4 and 5,
 * file 4).
 */
import { FILES, RANKS } from './types';

export const BOARD = {
  /** distance between adjacent intersections, world units */
  spacing: 1.0,
  /** margin from outer grid line to table edge */
  margin: 0.85,
  /** table top surface world Y */
  surfaceY: 0,
  /** table apron depth below surface */
  tableThickness: 0.55,
  /** sunken river channel depth */
  riverDepth: 0.07,
  /** piece base: octagonal plinth */
  baseRadius: 0.30,
  baseHeight: 0.09,
};

/** file x, rank y → world position on board surface */
export function boardToWorld(x: number, y: number): { x: number; z: number } {
  return {
    x: (x - (FILES - 1) / 2) * BOARD.spacing,
    z: ((RANKS - 1) / 2 - y) * BOARD.spacing,
  };
}

/**
 * Per-unit scale: human-figure height in world units (soldier ≈ 0.60 tall
 * next to a 1.0 intersection spacing). For mounted/vehicle units the value
 * is total assembly height; width dominance comes from the unit design.
 * STARTING VALUES — tune against captured frames until silhouette value
 * reads at the default camera.
 */
export type UnitSizeKey =
  | 'soldier'
  | 'advisor'
  | 'general'
  | 'cannon'
  | 'horse'
  | 'elephant'
  | 'chariot';

export const UNIT_SCALE: Record<UnitSizeKey, number> = {
  soldier: 0.62,
  advisor: 0.76,
  general: 1.12, // + platform
  cannon: 1.02,
  horse: 1.22,
  elephant: 1.5,
  chariot: 1.6,
};

/** Movement speeds, world units / s */
export const MOVE_SPEED: Record<UnitSizeKey, number> = {
  // humanoid speeds are GAIT-EXACT (strideHz × strideLen of their walk
  // params in game/UnitManager) so foot plants land on the plinth instead
  // of overreaching into air — the round-2 motion critic's stride defect
  soldier: 0.69,
  advisor: 0.49,
  general: 0.46,
  cannon: 1.2, // heavy timber drag
  horse: 3.2,
  elephant: 1.9,
  chariot: 3.4,
};

/**
 * Three-beat capture timing (seconds). Deliberately off round numbers.
 * beat1: approach+windup, beat2: contact (hold+flash), beat3: collapse+disperse.
 */
export const CAPTURE_TIMING = {
  windup: 0.53,
  contactHold: 0.045, // ~3 frames at 60
  flash: 0.09,
  collapse: 0.62,
  disperse: 1.15,
  cameraPush: 0.34,
  cameraReturn: 0.85,
};

export const CAMERA = {
  fov: 42,
  near: 0.1,
  far: 120,
  /** default orbit */
  defaultPitchDeg: 50,
  /** handheld PORTRAIT looks down harder. On a 9:19.5 screen the board's
   *  width binds the fit, so a 50° pitch leaves ~55% of the height empty and
   *  the board reads as a thin band. Steepening shortens the board's
   *  foreshortened depth, letting it fill the free rect — at the cost of
   *  seeing less of each figure's profile, which is why it stops at 58 and
   *  not at a top-down 70+ (the sculpted silhouettes are the art). */
  portraitPitchDeg: 58,
  /** fallback when no view frame has been published yet (see fit* below) */
  defaultDistance: 13.2,
  minDistance: 2.6,
  maxDistance: 24,
  minPitchDeg: 9,
  maxPitchDeg: 86,
  /** endgame drops low */
  endgamePitchDeg: 30,
  /** spring-damper stiffness/damping for orbit smoothing */
  stiffness: 42,
  damping: 11.8,
  /** drag feel: degrees of azimuth per full canvas-width drag (half-screen
   *  drag ≈ 120°) and degrees of pitch per full canvas-height drag */
  orbitDegPerScreenX: 240,
  orbitDegPerScreenY: 110,
  /** on release, recent drag velocity coasts this many extra seconds */
  flickCoastS: 0.12,
  /** cap on the coast nudge (radians) — synthetic/very fast flicks stay sane */
  flickMaxRad: 0.35,
  /** wheel zoom: distance ×= exp(deltaY · zoomExp); one 100-step mouse notch
   *  ≈ ×1.13. deltaY clamped to ±zoomMaxStep so momentum-scroll trackpad
   *  bursts can't teleport the dolly */
  zoomExp: 0.0012,
  zoomMaxStep: 240,
  /** pinch zoom: per-move ratio clamp so a jumped/synthetic touch pair can
   *  never teleport the dolly (the gesture is otherwise 1:1 with the finger
   *  spread — a pinch that doubles the span halves the distance) */
  pinchMaxStep: 1.6,
  /** input-lock watchdog: any lock older than this auto-releases */
  lockWatchdogS: 4,
  // -- aspect-aware framing (CameraRig.setViewFrame) ------------------------
  /** the board box the default framing must contain: half-extents from the
   *  board centre (outer grid lines are ±4 files / ±4.5 ranks at spacing 1)
   *  and the height of the tallest unit assembly standing on it */
  fitHalfX: 4,
  fitHalfZ: 4.5,
  fitTop: 1.5,
  /** painterly margin left around that box. The desktop value is calibrated
   *  so a 1500×940 window fits at exactly the historical defaultDistance
   *  13.2; a handheld trades margin for board size (a phone has none to
   *  spare). */
  fitPad: 1.22,
  fitPadHandheld: 1.1,
  /** zoom-out clamp relative to the fitted distance: on a narrow viewport
   *  the fit alone exceeds maxDistance, and the player must still be able to
   *  pull back past the whole board */
  fitMaxScale: 1.45,
  /** cap on the screen-space pan that centres the board inside the free
   *  rect (world units) — keeps the shadow cascade focus near the table */
  fitAimMax: 2.5,
};

export const INTRO = {
  /** both armies march in from off-screen, skippable */
  durationS: 10.5,
};

/** Match phase heuristics (GameController) */
export const PHASE = {
  developmentPlies: 10, // first N plies = development framing
  endgamePieceCount: 10, // ≤ N total pieces → endgame
};

/** Engine time budgets per difficulty, ms */
export const AI_TIME: Record<string, number> = {
  easy: 450,
  medium: 900,
  hard: 2600,
};

/** Renderer */
export const RENDER = {
  maxPixelRatio: 2,
  minPixelRatio: 1.1,
  /** rolling frame-time threshold (ms) beyond which DPR steps down */
  adaptiveBudgetMs: 15.5,
  shadowMapSize: 2048,
  cascades: 2,
};

/** Evaluation → annotation thresholds (centipoints lost vs engine best) */
export const ANNOTATE = {
  strongMaxLoss: 8,
  goodMaxLoss: 45,
  inaccuracyMaxLoss: 140,
  // beyond → blunder
};

export const STORAGE_KEY = 'fablexiangqi-v1';
