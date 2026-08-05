/**
 * Procedural keyframe DSL — the authoring layer every clip in the game is
 * built from. Poses are authored per bone as euler radians (+ optional
 * position OFFSET from the bone's rest local position), on a timeline of
 * keys with per-key easing (cubic-bezier presets incl. anticipate /
 * overshoot). buildClip() bakes the eased timeline to uniformly sampled
 * QuaternionKeyframeTrack / VectorKeyframeTrack so authored easing survives
 * the mixer's linear interpolation.
 *
 * CONVENTIONS (shared with characters agent via ARCHITECTURE bone names):
 * - Rig local frame: +Z forward (facing), +Y up, L-suffixed bones on +X.
 * - Rest pose: standing neutral, identity bone rotations; clips are
 *   rotation-driven so they replay on ANY proportions. Position tracks are
 *   OFFSETS from rest (rig.restPos), used only for root bob / collapse,
 *   amplitudes scaled by the subject's own measurements (leg length).
 * - Euler order 'XYZ'. Positive rot.x pitches the child chain toward -Z
 *   (backward) for a bone whose chain hangs down (-Y).
 * - Segment easing: the ease stored on a key shapes the segment ARRIVING at
 *   that key (previous key -> this key).
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Easing — cubic bezier presets
// ---------------------------------------------------------------------------

export type EaseName =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'anticipate' // dips below 0 first: back-coil before travel
  | 'overshoot' // passes 1 then settles: follow-through
  | 'snapIn' // very late acceleration — impact into a key (mass arriving)
  | 'snapOut'; // explosive start, long decay — strike leaving a key

export type EaseFn = (t: number) => number;

/** CSS-style cubic-bezier easing: control points (x1,y1),(x2,y2). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EaseFn {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // Newton–Raphson with bisection fallback to invert x(u) = t
    let u = t;
    for (let i = 0; i < 6; i++) {
      const x = sampleX(u) - t;
      const d = sampleDX(u);
      if (Math.abs(x) < 1e-5) return sampleY(u);
      if (Math.abs(d) < 1e-6) break;
      u -= x / d;
    }
    let lo = 0;
    let hi = 1;
    u = t;
    while (hi - lo > 1e-5) {
      if (sampleX(u) < t) lo = u;
      else hi = u;
      u = (lo + hi) / 2;
    }
    return sampleY(u);
  };
}

export const EASE: Record<EaseName, EaseFn> = {
  linear: (t) => t,
  easeIn: cubicBezier(0.42, 0, 1, 1),
  easeOut: cubicBezier(0, 0, 0.58, 1),
  easeInOut: cubicBezier(0.42, 0, 0.58, 1),
  anticipate: cubicBezier(0.62, -0.36, 0.36, 1),
  overshoot: cubicBezier(0.3, 1.42, 0.56, 1),
  snapIn: cubicBezier(0.7, 0.02, 0.95, 0.5),
  snapOut: cubicBezier(0.05, 0.6, 0.3, 1),
};

// ---------------------------------------------------------------------------
// Pose / timeline types
// ---------------------------------------------------------------------------

export interface BonePose {
  /** euler radians, order XYZ */
  rot?: [number, number, number];
  /** OFFSET from the bone's rest local position, world-scaled units */
  pos?: [number, number, number];
}

export type Pose = Record<string, BonePose>;

export interface PoseKey {
  /** seconds on the clip timeline */
  t: number;
  pose: Pose;
  /** easing of the segment arriving AT this key (default easeInOut) */
  ease?: EaseName;
}

/** Attack-family marker seconds embedded in clip.userData. */
export interface AttackMarkers {
  windupEnd: number;
  strike: number;
  recover: number;
}

export interface ClipSpec {
  name: string;
  duration: number;
  loop: boolean;
  keys: PoseKey[];
  /** attack-family markers → clip.userData */
  markers?: AttackMarkers;
  /** per-foot stance windows (seconds) → clip.userData.stanceWindows */
  stanceWindows?: Record<string, [number, number][]>;
  /** bake sample rate, default 60 */
  bakeHz?: number;
  /** free extra userData merged in */
  userData?: Record<string, unknown>;
}

/** Provides rest local positions so pos offsets replay on any proportions. */
export interface ClipRig {
  restPos(bone: string): [number, number, number] | null;
}

/** Build a ClipRig from a live skeleton root: current local positions = rest. */
export function rigFromObject(root: THREE.Object3D): ClipRig {
  const rest = new Map<string, [number, number, number]>();
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) rest.set(o.name, [o.position.x, o.position.y, o.position.z]);
  });
  return { restPos: (b) => rest.get(b) ?? null };
}

const ZERO_RIG: ClipRig = { restPos: () => null };

// ---------------------------------------------------------------------------
// Pose helpers
// ---------------------------------------------------------------------------

const LR_RE = /^(.*)(L|R)(\d*)$/;

/** Swap L/R bones and mirror across the rig's sagittal (YZ) plane. */
export function mirrorLR(pose: Pose): Pose {
  const out: Pose = {};
  for (const [bone, bp] of Object.entries(pose)) {
    const m = LR_RE.exec(bone);
    const name = m ? `${m[1]}${m[2] === 'L' ? 'R' : 'L'}${m[3]}` : bone;
    const nb: BonePose = {};
    if (bp.rot) nb.rot = [bp.rot[0], -bp.rot[1], -bp.rot[2]];
    if (bp.pos) nb.pos = [-bp.pos[0], bp.pos[1], bp.pos[2]];
    out[name] = nb;
  }
  return out;
}

/** Merge poses (later overrides per-bone channel). */
export function mergePose(...poses: Pose[]): Pose {
  const out: Pose = {};
  for (const p of poses)
    for (const [b, bp] of Object.entries(p)) {
      const cur = (out[b] ??= {});
      if (bp.rot) cur.rot = bp.rot;
      if (bp.pos) cur.pos = bp.pos;
    }
  return out;
}

/** Scale every channel of a pose (amplitude control). */
export function scalePose(pose: Pose, s: number): Pose {
  const out: Pose = {};
  for (const [b, bp] of Object.entries(pose)) {
    const nb: BonePose = {};
    if (bp.rot) nb.rot = [bp.rot[0] * s, bp.rot[1] * s, bp.rot[2] * s];
    if (bp.pos) nb.pos = [bp.pos[0] * s, bp.pos[1] * s, bp.pos[2] * s];
    out[b] = nb;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Baking
// ---------------------------------------------------------------------------

interface BoneChannelKey {
  t: number;
  ease: EaseName;
  rot?: THREE.Quaternion;
  pos?: [number, number, number];
}

const _e = new THREE.Euler();

function collectBoneKeys(spec: ClipSpec): Map<string, BoneChannelKey[]> {
  const map = new Map<string, BoneChannelKey[]>();
  const keys = [...spec.keys].sort((a, b) => a.t - b.t);
  for (const k of keys) {
    for (const [bone, bp] of Object.entries(k.pose)) {
      let list = map.get(bone);
      if (!list) {
        list = [];
        map.set(bone, list);
      }
      const entry: BoneChannelKey = { t: k.t, ease: k.ease ?? 'easeInOut' };
      if (bp.rot) {
        _e.set(bp.rot[0], bp.rot[1], bp.rot[2], 'XYZ');
        entry.rot = new THREE.Quaternion().setFromEuler(_e);
      }
      if (bp.pos) entry.pos = [...bp.pos];
      list.push(entry);
    }
  }
  return map;
}

/** channel = 'rot' | 'pos'; returns keys that define that channel. */
function channelKeys(list: BoneChannelKey[], ch: 'rot' | 'pos'): BoneChannelKey[] {
  return list.filter((k) => k[ch] !== undefined);
}

/**
 * Sample a channel at time t with wrap-around for loops. Returns eased
 * bracketing info: [k0, k1, easedT]. For hold regions easedT is 0 with
 * k0 === k1.
 */
function bracket(
  keys: BoneChannelKey[],
  t: number,
  duration: number,
  loop: boolean,
): [BoneChannelKey, BoneChannelKey, number] {
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (keys.length === 1) return [first, first, 0];
  if (!loop) {
    if (t <= first.t) return [first, first, 0];
    if (t >= last.t) return [last, last, 0];
  } else {
    // wrap segment: last -> first (+duration)
    if (t < first.t || t >= last.t) {
      const segLen = duration - last.t + first.t;
      if (segLen <= 1e-6) return [first, first, 0];
      const local = t >= last.t ? t - last.t : t + duration - last.t;
      const u = EASE[first.ease](Math.min(1, local / segLen));
      return [last, first, u];
    }
  }
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].t) {
      const k0 = keys[i - 1];
      const k1 = keys[i];
      const segLen = k1.t - k0.t;
      const u = segLen <= 1e-6 ? 1 : EASE[k1.ease]((t - k0.t) / segLen);
      return [k0, k1, u];
    }
  }
  return [last, last, 0];
}

const _qa = new THREE.Quaternion();

/**
 * Bake the spec to a THREE.AnimationClip: uniform samples at bakeHz,
 * quaternion tracks from eulers, position tracks = rest + offset.
 */
export function buildClip(spec: ClipSpec, rig: ClipRig = ZERO_RIG): THREE.AnimationClip {
  const bakeHz = spec.bakeHz ?? 60;
  const n = Math.max(2, Math.round(spec.duration * bakeHz) + 1);
  const times = new Float32Array(n);
  for (let i = 0; i < n; i++) times[i] = (i / (n - 1)) * spec.duration;

  const boneKeys = collectBoneKeys(spec);
  const tracks: THREE.KeyframeTrack[] = [];

  for (const [bone, list] of boneKeys) {
    const rKeys = channelKeys(list, 'rot');
    const pKeys = channelKeys(list, 'pos');

    if (rKeys.length > 0) {
      const values = new Float32Array(n * 4);
      let prev: THREE.Quaternion | null = null;
      for (let i = 0; i < n; i++) {
        const [k0, k1, u] = bracket(rKeys, times[i], spec.duration, spec.loop);
        _qa.copy(k0.rot!);
        if (k0 !== k1) _qa.slerp(k1.rot!, u);
        // keep hemisphere continuity for the mixer's linear quat interp
        if (prev && prev.dot(_qa) < 0) {
          _qa.set(-_qa.x, -_qa.y, -_qa.z, -_qa.w);
        }
        values[i * 4] = _qa.x;
        values[i * 4 + 1] = _qa.y;
        values[i * 4 + 2] = _qa.z;
        values[i * 4 + 3] = _qa.w;
        prev = prev ?? new THREE.Quaternion();
        prev.copy(_qa);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times as unknown as number[], values as unknown as number[]));
    }

    if (pKeys.length > 0) {
      const rest = rig.restPos(bone) ?? [0, 0, 0];
      const values = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const [k0, k1, u] = bracket(pKeys, times[i], spec.duration, spec.loop);
        const a = k0.pos!;
        const b = k1 === k0 ? a : k1.pos!;
        values[i * 3] = rest[0] + a[0] + (b[0] - a[0]) * u;
        values[i * 3 + 1] = rest[1] + a[1] + (b[1] - a[1]) * u;
        values[i * 3 + 2] = rest[2] + a[2] + (b[2] - a[2]) * u;
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${bone}.position`, times as unknown as number[], values as unknown as number[]));
    }
  }

  const clip = new THREE.AnimationClip(spec.name, spec.duration, tracks);
  clip.userData = { ...(spec.userData ?? {}) };
  if (spec.markers) Object.assign(clip.userData, spec.markers);
  if (spec.stanceWindows) (clip.userData as Record<string, unknown>).stanceWindows = spec.stanceWindows;
  (clip.userData as Record<string, unknown>).loop = spec.loop;
  return clip;
}

// ---------------------------------------------------------------------------
// Overlap / follow-through
// ---------------------------------------------------------------------------

/**
 * Cyclically shift a baked track by dt seconds (positive = the channel LAGS:
 * its value at time t becomes the value formerly at t - dt). For looping
 * clips only; resamples between baked frames so any dt works.
 */
export function phaseOffset(track: THREE.KeyframeTrack, dt: number, duration: number): void {
  const times = track.times;
  const values = track.values;
  const stride = track.getValueSize();
  const n = times.length;
  const src = Float32Array.from(values);
  const wrap = (x: number) => ((x % duration) + duration) % duration;

  const sampleAt = (t: number, out: Float32Array, o: number): void => {
    // uniform bake grid → direct index math
    const span = times[n - 1] - times[0];
    const u = span <= 1e-9 ? 0 : (wrap(t) - times[0]) / span;
    const f = Math.min(n - 1.0001, Math.max(0, u * (n - 1)));
    const i0 = Math.floor(f);
    const i1 = Math.min(n - 1, i0 + 1);
    const w = f - i0;
    if (stride === 4) {
      _qa.set(src[i0 * 4], src[i0 * 4 + 1], src[i0 * 4 + 2], src[i0 * 4 + 3]);
      const qb = new THREE.Quaternion(src[i1 * 4], src[i1 * 4 + 1], src[i1 * 4 + 2], src[i1 * 4 + 3]);
      _qa.slerp(qb, w);
      out[o] = _qa.x;
      out[o + 1] = _qa.y;
      out[o + 2] = _qa.z;
      out[o + 3] = _qa.w;
    } else {
      for (let c = 0; c < stride; c++) out[o + c] = src[i0 * stride + c] + (src[i1 * stride + c] - src[i0 * stride + c]) * w;
    }
  };

  for (let i = 0; i < n; i++) sampleAt(times[i] - dt, values as Float32Array, i * stride);
}

/**
 * Apply overlap lag to whole bones of a LOOPING clip (head / cloth trail the
 * spine by 40–80 ms). Mutates the clip in place, returns it.
 */
export function lagBones(clip: THREE.AnimationClip, bones: string[], dtSeconds: number): THREE.AnimationClip {
  const names = new Set(bones);
  for (const tr of clip.tracks) {
    const bone = tr.name.split('.')[0];
    if (names.has(bone)) phaseOffset(tr, dtSeconds, clip.duration);
  }
  return clip;
}

// ---------------------------------------------------------------------------
// Additive layer
// ---------------------------------------------------------------------------

/**
 * Convert a clip to an additive layer (delta vs its own first frame) —
 * used for the always-on breath layer stacked over idle/walk.
 */
export function toAdditive(clip: THREE.AnimationClip): THREE.AnimationClip {
  return THREE.AnimationUtils.makeClipAdditive(clip);
}
