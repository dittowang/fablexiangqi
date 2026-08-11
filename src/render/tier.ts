/**
 * Render-tier profile — every device-dependent render setting in ONE table,
 * latched at boot from `core/device.ts` `renderTier()`.
 *
 * Why a table and not per-module constants: a phone GPU has a fraction of a
 * desktop's fill rate and bandwidth, and the gongbi pipeline is bandwidth
 * shaped — two full scene renders (normal+depth prepass, then an MSAA color
 * pass), plus a caster pass per shadow cascade, plus an inverted-hull draw
 * per unit mesh. Trading those off needs one place where the whole budget is
 * visible at once.
 *
 * ART CONTRACT (what may and may not be cut). The gongbi identity is the
 * quantized pigment bands and the ink/gold inverted-hull silhouette. Those
 * are NEVER tier-dependent. The negotiable parts are the *screen-space*
 * layers: MSAA (the hull already inks every silhouette) and the resolution
 * of the Sobel interior-crease pass.
 *
 * LATCHING. `renderTier()` latches on first read and never changes, so
 * render targets, MSAA sample counts and shadow maps are allocated exactly
 * once — resizes only change target dimensions, never their format.
 *
 * CAPTURE OVERRIDES (URL query, read once at module init, before any render
 * module reads the tier — this module is imported by composer/shadows/
 * adaptiveDpr, so its body runs before main.ts constructs anything):
 *
 *   ?tier=handheld|desktop   force the tier itself
 *   ?msaa=N                  color-target sample count
 *   ?prepass=S               normal+depth prepass scale vs the color target
 *   ?sobel=0|1               interior-line pass on/off
 *   ?shadowmap=N             shadow map edge in texels
 *   ?cascades=1|2            shadow cascade count
 *
 * These exist so one capture run can shoot both tiers and A/B a single lever
 * (the tier is latched at boot, so it can only be chosen before load).
 */
import { RENDER } from '../core/config';
import { forceRenderTier, renderTier, type RenderTier } from '../core/device';

export interface AdaptiveProfile {
  /** DPR ladder, descending; index 0 is the ceiling */
  ladder: readonly number[];
  /** seconds between ladder steps */
  cooldownS: number;
  /** frame-time EMA smoothing factor */
  emaAlpha: number;
}

export interface TierProfile {
  /** color-target MSAA samples (0 = none) */
  msaaSamples: number;
  /** normal+depth prepass resolution as a fraction of the color target */
  prepassScale: number;
  /** run the normal+depth prepass and the Sobel interior-line pass at all */
  sobel: boolean;
  /** shadow map edge, texels */
  shadowMapSize: number;
  /** shadow cascades (2 = tight near + whole-board far, 1 = whole board) */
  cascades: 1 | 2;
  adaptive: AdaptiveProfile;
}

const DESKTOP: TierProfile = {
  msaaSamples: 4,
  prepassScale: 1,
  sobel: true,
  shadowMapSize: RENDER.shadowMapSize, // 2048
  cascades: RENDER.cascades as 1 | 2, // 2
  adaptive: { ladder: [2.0, 1.75, 1.5, 1.25], cooldownS: 1.0, emaAlpha: 0.08 },
};

const HANDHELD: TierProfile = {
  // MSAA off: the inverted hull already lays deep ink over every silhouette
  // at 2.2 device px, which is what MSAA was smoothing. 4 samples of a
  // full-screen color+depth target is the single largest bandwidth item on a
  // tiler after the scene passes themselves.
  msaaSamples: 0,
  // No interior-line pass. This is the expensive one and the decision was
  // made against captured frames, not from theory:
  //
  //   - The prepass is a WHOLE extra scene render: at the phone viewport it
  //     is 358 of the frame's 1011 draw calls and 344k of its 1.02M
  //     triangles (every SkinnedMesh gets skinned an extra time), on top of
  //     a full-screen normal+depth target and 18 texture fetches per pixel
  //     in the composite.
  //   - A HALF-RES prepass was captured as the middle option and rejected:
  //     the lamellar plate grid is a sub-texel feature at half resolution,
  //     so half-res loses exactly the same interior creases that turning the
  //     pass off loses, while still paying the whole geometry pass. (Before
  //     the threshold renormalization it also washed curved panels in ink.)
  //     There is no middle option here: full-res or nothing.
  //   - What is lost at full zoom-in reads as SIMPLER, not broken: the
  //     quantized pigment bands still articulate the form, and the ink/gold
  //     inverted hull still owns every silhouette. At the framing the game
  //     is actually played on a phone the creases are sub-pixel regardless.
  //
  // prepassScale stays 1: if the pass is ever re-enabled on handheld
  // (`?sobel=1`) it must run at full resolution or it buys nothing.
  prepassScale: 1,
  sobel: false,
  // one whole-board cascade: at phone framing the board fills one cascade's
  // footprint anyway, and the second cascade costs a full caster pass.
  shadowMapSize: 1024,
  cascades: 1,
  // ceiling 1.5 instead of 2: a dpr-3 phone otherwise renders 2x the pixels
  // of its own native panel budget. Floor 0.8 gives the governor somewhere
  // to go before it starts dropping frames outright.
  // NOTE: the governor is fed rAF *deltas*, which floor at the display's
  // vsync period — a "tighter budget" below that period would only break
  // recovery, never speed up a step-down. Responsiveness therefore comes
  // from a 2.2x faster EMA and a 0.6s cooldown: ~0.6s per rung instead of
  // ~1.0s, so a struggling phone reaches its floor in ~1.8s.
  adaptive: { ladder: [1.5, 1.25, 1.0, 0.8], cooldownS: 0.6, emaAlpha: 0.18 },
};

const PROFILES: Record<RenderTier, TierProfile> = { desktop: DESKTOP, handheld: HANDHELD };

// ---------------------------------------------------------------------------
// boot-time capture overrides — must run before ANY render module reads the
// tier, which is guaranteed because those modules import this one
// ---------------------------------------------------------------------------
function queryOverrides(): void {
  if (typeof location === 'undefined') return;
  const q = new URLSearchParams(location.search);
  const forced = q.get('tier');
  if (forced === 'handheld' || forced === 'desktop') forceRenderTier(forced);

  const p = PROFILES[renderTier()];
  const num = (key: string): number | null => {
    const v = q.get(key);
    if (v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const msaa = num('msaa');
  if (msaa !== null) p.msaaSamples = msaa;
  const prepass = num('prepass');
  if (prepass !== null && prepass > 0) p.prepassScale = prepass;
  const sobel = q.get('sobel');
  if (sobel !== null) p.sobel = sobel !== '0' && sobel !== 'off' && sobel !== 'false';
  const shadowmap = num('shadowmap');
  if (shadowmap !== null && shadowmap > 0) p.shadowMapSize = shadowmap;
  const cascades = num('cascades');
  if (cascades === 1 || cascades === 2) p.cascades = cascades;
}
queryOverrides();

/** The active tier's profile. Latched — safe to read at construction time. */
export function tierProfile(): TierProfile {
  return PROFILES[renderTier()];
}

/** DPR ceiling for the active tier (ladder index 0). */
export function maxPixelRatio(): number {
  return tierProfile().adaptive.ladder[0];
}

// ---------------------------------------------------------------------------
// objective cost reporting — the numbers that transfer across devices.
// Deliberately NOT a frame rate: a headless Chromium on a desktop GPU cannot
// measure a phone's frame time, and pretending otherwise is a lie.
// ---------------------------------------------------------------------------
export interface RenderStatsSource {
  /** color target device px + sample count + prepass px, from the composer */
  composer?: () => {
    colorPx: number;
    msaaSamples: number;
    prepassPx: number;
    canvasPx: number;
    dpr: number;
    scenePasses: number;
    meshes: { visible: number; hull: number; caster: number };
    camera: { x: number; y: number; z: number; fov: number; aspect: number };
  };
  /** shadow texels + caster passes, from the cascade rig */
  shadows?: () => { mapSize: number; cascades: number; shadowTexels: number };
  /** verification: opt every scene mesh into shadow casting (see shadows.ts) */
  attachShadows?: () => boolean;
}

const sources: RenderStatsSource = {};

/** Modules self-register their live numbers here (see composer / shadows). */
export function registerRenderStats(s: RenderStatsSource): void {
  Object.assign(sources, s);
}

export function renderStats(): Record<string, unknown> {
  const p = tierProfile();
  const c = sources.composer?.();
  const s = sources.shadows?.();
  const scenePasses = (c?.scenePasses ?? 0) + (s?.cascades ?? 0);
  return {
    tier: renderTier(),
    profile: {
      msaaSamples: p.msaaSamples,
      prepassScale: p.prepassScale,
      sobel: p.sobel,
      shadowMapSize: p.shadowMapSize,
      cascades: p.cascades,
      dprLadder: [...p.adaptive.ladder],
    },
    dpr: c?.dpr ?? null,
    /** full scene-geometry passes per frame: shadow casters + prepass + color */
    scenePasses,
    scenePassBreakdown: {
      shadowCaster: s?.cascades ?? 0,
      normalDepthPrepass: c && c.prepassPx > 0 ? 1 : 0,
      color: c ? 1 : 0,
    },
    /** render-target pixels written per frame, by target */
    pixels: {
      color: c?.colorPx ?? 0,
      colorSamples: (c?.colorPx ?? 0) * Math.max(1, c?.msaaSamples ?? 1),
      prepass: c?.prepassPx ?? 0,
      canvas: c?.canvasPx ?? 0,
      total: (c?.colorPx ?? 0) + (c?.prepassPx ?? 0) + (c?.canvasPx ?? 0),
    },
    shadowTexels: s?.shadowTexels ?? 0,
    /** visible meshes / of those, inverted hulls / of those, shadow casters */
    meshes: c?.meshes ?? null,
    /** A/B validity check: two tiers are only comparable at the same pose */
    camera: c?.camera ?? null,
  };
}

// ---------------------------------------------------------------------------
// __fx.debug.render surface. main.ts installs window.__fx synchronously in
// its own module body, which runs AFTER every module it imports — so a
// microtask scheduled from here always lands after it. render/debugStage.ts
// merges into whatever this leaves behind.
// ---------------------------------------------------------------------------
function installDebug(): void {
  const w = window as unknown as {
    __fx?: { debug: Record<string, unknown> };
  };
  if (!w.__fx) return;
  const existing = (w.__fx.debug.render ?? {}) as Record<string, unknown>;
  w.__fx.debug.render = {
    ...existing,
    tier: () => renderTier(),
    profile: () => tierProfile(),
    stats: () => renderStats(),
    attachShadows: () => sources.attachShadows?.() ?? false,
    /**
     * Flip the tier at runtime. Deliberately returns a warning rather than
     * pretending to work: the pipeline's render targets, MSAA sample count
     * and shadow maps were built once from the tier at boot, so anything
     * already constructed keeps the old settings. To shoot both tiers a
     * scenario must RELOAD with `?tier=handheld|desktop` — see
     * tools/scenarios/tier-ab.mjs, which does exactly that.
     */
    forceTier: (t: RenderTier | null) => {
      forceRenderTier(t);
      return `tier latch set to ${t}; already-built render targets keep the ` +
        `previous tier — reload with ?tier=${t ?? ''} to apply it for real`;
    },
  };
}

if (typeof window !== 'undefined') {
  queueMicrotask(installDebug);
  // belt and braces if module evaluation order ever changes
  setTimeout(installDebug, 0);
}
