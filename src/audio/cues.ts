/**
 * cues.ts — every sound effect in the game, synthesized from scratch in
 * Web Audio. Zero samples. Every cue is a pure CueBuilder:
 *
 *   build(ctx: BaseAudioContext, dest: AudioNode, t0: number, params?) → durationS
 *
 * The SAME builder renders live (AudioContext, dest = sfx bus) and offline
 * (OfflineAudioContext, for the numeric probe in debugStage/audio-probe.mjs).
 * All randomness (noise buffers, grain scatter) flows through core/rng with
 * fixed seeds, so an offline render is bit-deterministic.
 *
 * Loudness discipline: individual cue peaks stay ≤ ~0.8 pre-limiter; the
 * master DynamicsCompressor (AudioEngine.makeLimiter) then guarantees the
 * probed post-chain peak ≤ 0.98.
 */
import { Rng } from '../core/rng';

export type CueParams = Record<string, number>;
export type CueBuilder = (
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  params?: CueParams,
) => number;

export interface LoopHandle {
  /** fade out over fadeS (default 0.25) then stop + disconnect everything */
  stop(fadeS?: number): void;
}

const TWO_PI = Math.PI * 2;

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

// ---------------------------------------------------------------------------
// deterministic buffer factory (cached per context)
// ---------------------------------------------------------------------------
const bufCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

function cachedBuffer(
  ctx: BaseAudioContext,
  key: string,
  make: () => AudioBuffer,
): AudioBuffer {
  let m = bufCache.get(ctx);
  if (!m) {
    m = new Map();
    bufCache.set(ctx, m);
  }
  let b = m.get(key);
  if (!b) {
    b = make();
    m.set(key, b);
  }
  return b;
}

/** flat white noise, seeded — the raw material for every chiff/scuff/whoosh */
export function whiteNoiseBuffer(
  ctx: BaseAudioContext,
  seconds = 1,
  seed = 0xa11ce,
): AudioBuffer {
  return cachedBuffer(ctx, `white-${seconds}-${seed}`, () => {
    const n = Math.round(seconds * ctx.sampleRate);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    const rng = new Rng(seed);
    for (let i = 0; i < n; i++) d[i] = rng.next() * 2 - 1;
    return buf;
  });
}

/** brown (integrated) noise — deep ground rumble material */
export function brownNoiseBuffer(
  ctx: BaseAudioContext,
  seconds = 2,
  seed = 0xb00,
): AudioBuffer {
  return cachedBuffer(ctx, `brown-${seconds}-${seed}`, () => {
    const n = Math.round(seconds * ctx.sampleRate);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    const rng = new Rng(seed);
    let acc = 0;
    let peak = 0;
    for (let i = 0; i < n; i++) {
      acc = acc * 0.995 + (rng.next() * 2 - 1) * 0.05; // leaky integrator
      d[i] = acc;
      const a = Math.abs(acc);
      if (a > peak) peak = a;
    }
    const g = peak > 0 ? 0.9 / peak : 1;
    for (let i = 0; i < n; i++) d[i] *= g;
    return buf;
  });
}

/**
 * Karplus-Strong guzheng string, computed sample-by-sample into a buffer
 * (fully deterministic; identical live and offline). Delay line seeded with
 * lightly lowpassed noise; loop filter = damped two-point average; overall
 * exponential fade shapes the tail. Normalized to peak 0.9 — caller sets
 * musical gain via a GainNode.
 */
export function ksPluckBuffer(
  ctx: BaseAudioContext,
  freq: number,
  durS = 1.1,
  seed = 0x9152,
  damp = 0.996,
): AudioBuffer {
  const fq = Math.round(freq * 10) / 10;
  return cachedBuffer(ctx, `ks-${fq}-${durS}-${seed}-${damp}`, () => {
    const sr = ctx.sampleRate;
    const N = Math.max(2, Math.round(sr / fq));
    const rng = new Rng((seed + Math.round(fq)) >>> 0);
    const line = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) {
      const x = rng.next() * 2 - 1;
      lp += 0.55 * (x - lp); // soften excitation → warm silk-string attack
      line[i] = lp;
    }
    const len = Math.round(durS * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const fadeK = 4.6 / len; // −80dB linear-domain exp fade across the buffer
    let peak = 0;
    for (let n = 0; n < len; n++) {
      const i = n % N;
      const v = line[i];
      out[n] = v * Math.exp(-fadeK * n * 1.2);
      line[i] = damp * 0.5 * (v + line[(i + 1) % N]);
      const a = Math.abs(out[n]);
      if (a > peak) peak = a;
    }
    const g = peak > 0 ? 0.9 / peak : 1;
    for (let n = 0; n < len; n++) out[n] *= g;
    return buf;
  });
}

/**
 * Guzheng / guqin string voice for the AUTHORED underscore (underscore.ts).
 * One note = one cached deterministic buffer:
 *  - one or two Karplus-Strong strings; the second is detuned ~2 cents
 *    (independent delay-line length) — the chorus of a paired silk course.
 *    If rounding would collapse the two lines the note stays single-string
 *    rather than jumping to an audible quarter-tone detune;
 *  - a ~3ms bright pick transient (highpassed seeded noise) so every onset
 *    reads as a plucked attack, never a fade-in;
 *  - per-pass loop damping tuned so the string rings naturally for `ringS`
 *    seconds (T60 ≈ 0.85·ringS — guzheng 2.4–4s depending on register),
 *    shaped by the dual-stage decay of a real plucked string (fast early
 *    energy loss to ~1/3 over the first half-second, then the slow
 *    resonant tail), plus a raised-cosine kill in the last 120ms so the
 *    buffer edge is silent;
 *  - `bright` 0..1 sets excitation lowpass + pick level: ~0.85 for the
 *    zheng lead, ~0.3 for the darker octave-low guqin accompaniment.
 * 滑音 slides and 颤音 vibrato are NOT baked in — underscore.ts automates
 * the source node's playbackRate, so the same buffer serves plain and
 * ornamented notes. Normalized to 0.85 peak; musical gain via GainNode.
 */
export function zhengNoteBuffer(
  ctx: BaseAudioContext,
  freq: number,
  opts: { seed?: number; bright?: number; strings?: 1 | 2; ringS?: number } = {},
): AudioBuffer {
  const bright = opts.bright ?? 0.85;
  const strings = opts.strings ?? 2;
  const ringS = opts.ringS ?? Math.min(4, Math.max(2, 1.6 + 500 / freq));
  const seed = opts.seed ?? 0x92f1;
  const fq = Math.round(freq * 10) / 10;
  const key = `zheng-${fq}-${bright}-${strings}-${ringS.toFixed(2)}-${seed}`;
  return cachedBuffer(ctx, key, () => {
    const sr = ctx.sampleRate;
    const len = Math.round(ringS * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const rng = new Rng((seed + Math.round(fq * 8)) >>> 0);
    const lpMix = 0.3 + 0.55 * bright;
    const t60 = ringS * 0.85;
    const n1 = Math.max(2, Math.round(sr / fq));
    const n2 = Math.max(2, Math.round(sr / (fq * (1 - 0.0018))));
    const lens = strings === 2 && n2 !== n1 ? [n1, n2] : [n1];
    const damp = Math.pow(10, -3 / (fq * t60));
    for (const N of lens) {
      const line = new Float32Array(N);
      let lp = 0;
      for (let i = 0; i < N; i++) {
        const x = rng.next() * 2 - 1;
        lp += lpMix * (x - lp);
        line[i] = lp;
      }
      const amp = lens.length === 2 ? 0.6 : 0.95;
      for (let n = 0; n < len; n++) {
        const i = n % N;
        const v = line[i];
        out[n] += v * amp;
        line[i] = damp * 0.5 * (v + line[(i + 1) % N]);
      }
    }
    // dual-stage decay: pluck energy drops fast at first, then the slow
    // resonant tail carries — the attack/sustain contrast of a real zheng
    for (let n = 0; n < len; n++) {
      const t = n / sr;
      out[n] *= 0.32 + 0.68 * Math.exp(-t * 2.8);
    }
    // pick transient: bright noise residue over the first ~3ms
    const pickLen = Math.min(len, Math.round(0.003 * sr));
    let lp2 = 0;
    for (let i = 0; i < pickLen; i++) {
      const x = rng.next() * 2 - 1;
      lp2 += 0.35 * (x - lp2);
      out[i] += (x - lp2) * Math.exp(-i / (0.0009 * sr)) * (0.15 + 0.5 * bright);
    }
    // raised-cosine kill over the final 120ms → guaranteed silent edge
    const killLen = Math.min(len, Math.round(0.12 * sr));
    for (let i = 0; i < killLen; i++) {
      const k = (i + 1) / killLen;
      out[len - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * k);
    }
    let peak = 0;
    for (let n = 0; n < len; n++) {
      const a = Math.abs(out[n]);
      if (a > peak) peak = a;
    }
    const g = peak > 0 ? 0.85 / peak : 1;
    for (let n = 0; n < len; n++) out[n] *= g;
    return buf;
  });
}

/**
 * One gallop cycle (0.6s, loopable): 4 hoof strikes, da-da-da-DUM, each a
 * pitch-sliding membrane thump (130→75Hz, exp decay) + a one-pole-lowpassed
 * dirt scuff. Computed in JS so live loop and probe share one waveform.
 */
function hoofCycleBuffer(ctx: BaseAudioContext): AudioBuffer {
  return cachedBuffer(ctx, 'hoof-cycle', () => {
    const sr = ctx.sampleRate;
    const dur = 0.6;
    const n = Math.round(dur * sr);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const rng = new Rng(0x800f);
    const beats: Array<[number, number]> = [
      [0.02, 0.5],
      [0.12, 0.55],
      [0.22, 0.62],
      [0.38, 0.9],
    ];
    const lpA = 1 - Math.exp((-TWO_PI * 900) / sr);
    for (const [tb, amp] of beats) {
      const start = Math.round(tb * sr);
      // membrane thump
      let phase = 0;
      const thumpLen = Math.min(n - start, Math.round(0.12 * sr));
      for (let i = 0; i < thumpLen; i++) {
        const t = i / sr;
        const f = 75 + 55 * Math.exp(-t * 45);
        phase += (TWO_PI * f) / sr;
        d[start + i] += Math.sin(phase) * Math.exp(-t * 34) * amp * 0.62;
      }
      // dirt scuff
      let lp = 0;
      const scuffLen = Math.min(n - start, Math.round(0.045 * sr));
      for (let i = 0; i < scuffLen; i++) {
        const t = i / sr;
        const x = rng.next() * 2 - 1;
        lp += lpA * (x - lp);
        d[start + i] += lp * Math.exp(-t * 80) * amp * 0.55;
      }
    }
    return buf;
  });
}

/**
 * One war-drum march cycle at 96bpm (beat 0.625s → 4-beat bar = 2.5s),
 * loopable, QUIET (peak ≈0.2 pre-limiter — an intro bed under footfalls).
 * Pattern per bar: DUM dum dum DUM + a soft eighth-note pickup before the
 * bar wraps. Each hit = membrane sine (94→64Hz exp bend, exp decay) + a
 * short lowpassed skin-slap. Computed in JS so live loop and probe share
 * one deterministic waveform.
 */
function marchCycleBuffer(ctx: BaseAudioContext): AudioBuffer {
  return cachedBuffer(ctx, 'march-cycle-96', () => {
    const sr = ctx.sampleRate;
    const beat = 60 / 96; // 0.625s
    const n = Math.round(4 * beat * sr);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const rng = new Rng(0x3a6c4);
    const hits: Array<[number, number]> = [
      [0, 1.0],
      [beat, 0.55],
      [2 * beat, 0.7],
      [3 * beat, 0.55],
      [3.5 * beat, 0.32], // pickup eighth
    ];
    const lpA = 1 - Math.exp((-TWO_PI * 700) / sr);
    for (const [tb, amp] of hits) {
      const start = Math.round(tb * sr);
      let phase = 0;
      const len = Math.min(n - start, Math.round(0.3 * sr));
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const f = 64 + 30 * Math.exp(-t * 22);
        phase += (TWO_PI * f) / sr;
        d[start + i] += Math.sin(phase) * Math.exp(-t * 11) * amp * 0.19;
      }
      let lp = 0;
      const slapLen = Math.min(n - start, Math.round(0.03 * sr));
      for (let i = 0; i < slapLen; i++) {
        const t = i / sr;
        const x = rng.next() * 2 - 1;
        lp += lpA * (x - lp);
        d[start + i] += lp * Math.exp(-t * 120) * amp * 0.1;
      }
    }
    return buf;
  });
}

/**
 * One heartbeat cycle: 2.2s period, lub (t=0) + softer dub (t=0.32).
 * Very low (58→44Hz membrane) and very quiet (peak ≈0.13 pre-limiter) —
 * the endgame tension bed. Loopable; deterministic JS synthesis.
 */
function heartbeatCycleBuffer(ctx: BaseAudioContext): AudioBuffer {
  return cachedBuffer(ctx, 'heartbeat-cycle-2.2', () => {
    const sr = ctx.sampleRate;
    const n = Math.round(2.2 * sr);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const hits: Array<[number, number]> = [
      [0, 1.0],
      [0.32, 0.6],
    ];
    for (const [tb, amp] of hits) {
      const start = Math.round(tb * sr);
      let phase = 0;
      const len = Math.min(n - start, Math.round(0.42 * sr));
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const f = 44 + 14 * Math.exp(-t * 16);
        phase += (TWO_PI * f) / sr;
        d[start + i] += Math.sin(phase) * Math.exp(-t * 9) * amp * 0.13;
      }
    }
    return buf;
  });
}

// ---------------------------------------------------------------------------
// small graph helpers
// ---------------------------------------------------------------------------

/** attack `a`s to `peak`, exponential decay `d`s to silence. */
function ad(g: AudioParam, t0: number, peak: number, a: number, d: number): void {
  g.setValueAtTime(0.0001, t0);
  g.linearRampToValueAtTime(peak, t0 + a);
  g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  g.setValueAtTime(0, t0 + a + d + 0.005);
}

function playNoise(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  opts: {
    dur: number;
    type: BiquadFilterType;
    freq: number;
    q?: number;
    gain: number;
    attack?: number;
    decay: number;
    seed?: number;
    freqEnd?: number;
    freqEndAt?: number;
  },
): void {
  const src = ctx.createBufferSource();
  src.buffer = whiteNoiseBuffer(ctx, 1, opts.seed ?? 0xa11ce);
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = opts.type;
  f.frequency.setValueAtTime(opts.freq, t0);
  if (opts.freqEnd !== undefined)
    f.frequency.exponentialRampToValueAtTime(opts.freqEnd, t0 + (opts.freqEndAt ?? opts.dur));
  f.Q.value = opts.q ?? 0.8;
  const g = ctx.createGain();
  ad(g.gain, t0, opts.gain, opts.attack ?? 0.002, opts.decay);
  src.connect(f).connect(g).connect(dest);
  src.start(t0);
  src.stop(t0 + opts.dur + 0.02);
}

function playTone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  opts: {
    type?: OscillatorType;
    freq: number;
    freqEnd?: number;
    slideS?: number;
    gain: number;
    attack?: number;
    decay: number;
  },
): void {
  const o = ctx.createOscillator();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(opts.freq, t0);
  if (opts.freqEnd !== undefined)
    o.frequency.exponentialRampToValueAtTime(opts.freqEnd, t0 + (opts.slideS ?? 0.03));
  const g = ctx.createGain();
  ad(g.gain, t0, opts.gain, opts.attack ?? 0.003, opts.decay);
  o.connect(g).connect(dest);
  o.start(t0);
  o.stop(t0 + (opts.attack ?? 0.003) + opts.decay + 0.05);
}

/** FM bianzhong bell partial: sine carrier, inharmonic modulator (ratio 1.43). */
function fmBell(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  freq: number,
  amp: number,
  ringS: number,
): void {
  const car = ctx.createOscillator();
  car.type = 'sine';
  car.frequency.value = freq;
  const mod = ctx.createOscillator();
  mod.type = 'sine';
  mod.frequency.value = freq * 1.43;
  const mg = ctx.createGain();
  mg.gain.setValueAtTime(freq * 2.1, t0);
  mg.gain.exponentialRampToValueAtTime(freq * 0.04, t0 + ringS * 0.5);
  mod.connect(mg);
  mg.connect(car.frequency);
  const g = ctx.createGain();
  ad(g.gain, t0, amp, 0.008, ringS);
  car.connect(g).connect(dest);
  car.start(t0);
  mod.start(t0);
  car.stop(t0 + ringS + 0.1);
  mod.stop(t0 + ringS + 0.1);
}

// ---------------------------------------------------------------------------
// cue: piece-land — wood-on-stone knock, weight-scaled
// ---------------------------------------------------------------------------
/**
 * graph:  noiseBurst → bandpass(1800−1150·mass Hz, Q1.4) → gainA ─┐
 *         sine(1.35f→f in 18ms), f = 240−60·mass          → gainB ─┴→ dest
 * env:    A: 2ms attack, 80ms exp decay (the "knock" transient)
 *         B: 4ms attack, (0.20+0.15·mass)s exp decay (the tuned body)
 * mass:   soldier 0.15 → light tap ~230Hz; chariot/elephant 1.0 → 180Hz thud.
 * Total decay stays inside 0.45s (probe-checked).
 */
function landKnock(ctx: BaseAudioContext, dest: AudioNode, t0: number, mass: number): number {
  const m = clamp01(mass);
  const bodyF = 240 - 60 * m;
  const bodyDecay = 0.2 + 0.15 * m;
  playNoise(ctx, dest, t0, {
    dur: 0.1,
    type: 'bandpass',
    freq: 1800 - 1150 * m,
    q: 1.4,
    gain: 0.62 + 0.25 * m,
    attack: 0.002,
    decay: 0.08,
    seed: 0x1a2d,
  });
  playTone(ctx, dest, t0, {
    freq: bodyF * 1.35,
    freqEnd: bodyF,
    slideS: 0.018,
    gain: 0.5 + 0.4 * m,
    attack: 0.004,
    decay: bodyDecay,
  });
  return bodyDecay + 0.06;
}

// ---------------------------------------------------------------------------
// registry
// ---------------------------------------------------------------------------
export const CUES: Record<string, CueBuilder> = {
  /** generic weight-parameterized land knock — wiring passes params.mass */
  'piece-land': (ctx, dest, t0, p) => landKnock(ctx, dest, t0, p?.mass ?? 0.5),
  'piece-land-light': (ctx, dest, t0) => landKnock(ctx, dest, t0, 0.15),
  'piece-land-mid': (ctx, dest, t0) => landKnock(ctx, dest, t0, 0.55),
  'piece-land-heavy': (ctx, dest, t0) => landKnock(ctx, dest, t0, 1.0),

  /**
   * armor-shift — lamellar plates sliding: one short filtered noise chiff.
   * graph: noise → bandpass 3400Hz Q0.9 → gain; env 3ms attack / 70ms decay.
   * Wave-2 mix pass: +4dB (0.30→0.48, 0.16→0.25) per wave-1 belowBar.
   */
  'armor-shift': (ctx, dest, t0) => {
    playNoise(ctx, dest, t0, {
      dur: 0.1,
      type: 'bandpass',
      freq: 3400,
      q: 0.9,
      gain: 0.48,
      attack: 0.003,
      decay: 0.07,
      seed: 0x5411,
    });
    // faint second plate 35ms later, softer + slightly lower
    playNoise(ctx, dest, t0 + 0.035, {
      dur: 0.08,
      type: 'bandpass',
      freq: 2700,
      q: 0.9,
      gain: 0.25,
      attack: 0.003,
      decay: 0.05,
      seed: 0x5412,
    });
    return 0.16;
  },

  /**
   * footstep — one infantry march step (unit:footfall kind 'foot').
   * Soft pad thump (sine 150→95Hz·pitch, 110ms decay) + a quiet armor
   * chiff 8ms later. params: alt (0|1 — L/R foot: alt raises the thump to
   * 165Hz and drops the chiff to 2500Hz), pitch (seeded variance ~0.94–1.06
   * from wiring). Deliberately quiet: many fire during a march.
   */
  footstep: (ctx, dest, t0, p) => {
    const pitch = p?.pitch ?? 1;
    const alt = Math.round(p?.alt ?? 0) % 2;
    playTone(ctx, dest, t0, {
      freq: (alt ? 165 : 150) * pitch,
      freqEnd: 95 * pitch,
      slideS: 0.02,
      gain: 0.22,
      attack: 0.003,
      decay: 0.11,
    });
    playNoise(ctx, dest, t0 + 0.008, {
      dur: 0.06,
      type: 'bandpass',
      freq: (alt ? 2500 : 3100) * pitch,
      q: 1.1,
      gain: 0.13,
      attack: 0.003,
      decay: 0.045,
      seed: 0xf007 + alt,
    });
    return 0.18;
  },

  /**
   * hoof-tick — a single hoof strike (unit:footfall kind 'hoof'): one
   * membrane thump (130→75Hz·pitch) + 40ms lowpassed dirt scuff. The
   * gallop *loop* stays startHoofLoop; this is the per-footfall accent.
   */
  'hoof-tick': (ctx, dest, t0, p) => {
    const pitch = p?.pitch ?? 1;
    playTone(ctx, dest, t0, {
      freq: 130 * pitch,
      freqEnd: 75 * pitch,
      slideS: 0.03,
      gain: 0.4,
      attack: 0.002,
      decay: 0.09,
    });
    playNoise(ctx, dest, t0, {
      dur: 0.04,
      type: 'lowpass',
      freq: 900 * pitch,
      gain: 0.22,
      attack: 0.002,
      decay: 0.03,
      seed: 0x8001,
    });
    return 0.14;
  },

  /**
   * wheel-click — one spoke/axle click (unit:footfall kind 'wheel'):
   * 30ms bandpass-noise tick at 1050Hz·pitch (same band as the rumble
   * loop's click cycle) + a faint 210→160Hz wooden knock underneath.
   */
  'wheel-click': (ctx, dest, t0, p) => {
    const pitch = p?.pitch ?? 1;
    playNoise(ctx, dest, t0, {
      dur: 0.03,
      type: 'bandpass',
      freq: 1050 * pitch,
      q: 2.5,
      gain: 0.3,
      attack: 0.001,
      decay: 0.02,
      seed: 0xc11d,
    });
    playTone(ctx, dest, t0, {
      freq: 210 * pitch,
      freqEnd: 160 * pitch,
      slideS: 0.02,
      gain: 0.12,
      attack: 0.002,
      decay: 0.05,
    });
    return 0.1;
  },

  /**
   * hoofbeat — 4-beat gallop pattern (param: duration, default 0.9s).
   * The 0.6s hoof cycle buffer (JS-synthesized membrane thumps + dirt
   * scuffs) loops through a 2kHz lowpass; edges fade 30ms.
   */
  hoofbeat: (ctx, dest, t0, p) => {
    const dur = Math.max(0.3, p?.duration ?? 0.9);
    const src = ctx.createBufferSource();
    src.buffer = hoofCycleBuffer(ctx);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.65, t0 + 0.03);
    g.gain.setValueAtTime(0.65, t0 + dur - 0.08);
    g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
    return dur + 0.05;
  },

  /**
   * chariot-rumble — one-shot probe form (param: duration, default 2s).
   * graph: brown-noise loop → lowpass 150Hz → gain (bed)
   *        + wheel-click cycle buffer (0.21s period tick) → bandpass 1050Hz.
   * Live looping start/stop version: startChariotRumble() below.
   */
  'chariot-rumble': (ctx, dest, t0, p) => {
    const dur = Math.max(0.5, p?.duration ?? 2.0);
    const { stop } = rumbleNodes(ctx, dest, t0);
    stop(t0 + dur - 0.2, 0.2);
    return dur + 0.05;
  },

  /**
   * elephant-step — deep 55Hz thud + ground noise (unit:footfall 'heavy').
   * graph: sine 82→55Hz (30ms slide), 0.5s exp decay
   *        + noise → lowpass 260Hz, 0.16s decay (earth compressing).
   * params: pitch — small seeded per-step variance (wiring, ~0.94–1.06).
   */
  'elephant-step': (ctx, dest, t0, p) => {
    const pitch = p?.pitch ?? 1;
    playTone(ctx, dest, t0, {
      freq: 82 * pitch,
      freqEnd: 55 * pitch,
      slideS: 0.03,
      gain: 0.7,
      attack: 0.006,
      decay: 0.5,
    });
    playNoise(ctx, dest, t0, {
      dur: 0.2,
      type: 'lowpass',
      freq: 260 * pitch,
      gain: 0.4,
      attack: 0.004,
      decay: 0.16,
      seed: 0xe1e,
    });
    return 0.62;
  },

  /**
   * trebuchet-fire — 3-part envelope (probe-checked as three humps):
   *  1) rope creak  t0..t0+0.34: sawtooth 70→160Hz → bandpass 280Hz Q4,
   *     slow swell to 0.22 then cut (torsion winding up);
   *  2) whoosh      t0+0.40..t0+0.80: noise → bandpass sweeping 350→2600Hz,
   *     swell to 0.42 at 0.64, out by 0.80 (arm + sling release);
   *  3) thunk       t0+0.86: sine 100→55Hz + lowpassed noise (arm hits brake).
   */
  'trebuchet-fire': (ctx, dest, t0) => {
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(70, t0);
    saw.frequency.linearRampToValueAtTime(160, t0 + 0.32);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 280;
    bp.Q.value = 4;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, t0);
    cg.gain.linearRampToValueAtTime(0.26, t0 + 0.24);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);
    saw.connect(bp).connect(cg).connect(dest);
    saw.start(t0);
    saw.stop(t0 + 0.4);

    const wh = ctx.createBufferSource();
    wh.buffer = whiteNoiseBuffer(ctx, 1, 0x3005);
    wh.loop = true;
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.Q.value = 1.0;
    wf.frequency.setValueAtTime(350, t0 + 0.4);
    wf.frequency.exponentialRampToValueAtTime(2600, t0 + 0.74);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.0001, t0 + 0.4);
    wg.gain.linearRampToValueAtTime(0.5, t0 + 0.64);
    wg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
    wg.gain.setValueAtTime(0, t0 + 0.81);
    wh.connect(wf).connect(wg).connect(dest);
    wh.start(t0 + 0.4);
    wh.stop(t0 + 0.85);

    const t3 = t0 + 0.86;
    playTone(ctx, dest, t3, {
      freq: 100,
      freqEnd: 55,
      slideS: 0.05,
      gain: 0.66,
      attack: 0.004,
      decay: 0.3,
    });
    playNoise(ctx, dest, t3, {
      dur: 0.1,
      type: 'lowpass',
      freq: 420,
      gain: 0.35,
      decay: 0.08,
      seed: 0x3006,
    });
    return 1.25;
  },

  /**
   * stone-impact — projectile lands: kick transient + granular debris.
   * graph: sine 160→45Hz (60ms) 0.3s decay (kick)
   *        + noise lowpass 500Hz burst (dust)
   *        + 8 seeded grains (12ms bandpass 1.8–3.4kHz chips) over 0.05–0.45s,
   *          amplitude decaying with scatter time.
   */
  'stone-impact': (ctx, dest, t0) => {
    playTone(ctx, dest, t0, {
      freq: 160,
      freqEnd: 45,
      slideS: 0.06,
      gain: 0.75,
      attack: 0.003,
      decay: 0.3,
    });
    playNoise(ctx, dest, t0, {
      dur: 0.14,
      type: 'lowpass',
      freq: 500,
      gain: 0.45,
      decay: 0.11,
      seed: 0x5709,
    });
    const rng = new Rng(0xdeb1);
    for (let i = 0; i < 8; i++) {
      const dt = 0.05 + 0.4 * rng.next() * rng.next();
      playNoise(ctx, dest, t0 + dt, {
        dur: 0.03,
        type: 'bandpass',
        freq: 1800 + 1600 * rng.next(),
        q: 3,
        gain: 0.14 * (1 - dt / 0.5),
        attack: 0.002,
        decay: 0.02,
        seed: 0xdeb2 + i,
      });
    }
    return 0.62;
  },

  /**
   * capture-impact — the beat-2 hit: sharp crack + low gong bloom.
   * graph: 8ms noise → highpass 2500Hz (crack)
   *        + gong partials [85, 85.7 (beating), 128, 205, 231]Hz sines,
   *          bloom: linear swell to peak at t0+70ms, 1.3s exp decay.
   */
  'capture-impact': (ctx, dest, t0) => {
    playNoise(ctx, dest, t0, {
      dur: 0.03,
      type: 'highpass',
      freq: 2500,
      gain: 0.6,
      attack: 0.001,
      decay: 0.025,
      seed: 0xc4ac,
    });
    const partials: Array<[number, number]> = [
      [85, 0.38],
      [85.7, 0.2],
      [128, 0.24],
      [205, 0.14],
      [231, 0.09],
    ];
    for (const [f, a] of partials) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(a, t0 + 0.07); // bloom, not instant
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
      o.connect(g).connect(dest);
      o.start(t0);
      o.stop(t0 + 1.5);
    }
    return 1.5;
  },

  /**
   * pigment-disperse — beat-3: the defeated unit scatters into mineral
   * pigment. Granular sand-shimmer: 26 seeded grains (12–24ms bandpass
   * 2–5.5kHz ticks), density and amplitude decaying over 0.8s, over a soft
   * highpassed shimmer wash.
   */
  'pigment-disperse': (ctx, dest, t0) => {
    const rng = new Rng(0xd15e);
    for (let i = 0; i < 26; i++) {
      const dt = 0.8 * Math.pow(rng.next(), 1.6);
      playNoise(ctx, dest, t0 + dt, {
        dur: 0.03,
        type: 'bandpass',
        freq: 2000 + 3500 * rng.next(),
        q: 4,
        gain: 0.11 * (1 - dt / 0.9),
        attack: 0.002,
        decay: 0.012 + 0.012 * rng.next(),
        seed: 0xd15f + i,
      });
    }
    playNoise(ctx, dest, t0, {
      dur: 0.85,
      type: 'highpass',
      freq: 4200,
      gain: 0.1,
      attack: 0.01,
      decay: 0.75,
      seed: 0xd160,
    });
    return 0.85;
  },

  /**
   * war-drum — 大鼓 check alarm: double hit (t0, t0+0.26s).
   * Each hit: sine membrane 100→70Hz pitch bend over 0.35s, 0.7s exp decay,
   * + 20ms lowpassed noise attack skin-slap. Second hit stronger.
   * Sustains ≥0.5s of low-band energy (probe-checked).
   */
  'war-drum': (ctx, dest, t0) => {
    const hit = (t: number, amp: number): void => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(100, t);
      o.frequency.exponentialRampToValueAtTime(70, t + 0.35);
      const g = ctx.createGain();
      ad(g.gain, t, amp, 0.005, 0.7);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + 0.8);
      playNoise(ctx, dest, t, {
        dur: 0.04,
        type: 'lowpass',
        freq: 800,
        gain: amp * 0.5,
        attack: 0.002,
        decay: 0.03,
        seed: 0xd60,
      });
    };
    hit(t0, 0.58);
    hit(t0 + 0.26, 0.72);
    return 1.1;
  },

  /**
   * check-clear — soft damped bell, relief. Partials [660, 1320, 1914]Hz,
   * gains [0.28, 0.1, 0.05], 0.7s decay through lowpass 2200Hz.
   */
  'check-clear': (ctx, dest, t0) => {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    lp.connect(dest);
    const partials: Array<[number, number]> = [
      [660, 0.28],
      [1320, 0.1],
      [1914, 0.05],
    ];
    for (const [f, a] of partials)
      playTone(ctx, lp, t0, { freq: f, gain: a, attack: 0.006, decay: 0.7 });
    return 0.85;
  },

  /**
   * victory — 编钟 bianzhong FM bell motif, 5 pentatonic notes ascending:
   * D4-E4-F#4-A4-B4 (宫 gong scale), 0.3s apart, each ringing 1.2s.
   * FM: carrier sine + modulator at 1.43× (inharmonic bronze), mod index
   * = 2.1×f decaying — bright clang softening into pure tone.
   */
  victory: (ctx, dest, t0) => {
    const base = 293.66;
    const ratios = [1, 9 / 8, 81 / 64, 3 / 2, 27 / 16];
    ratios.forEach((r, i) => {
      fmBell(ctx, dest, t0 + i * 0.3, base * r, 0.3 + (i === 4 ? 0.08 : 0), 1.2);
    });
    return 4 * 0.3 + 1.35;
  },

  /**
   * defeat — low gong (62Hz, partials 1/1.51/2.42/3.9, slow 0.2s swell,
   * 2.1s decay) + three fading membrane drum hits (95→68Hz) marching away.
   */
  defeat: (ctx, dest, t0) => {
    const partials: Array<[number, number]> = [
      [62, 0.38],
      [62 * 1.51, 0.18],
      [62 * 2.42, 0.1],
      [62 * 3.9, 0.05],
    ];
    for (const [f, a] of partials) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(a, t0 + 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.3);
      o.connect(g).connect(dest);
      o.start(t0);
      o.stop(t0 + 2.4);
    }
    const hits: Array<[number, number]> = [
      [0.5, 0.34],
      [1.1, 0.22],
      [1.75, 0.13],
    ];
    for (const [dt, amp] of hits)
      playTone(ctx, dest, t0 + dt, {
        freq: 95,
        freqEnd: 68,
        slideS: 0.3,
        gain: amp,
        attack: 0.005,
        decay: 0.55,
      });
    return 2.9;
  },

  /**
   * ui-tap — woodblock tick: sine 1750Hz 35ms + bandpass noise click 2.2kHz.
   * Wave-2 mix pass: +4dB (0.22→0.35, 0.18→0.29) per wave-1 belowBar.
   */
  'ui-tap': (ctx, dest, t0) => {
    playTone(ctx, dest, t0, { freq: 1750, gain: 0.35, attack: 0.001, decay: 0.035 });
    playNoise(ctx, dest, t0, {
      dur: 0.02,
      type: 'bandpass',
      freq: 2200,
      q: 5,
      gain: 0.29,
      attack: 0.001,
      decay: 0.015,
      seed: 0x0a9,
    });
    return 0.09;
  },

  /**
   * war-drum-march — intro cadence probe form (param: duration, default 4s):
   * the 96bpm quiet march-drum bar loop (see marchCycleBuffer). Live
   * start/stop version: startMarchLoop() below (intro:start → intro:end).
   */
  'war-drum-march': (ctx, dest, t0, p) => {
    const dur = Math.max(1, p?.duration ?? 4);
    const src = ctx.createBufferSource();
    src.buffer = marchCycleBuffer(ctx);
    src.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(1, t0 + 0.1);
    g.gain.setValueAtTime(1, t0 + dur - 0.2);
    g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    src.connect(g).connect(dest);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
    return dur + 0.05;
  },

  /**
   * heartbeat — endgame cadence probe form (param: duration, default 6.8s
   * ≈ 3 cycles): sparse lub-dub every 2.2s, low and quiet (see
   * heartbeatCycleBuffer). Live version: startHeartbeatLoop() below
   * (game:phase endgame → game:end).
   */
  heartbeat: (ctx, dest, t0, p) => {
    const dur = Math.max(2.2, p?.duration ?? 6.8);
    const src = ctx.createBufferSource();
    src.buffer = heartbeatCycleBuffer(ctx);
    src.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(1, t0 + 0.05);
    g.gain.setValueAtTime(1, t0 + dur - 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    src.connect(g).connect(dest);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
    return dur + 0.05;
  },

  /**
   * select-pluck — Karplus-Strong guzheng string; pitch keyed by piece
   * type (params.pitch = PieceType 0..6) on a D pentatonic ladder:
   * General highest (authority), Soldier lowest. 1.1s ring.
   */
  'select-pluck': (ctx, dest, t0, p) => {
    const type = Math.max(0, Math.min(6, Math.round(p?.pitch ?? 6)));
    // extended 宫 pentatonic semitones from D4; index by inverted piece type
    const ladder = [0, 2, 4, 7, 9, 12, 14]; // soldier..general → asc
    const semi = ladder[6 - type];
    const freq = 293.66 * Math.pow(2, semi / 12);
    const src = ctx.createBufferSource();
    src.buffer = ksPluckBuffer(ctx, freq, 1.1, 0x6820);
    const g = ctx.createGain();
    g.gain.value = 0.3;
    src.connect(g).connect(dest);
    src.start(t0);
    return 1.15;
  },
};

// ---------------------------------------------------------------------------
// movement loops (start/stop API for wave-2 choreography)
// ---------------------------------------------------------------------------

/** internal: rumble node graph; stop(atT, fadeS) schedules the fade+stop. */
function rumbleNodes(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
): { gain: GainNode; stop: (atT: number, fadeS: number) => void } {
  const bed = ctx.createBufferSource();
  bed.buffer = brownNoiseBuffer(ctx, 2, 0xb00);
  bed.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 150;
  // wheel clicks: 0.21s cycle buffer with one 12ms tick, looped → bandpass
  const clicks = ctx.createBufferSource();
  clicks.buffer = cachedBuffer(ctx, 'wheel-click', () => {
    const sr = ctx.sampleRate;
    const n = Math.round(0.21 * sr);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const rng = new Rng(0xc11c);
    const len = Math.round(0.012 * sr);
    for (let i = 0; i < len; i++)
      d[i] = (rng.next() * 2 - 1) * Math.exp((-i / sr) * 300);
    return buf;
  });
  clicks.loop = true;
  const cbp = ctx.createBiquadFilter();
  cbp.type = 'bandpass';
  cbp.frequency.value = 1050;
  cbp.Q.value = 2;
  const cg = ctx.createGain();
  cg.gain.value = 0.5;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.5, t0 + 0.18);
  bed.connect(lp).connect(g);
  clicks.connect(cbp).connect(cg).connect(g);
  g.connect(dest);
  bed.start(t0);
  clicks.start(t0);
  return {
    gain: g,
    stop: (atT, fadeS) => {
      g.gain.setValueAtTime(0.5, atT);
      g.gain.linearRampToValueAtTime(0.0001, atT + fadeS);
      bed.stop(atT + fadeS + 0.02);
      clicks.stop(atT + fadeS + 0.02);
    },
  };
}

/** chariot rumble loop — runs until handle.stop() (wave-2 move choreography) */
export function startChariotRumble(ctx: BaseAudioContext, dest: AudioNode): LoopHandle {
  const t0 = ctx.currentTime + 0.01;
  const { stop } = rumbleNodes(ctx, dest, t0);
  return { stop: (fadeS = 0.25) => stop(ctx.currentTime, fadeS) };
}

/**
 * intro march-drum loop — 96bpm quiet cadence bed, runs intro:start →
 * intro:end (wiring drives it via AudioEngine.startAmbient('march')).
 */
export function startMarchLoop(ctx: BaseAudioContext, dest: AudioNode): LoopHandle {
  const t0 = ctx.currentTime + 0.01;
  const src = ctx.createBufferSource();
  src.buffer = marchCycleBuffer(ctx);
  src.loop = true;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(1, t0 + 0.25);
  src.connect(g).connect(dest);
  src.start(t0);
  return {
    stop: (fadeS = 0.4) => {
      const t = ctx.currentTime;
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0.0001, t + fadeS);
      src.stop(t + fadeS + 0.02);
    },
  };
}

/**
 * endgame heartbeat loop — sparse lub-dub every 2.2s, scheduling is the
 * looped audio-clock buffer itself (clock-independent, deterministic).
 * Runs game:phase 'endgame' → game:end via AudioEngine.startAmbient.
 */
export function startHeartbeatLoop(ctx: BaseAudioContext, dest: AudioNode): LoopHandle {
  const t0 = ctx.currentTime + 0.01;
  const src = ctx.createBufferSource();
  src.buffer = heartbeatCycleBuffer(ctx);
  src.loop = true;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(1, t0 + 0.4);
  src.connect(g).connect(dest);
  src.start(t0);
  return {
    stop: (fadeS = 0.6) => {
      const t = ctx.currentTime;
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0.0001, t + fadeS);
      src.stop(t + fadeS + 0.02);
    },
  };
}

/** hoofbeat loop — gallop cycle until handle.stop() */
export function startHoofLoop(ctx: BaseAudioContext, dest: AudioNode): LoopHandle {
  const t0 = ctx.currentTime + 0.01;
  const src = ctx.createBufferSource();
  src.buffer = hoofCycleBuffer(ctx);
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 2000;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.65, t0 + 0.05);
  src.connect(f).connect(g).connect(dest);
  src.start(t0);
  return {
    stop: (fadeS = 0.15) => {
      const t = ctx.currentTime;
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0.0001, t + fadeS);
      src.stop(t + fadeS + 0.02);
    },
  };
}
