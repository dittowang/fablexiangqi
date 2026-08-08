/**
 * music-lib.mjs — shared node-side helpers for the music scenarios
 * (music-verify / music-render / music-smoke). Not a runnable scenario;
 * the default export is a no-op so scenario runners that glob this
 * directory don't fail on it.
 *
 * Contents: base64→Float32 PCM decode, 16-bit WAV writer, short-time RMS
 * envelope, onset detector (envelope rise + refractory) and an
 * autocorrelation pitch tracker (normalized, octave-guarded, parabolic
 * refinement) — the "numeric ear" that checks the rendered underscore
 * against the authored score.
 */
import { writeFileSync } from 'node:fs';

/** base64 (little-endian int16 mono) → Float32Array in [-1, 1] */
export function b64ToF32(b64) {
  const buf = Buffer.from(b64, 'base64');
  const i16 = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
  const f = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 32768;
  return f;
}

/** write mono 16-bit PCM WAV from a base64 int16 payload */
export function writeWav16(path, b64, sr) {
  const pcm = Buffer.from(b64, 'base64');
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sr, 24);
  header.writeUInt32LE(sr * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  writeFileSync(path, Buffer.concat([header, pcm]));
}

/** short-time RMS envelope; hop 256 (5.3ms @48k), window 512 */
export function envelope(x, hop = 256, win = 512) {
  const K = Math.max(0, Math.floor((x.length - win) / hop));
  const env = new Float32Array(K);
  for (let k = 0; k < K; k++) {
    let s = 0;
    const o = k * hop;
    for (let i = 0; i < win; i++) {
      const v = x[o + i];
      s += v * v;
    }
    env[k] = Math.sqrt(s / win);
  }
  return env;
}

/** rms of x over [t0, t1] seconds */
export function rmsWindow(x, sr, t0, t1) {
  const i0 = Math.max(0, Math.round(t0 * sr));
  const i1 = Math.min(x.length, Math.round(t1 * sr));
  if (i1 <= i0) return 0;
  let s = 0;
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return Math.sqrt(s / (i1 - i0));
}

/**
 * Onset detector: envelope must rise clearly above the local pre-attack
 * floor (min of the previous few hops) and clear an absolute floor;
 * 110ms refractory. Returns onset times in seconds.
 */
export function detectOnsets(x, sr, opts = {}) {
  const hop = 256;
  const env = envelope(x, hop);
  const floor = opts.floor ?? 0.006;
  const rise = opts.rise ?? 1.32;
  const abs = opts.abs ?? 0.0035;
  const onsets = [];
  let last = -1;
  for (let k = 5; k < env.length; k++) {
    const prev = Math.min(env[k - 2], env[k - 3], env[k - 4], env[k - 5]);
    const t = (k * hop) / sr;
    if (env[k] > floor && env[k] > prev * rise && env[k] - prev > abs && t - last > 0.11) {
      onsets.push(t);
      last = t;
    }
  }
  return onsets;
}

/**
 * Autocorrelation pitch at [t0, t1]: normalized r(lag) over 65–800Hz,
 * octave guard (smallest lag within 87% of the best peak), parabolic
 * refinement. Returns Hz or null.
 */
export function pitchAt(x, sr, t0, t1) {
  const i0 = Math.max(0, Math.round(t0 * sr));
  const i1 = Math.min(x.length, Math.round(t1 * sr));
  const n = i1 - i0;
  if (n < 900) return null;
  const seg = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i0 + i];
  mean /= n;
  for (let i = 0; i < n; i++) seg[i] = x[i0 + i] - mean;
  const minLag = Math.floor(sr / 800);
  const maxLag = Math.min(n - 300, Math.ceil(sr / 65));
  if (maxLag <= minLag) return null;
  let e0 = 0;
  for (let i = 0; i < n; i++) e0 += seg[i] * seg[i];
  if (e0 < 1e-9) return null;
  const r = new Float32Array(maxLag + 1);
  let best = 0;
  let bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let eLag = 0;
    const m = n - lag;
    for (let i = 0; i < m; i++) {
      num += seg[i] * seg[i + lag];
      eLag += seg[i + lag] * seg[i + lag];
    }
    const v = eLag > 1e-9 ? num / Math.sqrt(e0 * eLag) : 0;
    r[lag] = v;
    if (v > best) {
      best = v;
      bestLag = lag;
    }
  }
  if (best < 0.35 || bestLag === 0) return null;
  // octave guard: prefer the smallest lag whose peak is near the best —
  // a strong sub-octave from stacked tails should not halve the pitch
  let lag = bestLag;
  for (let cand = minLag; cand < bestLag; cand++) {
    if (
      r[cand] >= 0.87 * best &&
      r[cand] >= (r[cand - 1] ?? -1) &&
      r[cand] >= (r[cand + 1] ?? -1)
    ) {
      lag = cand;
      break;
    }
  }
  // parabolic refinement
  const a = r[lag - 1] ?? r[lag];
  const b = r[lag];
  const c = r[lag + 1] ?? r[lag];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  return sr / (lag + Math.max(-0.5, Math.min(0.5, shift)));
}

export function cents(f, ref) {
  return 1200 * Math.log2(f / ref);
}

export function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** not a scenario — no-op default so directory-globbing runners skip it */
export default async function run() {
  console.log('[music-lib] helper module, nothing to run');
}
