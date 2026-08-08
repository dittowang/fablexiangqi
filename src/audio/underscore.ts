/**
 * underscore.ts — the AUTHORED underscore. Not generative: an actual
 * composition, written as note data and performed by synthesized strings.
 *
 * 《楚河慢》 — a slow air in D 宫调式 (gong mode: D E F# A B — the same
 * do-re-mi-sol-la family as C-D-E-G-A, rooted on the D that the select
 * plucks and victory bells already use). 68 BPM, 2/4, phrases of eight
 * bars (16 beats ≈ 14.1s):
 *
 *   A   — 8-bar theme, antecedent/consequent: the question phrase rises
 *         宫-商-角 to a held 徵 and settles on 商 (off-tonic, unresolved);
 *         the answer phrase falls back and lands a long 滑音+颤音 宫.
 *   A2  — the same phrase varied (ornamented head, question held on 徵,
 *         octave lift at the turn).
 *   B   — the lift: melody moves to the 羽/上宫 register (B4–E5), peaks
 *         on 商5 and half-cadences on a long 徵 — asks to return to A.
 *   A3  — closing variation, consequent-weighted, firm 宫 final.
 *   COD — 4-bar coda cadence: 商-宫-羽-徵 fall onto a long vibrato 宫
 *         over a low fifth.
 *   YU1/YU2 — the ENDGAME set: 羽调式 color (same collection centered on
 *         B 羽), an octave down, half the density, long tones — elegy
 *         rather than air. The heartbeat bed (cues.ts) sits under it.
 *
 * Form: cycles of [A-variant, A-variant, B, A-variant] — the classic
 * A A B A — with the three A-variants rotating each cycle and the coda
 * appended every second cycle, so no two consecutive cycles are literal
 * repeats. Endgame alternates YU1/YU2.
 *
 * Voices:
 *   lead — guzheng: two detuned Karplus-Strong strings + pick transient
 *          (cues.zhengNoteBuffer), through a small resonant "body" (three
 *          fixed bandpasses ~210/430/880Hz mixed low). Techniques from the
 *          score: 滑音 (playbackRate glide from −1.5 semitones over 85ms)
 *          and delayed-onset 颤音 (4.6Hz playbackRate LFO on long notes).
 *   bass — sparse guqin-like plucks on phrase downbeats only: single
 *          darker KS string an octave (or two) below, lowpassed.
 *   No pads, no drones, no breath beds.
 *
 * Space: a Schroeder reverb (4 combs 29.7–43.7ms with damped feedback +
 * 2 allpasses, RT60 ≈ 1.6s, 22% wet, lows cut) and a −4.5dB highshelf on
 * the music sum so the plucks sit warm. Music bus only.
 *
 * Dynamics: setIntensity (wired to remaining material) never changes the
 * notes — it removes layers: full accompaniment ≥0.55, first-downbeat
 * only ≥0.3, none below; under 0.35 the B phrase is replaced by the quiet
 * A3 so the music thins as the board empties. setPhase('endgame') switches
 * to the YU set at the next bar line plus a one-bar breath.
 *
 * Scheduling: 250ms lookahead timer fills a 0.9s window on the audio
 * clock. ALL timing comes from the score; the only seeded variation is
 * micro-timing (±12ms) and velocity (±8%) — never note choice.
 *
 * Offline twins: buildUnderscoreProbe (cue 'underscore', used by the
 * numeric probe + mix-worst-case) and renderUnderscoreOffline (the
 * capture harness "ear": renders A+B / the YU set / a reverb impulse to a
 * PCM16 buffer and returns the exact scheduled score for onset+pitch
 * verification — see tools/scenarios/music-verify.mjs).
 */
import { Rng } from '../core/rng';
import type { MatchPhase } from '../core/types';
import { makeLimiter } from './AudioEngine';
import { zhengNoteBuffer, type CueBuilder } from './cues';

export const UNDERSCORE_BPM = 68;
const SPB = 60 / UNDERSCORE_BPM; // seconds per beat (2/4 — one bar = 2 beats)
const ROOT = 293.66; // D4 = 宫
const PENT = [0, 2, 4, 7, 9]; // 宫 商 角 徵 羽 in semitones

type Tech = 0 | 1 | 2 | 3; // bit 1 = 滑音 slide-in, bit 2 = 颤音 vibrato
/** [beat, degree 0..4, octave, durationBeats, velocity, technique] */
type Note = [number, number, number, number, number, Tech];

interface Section {
  name: string;
  beats: number;
  lead: Note[];
  bass: Note[];
}

function degFreq(deg: number, oct: number): number {
  return ROOT * Math.pow(2, (PENT[deg] + 12 * oct) / 12);
}

// ---------------------------------------------------------------------------
// the score
// ---------------------------------------------------------------------------

/** A — theme. Question held on 商; answer resolves 滑音 into a long 宫. */
const SEC_A: Section = {
  name: 'A',
  beats: 16,
  lead: [
    [0, 0, 0, 1, 0.72, 0], // 宫 — the tune opens on the tonic
    [1, 1, 0, 0.5, 0.6, 0],
    [1.5, 2, 0, 0.5, 0.62, 0],
    [2, 3, 0, 1.5, 0.78, 2], // held 徵, vibrato blooms late
    [3.5, 4, 0, 0.5, 0.58, 0],
    [4, 3, 0, 1, 0.7, 0],
    [5, 2, 0, 0.5, 0.62, 0],
    [5.5, 1, 0, 0.5, 0.58, 0],
    [6, 1, 0, 2, 0.66, 2], // the question: long 商, off-tonic … breath
    [8.5, 2, 0, 0.75, 0.66, 1], // the answer enters after the rest, 滑 into 角
    [9.25, 3, 0, 0.75, 0.7, 0],
    [10, 2, 0, 0.5, 0.62, 0],
    [10.5, 1, 0, 0.5, 0.6, 0],
    [11, 0, 0, 1, 0.66, 0],
    [12, 4, -1, 0.5, 0.58, 0],
    [12.5, 0, 0, 2.5, 0.8, 3], // 落宫 — slide+vibrato resolution, then rest
  ],
  bass: [
    [0, 0, -1, 2, 0.55, 0],
    [4, 3, -2, 2, 0.45, 0],
    [8.5, 0, -1, 2, 0.5, 0],
    [12.5, 0, -2, 3, 0.55, 0],
  ],
};

/** A2 — varied repeat: ornamented head, octave lift, question on 徵. */
const SEC_A2: Section = {
  name: 'A2',
  beats: 16,
  lead: [
    [0, 0, 0, 0.5, 0.68, 0],
    [0.5, 1, 0, 0.5, 0.58, 0],
    [1, 2, 0, 1, 0.66, 1],
    [2, 3, 0, 1.5, 0.76, 2],
    [3.5, 0, 1, 0.5, 0.62, 0], // octave-lift ornament
    [4, 4, 0, 1, 0.7, 0],
    [5, 3, 0, 0.5, 0.64, 0],
    [5.5, 2, 0, 0.5, 0.6, 0],
    [6, 3, 0, 2, 0.66, 2], // question held on 徵 this time
    [8.5, 1, 0, 0.75, 0.64, 0],
    [9.25, 2, 0, 0.75, 0.68, 0],
    [10, 3, 0, 0.5, 0.66, 0],
    [10.5, 2, 0, 0.5, 0.62, 0],
    [11, 1, 0, 1, 0.64, 0],
    [12, 1, 0, 0.5, 0.58, 0],
    [12.5, 0, 0, 2.5, 0.78, 3],
  ],
  bass: [
    [0, 0, -1, 2, 0.52, 0],
    [4, 4, -2, 2, 0.45, 0],
    [8.5, 3, -2, 2, 0.48, 0],
    [12.5, 0, -2, 3, 0.55, 0],
  ],
};

/** B — the lift: 羽/上宫 register, peak on 商5, half cadence on 徵. */
const SEC_B: Section = {
  name: 'B',
  beats: 16,
  lead: [
    [0, 4, 0, 1, 0.74, 0], // 羽 — up we go
    [1, 0, 1, 1, 0.78, 1], // 滑 into the high 宫
    [2, 4, 0, 0.5, 0.66, 0],
    [2.5, 3, 0, 0.5, 0.64, 0],
    [3, 4, 0, 2, 0.72, 2], // held 羽 … breath
    [5.5, 3, 0, 0.5, 0.64, 0],
    [6, 4, 0, 0.5, 0.66, 0],
    [6.5, 0, 1, 1.5, 0.8, 0],
    [8, 1, 1, 1, 0.76, 0], // the peak: 商5
    [9, 0, 1, 0.5, 0.7, 0],
    [9.5, 4, 0, 0.5, 0.66, 0],
    [10, 3, 0, 1, 0.68, 0],
    [11, 2, 0, 0.5, 0.62, 0],
    [11.5, 3, 0, 0.5, 0.64, 0],
    [12, 3, 0, 2.5, 0.72, 2], // half cadence: long 徵 asks for A again
  ],
  bass: [
    [0, 4, -2, 2, 0.5, 0],
    [4, 3, -2, 2, 0.45, 0],
    [8, 3, -1, 2, 0.52, 0], // open fifth under the peak
    [12, 3, -2, 2.5, 0.5, 0],
  ],
};

/** A3 — closing variation: consequent-weighted, firm long 宫 final. */
const SEC_A3: Section = {
  name: 'A3',
  beats: 16,
  lead: [
    [0, 0, 0, 1, 0.7, 0],
    [1, 1, 0, 0.5, 0.6, 0],
    [1.5, 2, 0, 0.5, 0.62, 0],
    [2, 3, 0, 1.5, 0.76, 2],
    [3.5, 4, 0, 0.5, 0.6, 0],
    [4, 3, 0, 1.5, 0.68, 0],
    [5.5, 2, 0, 0.5, 0.6, 0],
    [6, 1, 0, 1, 0.62, 0],
    [7, 0, 0, 1, 0.64, 0], // flows on instead of holding the question
    [8.5, 4, -1, 0.75, 0.6, 0],
    [9.25, 0, 0, 0.75, 0.64, 0],
    [10, 1, 0, 1, 0.66, 0],
    [11, 0, 0, 0.5, 0.6, 0],
    [11.5, 4, -1, 0.5, 0.58, 0],
    [12, 0, 0, 3, 0.78, 3], // final 宫, longest note of the set
  ],
  bass: [
    [0, 0, -1, 2, 0.52, 0],
    [4, 3, -2, 2, 0.45, 0],
    [8.5, 4, -2, 2, 0.46, 0],
    [12, 0, -2, 3, 0.56, 0],
  ],
};

/** Coda — 4-bar falling cadence onto a low fifth. */
const SEC_CODA: Section = {
  name: 'CODA',
  beats: 8,
  lead: [
    [0, 1, 0, 1, 0.6, 0],
    [1, 0, 0, 1, 0.62, 0],
    [2, 4, -1, 1.5, 0.58, 0],
    [3.5, 3, -1, 0.5, 0.54, 0],
    [4, 0, 0, 3.5, 0.72, 2],
  ],
  bass: [
    [4, 0, -2, 3, 0.5, 0],
    [4, 3, -1, 3, 0.32, 0], // fifth above — closing dyad color
  ],
};

/** YU1 — endgame elegy: 羽 center, low register, long tones. */
const SEC_YU1: Section = {
  name: 'YU1',
  beats: 16,
  lead: [
    [0, 4, -1, 2.5, 0.62, 2],
    [3, 3, -1, 1.5, 0.56, 0],
    [5, 2, -1, 2, 0.58, 1],
    [7.5, 4, -1, 0.5, 0.52, 0],
    [8, 0, 0, 2, 0.6, 2],
    [10.5, 4, -1, 1, 0.55, 0],
    [12, 4, -1, 3, 0.62, 3], // settles on 羽 — the minor-color tonic
  ],
  bass: [
    [0, 4, -2, 3, 0.45, 0],
    [8, 2, -2, 3, 0.4, 0],
  ],
};

/** YU2 — endgame variation, sinking a further octave at the close. */
const SEC_YU2: Section = {
  name: 'YU2',
  beats: 16,
  lead: [
    [0, 1, -1, 2, 0.58, 0],
    [2.5, 2, -1, 1, 0.54, 0],
    [4, 4, -1, 2.5, 0.6, 2],
    [7, 3, -1, 1, 0.54, 0],
    [8, 2, -1, 1.5, 0.56, 1],
    [10, 1, -1, 1.5, 0.54, 0],
    [12, 4, -2, 3, 0.6, 2],
  ],
  bass: [
    [0, 1, -2, 3, 0.42, 0],
    [8, 4, -2, 3, 0.42, 0],
  ],
};

// ---------------------------------------------------------------------------
// score cursor — walks the form; intensity gates LAYERS, never notes
// ---------------------------------------------------------------------------

type Mode = 'main' | 'endgame';

interface ScoreEvent {
  beat: number; // absolute beats from music start
  freq: number;
  durBeats: number;
  vel: number;
  tech: Tech;
  voice: 0 | 1; // 0 lead, 1 bass
}

function modeOf(phase: MatchPhase): Mode {
  return phase === 'endgame' ? 'endgame' : 'main';
}

class ScoreCursor {
  readonly mode: Mode;
  private cycle = 0;
  private slot = 0;
  private slots: Section[];
  private sectionStart: number;
  private events: ScoreEvent[] = [];
  private idx = 0;

  constructor(
    mode: Mode,
    private getIntensity: () => number,
    startBeat = 0,
    private formOverride?: Section[],
  ) {
    this.mode = mode;
    this.sectionStart = startBeat;
    this.slots = this.computeSlots();
    this.loadSection();
  }

  /** A A B A with rotating A-variants; coda every 2nd cycle; YU alternates */
  private computeSlots(): Section[] {
    if (this.formOverride) return this.formOverride;
    if (this.mode === 'endgame') return [SEC_YU1, SEC_YU2];
    const pool = [SEC_A, SEC_A2, SEC_A3];
    const c = this.cycle;
    const mid = this.getIntensity() < 0.35 ? SEC_A3 : SEC_B; // thin: drop B
    const slots = [pool[c % 3], pool[(c + 1) % 3], mid, pool[(c + 2) % 3]];
    if (c % 2 === 1) slots.push(SEC_CODA);
    return slots;
  }

  private loadSection(): void {
    const sec = this.slots[this.slot];
    const inten = this.getIntensity();
    const evs: ScoreEvent[] = [];
    for (const [b, d, o, dur, v, tech] of sec.lead)
      evs.push({ beat: this.sectionStart + b, freq: degFreq(d, o), durBeats: dur, vel: v, tech, voice: 0 });
    // accompaniment thins first: full ≥0.55, section downbeat only ≥0.3
    const bassKeep = inten >= 0.55 ? sec.bass : inten >= 0.3 ? sec.bass.slice(0, 1) : [];
    for (const [b, d, o, dur, v, tech] of bassKeep)
      evs.push({ beat: this.sectionStart + b, freq: degFreq(d, o), durBeats: dur, vel: v, tech, voice: 1 });
    evs.sort((a, b) => a.beat - b.beat || a.voice - b.voice);
    this.events = evs;
    this.idx = 0;
  }

  next(): ScoreEvent {
    while (this.idx >= this.events.length) {
      this.sectionStart += this.slots[this.slot].beats;
      this.slot++;
      if (this.slot >= this.slots.length) {
        this.slot = 0;
        this.cycle++;
        this.slots = this.computeSlots();
      }
      this.loadSection();
    }
    return this.events[this.idx++];
  }
}

// ---------------------------------------------------------------------------
// graph: body resonance + dark bass filter + Schroeder reverb + highshelf
// ---------------------------------------------------------------------------

interface MusicGraph {
  leadIn: GainNode;
  bassIn: GainNode;
  /** reverb send input — exposed for the impulse-response probe */
  wetIn: GainNode;
  out: GainNode;
  dispose(): void;
}

function allpass(ctx: BaseAudioContext, input: AudioNode, dS: number, g: number): AudioNode {
  const sum = ctx.createGain();
  const delay = ctx.createDelay(0.05);
  delay.delayTime.value = dS;
  const fb = ctx.createGain();
  fb.gain.value = g;
  const ff = ctx.createGain();
  ff.gain.value = -g;
  const out = ctx.createGain();
  input.connect(sum);
  sum.connect(delay);
  delay.connect(fb).connect(sum);
  input.connect(ff).connect(out);
  delay.connect(out);
  return out;
}

/** 4 damped combs + 2 allpasses, RT60 ≈ 1.6s. Delays sit above the 128-
 * sample render quantum so feedback loops keep their authored times. */
function buildSchroeder(ctx: BaseAudioContext, input: AudioNode): AudioNode {
  const merge = ctx.createGain();
  merge.gain.value = 0.25;
  for (const d of [0.0297, 0.0341, 0.0393, 0.0437]) {
    const delay = ctx.createDelay(0.1);
    delay.delayTime.value = d;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 3200;
    damp.Q.value = -3;
    const fb = ctx.createGain();
    fb.gain.value = Math.pow(10, (-3 * d) / 1.6);
    input.connect(delay);
    delay.connect(damp).connect(fb).connect(delay);
    delay.connect(merge);
  }
  return allpass(ctx, allpass(ctx, merge, 0.0061, 0.7), 0.0029, 0.7);
}

function buildMusicGraph(ctx: BaseAudioContext, dest: AudioNode): MusicGraph {
  const sum = ctx.createGain();
  const shelf = ctx.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = 3800;
  shelf.gain.value = -4.5;
  const out = ctx.createGain();
  sum.connect(shelf);
  shelf.connect(out); // dry
  // reverb send: lows cut so the D2 plucks don't mud the tail
  const wetIn = ctx.createGain();
  const sendHp = ctx.createBiquadFilter();
  sendHp.type = 'highpass';
  sendHp.frequency.value = 160;
  shelf.connect(sendHp).connect(wetIn);
  const wet = buildSchroeder(ctx, wetIn);
  const wetG = ctx.createGain();
  wetG.gain.value = 0.22;
  wet.connect(wetG).connect(out);
  out.connect(dest);
  // lead: dry string + three fixed body resonances mixed low
  const leadIn = ctx.createGain();
  leadIn.connect(sum);
  const body: Array<[number, number, number]> = [
    [210, 2.2, 0.1],
    [430, 2.0, 0.08],
    [880, 1.8, 0.055],
  ];
  for (const [f, q, g] of body) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = q;
    const bg = ctx.createGain();
    bg.gain.value = g;
    leadIn.connect(bp).connect(bg).connect(sum);
  }
  // bass: darker — single lowpass
  const bassIn = ctx.createGain();
  const blp = ctx.createBiquadFilter();
  blp.type = 'lowpass';
  blp.frequency.value = 1500;
  bassIn.connect(blp).connect(sum);
  return {
    leadIn,
    bassIn,
    wetIn,
    out,
    dispose() {
      out.disconnect();
    },
  };
}

// ---------------------------------------------------------------------------
// one note: buffer + velocity gain + 滑音/颤音 playbackRate automation
// ---------------------------------------------------------------------------

function scheduleNoteEvent(
  ctx: BaseAudioContext,
  g: MusicGraph,
  t: number,
  ev: ScoreEvent,
  vel: number,
): void {
  const lead = ev.voice === 0;
  const buf = lead
    ? zhengNoteBuffer(ctx, ev.freq, { seed: 0x92f1, bright: 0.85, strings: 2 })
    : zhengNoteBuffer(ctx, ev.freq, { seed: 0x6a11, bright: 0.3, strings: 1, ringS: 3.4 });
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const gn = ctx.createGain();
  gn.gain.value = Math.pow(vel, 1.5) * (lead ? 0.34 : 0.3);
  src.connect(gn).connect(lead ? g.leadIn : g.bassIn);
  if (lead && (ev.tech & 1) !== 0) {
    // 滑音: enter ~1.5 semitones flat, glide up over 85ms
    src.playbackRate.setValueAtTime(0.917, t);
    src.playbackRate.exponentialRampToValueAtTime(1, t + 0.085);
  }
  if (lead && (ev.tech & 2) !== 0) {
    // 颤音: delayed-onset vibrato, 4.6Hz, ±10 cents
    const durS = ev.durBeats * SPB;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 4.6;
    const lg = ctx.createGain();
    const dly = Math.min(0.45, durS * 0.35);
    lg.gain.setValueAtTime(0, t);
    lg.gain.setValueAtTime(0, t + dly);
    lg.gain.linearRampToValueAtTime(0.006, t + dly + 0.35);
    lfo.connect(lg).connect(src.playbackRate);
    lfo.start(t);
    lfo.stop(t + buf.duration);
  }
  src.start(t);
}

/**
 * Schedule every score event whose onset falls inside [t0, t0+span−0.35s]
 * into a fresh music graph on `dest`. Shared by the offline probe, the
 * offline renderer and (in incremental form) the live scheduler, so what
 * the probes hear is exactly what the game plays. Returns the performed
 * events (post micro-jitter) for score-vs-render verification.
 */
function scheduleScoreSpan(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  span: number,
  mode: Mode,
  intensity: number,
  form?: Section[],
): Array<{ t: number; ev: ScoreEvent; vel: number }> {
  const g = buildMusicGraph(ctx, dest);
  const cursor = new ScoreCursor(mode, () => intensity, 0, form);
  const jitter = new Rng(0x5eed);
  const performed: Array<{ t: number; ev: ScoreEvent; vel: number }> = [];
  for (;;) {
    const ev = cursor.next();
    if (ev.beat * SPB > span - 0.35) break;
    const jt = jitter.range(-0.012, 0.012);
    const jv = jitter.range(0.92, 1.08);
    const t = Math.max(t0, t0 + ev.beat * SPB + jt);
    const vel = Math.min(1, ev.vel * jv);
    scheduleNoteEvent(ctx, g, t, ev, vel);
    performed.push({ t: t - t0, ev, vel });
  }
  return performed;
}

// ---------------------------------------------------------------------------
// live player
// ---------------------------------------------------------------------------

export class Underscore {
  private ctx: AudioContext | null = null;
  private graph: MusicGraph | null = null;
  private timer: number | null = null;
  private cursor: ScoreCursor | null = null;
  private nextEv: ScoreEvent | null = null;
  private t0 = 0; // audio-clock time of beat 0
  private lastBeat = 0;
  private intensity = 1;
  private phase: MatchPhase = 'opening';
  private pendingMode: Mode | null = null;
  private jitter = new Rng(0x5eed);
  private scheduled = 0;

  get running(): boolean {
    return this.timer !== null;
  }

  start(ctx: AudioContext, dest: AudioNode): void {
    if (this.timer !== null) return;
    this.ctx = ctx;
    this.graph = buildMusicGraph(ctx, dest);
    this.jitter = new Rng(0x5eed);
    this.scheduled = 0;
    this.lastBeat = 0;
    this.pendingMode = null;
    this.t0 = ctx.currentTime + 0.3; // one breath before the first note
    this.cursor = new ScoreCursor(modeOf(this.phase), () => this.intensity);
    this.nextEv = this.cursor.next();
    this.timer = window.setInterval(() => this.tick(), 250);
    this.tick();
  }

  stop(fadeS = 1.2): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const ctx = this.ctx;
    const g = this.graph;
    if (ctx && g) {
      const t = ctx.currentTime;
      g.out.gain.setValueAtTime(g.out.gain.value, t);
      g.out.gain.linearRampToValueAtTime(0.0001, t + fadeS);
      window.setTimeout(() => g.dispose(), (fadeS + 0.15) * 1000);
    }
    this.graph = null;
    this.cursor = null;
    this.nextEv = null;
  }

  setIntensity(x: number): void {
    this.intensity = x < 0 ? 0 : x > 1 ? 1 : x;
  }

  setPhase(phase: MatchPhase): void {
    if (phase === this.phase) return;
    this.phase = phase;
    const m = modeOf(phase);
    if (this.cursor && this.cursor.mode !== m) this.pendingMode = m;
  }

  /** verification hook (published as __fx.debug.musicState by wiring) */
  debugState(): Record<string, unknown> {
    return {
      running: this.running,
      phase: this.phase,
      mode: this.cursor?.mode ?? null,
      pendingMode: this.pendingMode,
      intensity: this.intensity,
      scheduled: this.scheduled,
      beat: this.ctx ? (this.ctx.currentTime - this.t0) / SPB : 0,
      ctxState: this.ctx?.state ?? 'none',
    };
  }

  private tick(): void {
    const ctx = this.ctx;
    const g = this.graph;
    if (!ctx || !g || !this.cursor) return;
    // phase switch lands on the next bar line + a one-bar breath
    if (this.pendingMode !== null) {
      if (this.pendingMode !== this.cursor.mode) {
        const nowBeat = (ctx.currentTime - this.t0) / SPB;
        const from = Math.max(nowBeat, this.lastBeat);
        const switchBeat = Math.ceil(from / 2) * 2 + 2;
        this.cursor = new ScoreCursor(this.pendingMode, () => this.intensity, switchBeat);
        this.nextEv = this.cursor.next();
      }
      this.pendingMode = null;
    }
    const horizon = ctx.currentTime + 0.9;
    while (this.nextEv) {
      const ev = this.nextEv;
      const tIdeal = this.t0 + ev.beat * SPB;
      if (tIdeal >= horizon) break;
      const jt = this.jitter.range(-0.012, 0.012);
      const jv = this.jitter.range(0.92, 1.08);
      // never schedule into the past (e.g. after a long tab-hidden stall)
      if (tIdeal > ctx.currentTime - 0.05) {
        scheduleNoteEvent(ctx, g, Math.max(ctx.currentTime + 0.01, tIdeal + jt), ev, Math.min(1, ev.vel * jv));
        this.scheduled++;
      }
      this.lastBeat = ev.beat;
      this.nextEv = this.cursor.next();
    }
  }
}

// ---------------------------------------------------------------------------
// offline twins
// ---------------------------------------------------------------------------

/**
 * Cue 'underscore' — same score, same graph, rendered offline. params:
 * duration (default 8s), intensity (default 0.85), endgame (>0 → YU set).
 * Used by audio-probe.mjs and the mix-worst-case compound probe.
 */
export const buildUnderscoreProbe: CueBuilder = (ctx, dest, t0, params) => {
  const span = params?.duration ?? 8;
  const mode: Mode = (params?.endgame ?? 0) > 0 ? 'endgame' : 'main';
  const intensity = params?.intensity ?? 0.85;
  scheduleScoreSpan(ctx, dest, t0, span, mode, intensity);
  return span;
};

export interface UnderscoreRender {
  sampleRate: number;
  seconds: number;
  bpm: number;
  peak: number;
  /** mono 16-bit little-endian PCM, base64 */
  pcm16: string;
  /** the exact performed score (post micro-jitter) for verification */
  score: Array<{
    t: number;
    beat: number;
    freq: number;
    durS: number;
    vel: number;
    tech: number;
    voice: 'lead' | 'bass';
  }>;
}

/**
 * Render the underscore offline @48kHz mono through the same limiter as
 * the live chain. modes:
 *   'main'      — the full A+B cycle (default 30.5s)
 *   'endgame'   — the YU elegy set (default 14s)
 *   'reverb-ir' — a 20ms noise burst through the reverb send only, for
 *                 numeric proof the Schroeder tail exists and decays
 * Published as __fx.debug.musicRender by wiring.ts; music-verify.mjs
 * pitch-tracks the buffer against `score`, music-render.mjs writes WAVs.
 */
export async function renderUnderscoreOffline(
  opts: { mode?: 'main' | 'endgame' | 'reverb-ir'; seconds?: number; intensity?: number } = {},
): Promise<UnderscoreRender> {
  const mode = opts.mode ?? 'main';
  const sr = 48000;
  const seconds = opts.seconds ?? (mode === 'main' ? 30.5 : mode === 'endgame' ? 14 : 4);
  const ctx = new OfflineAudioContext(1, Math.round(seconds * sr), sr);
  const limiter = makeLimiter(ctx);
  limiter.connect(ctx.destination);
  let score: UnderscoreRender['score'] = [];
  if (mode === 'reverb-ir') {
    const g = buildMusicGraph(ctx, limiter);
    const burst = ctx.createBuffer(1, Math.round(0.02 * sr), sr);
    const d = burst.getChannelData(0);
    const rng = new Rng(0x1417);
    for (let i = 0; i < d.length; i++) d[i] = (rng.next() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource();
    src.buffer = burst;
    const bg = ctx.createGain();
    bg.gain.value = 0.8;
    src.connect(bg).connect(g.wetIn);
    src.start(0.05);
  } else {
    const form = mode === 'main' ? [SEC_A, SEC_B] : [SEC_YU1, SEC_YU2];
    const performed = scheduleScoreSpan(ctx, limiter, 0, seconds, mode, opts.intensity ?? 1, form);
    score = performed.map(({ t, ev, vel }) => ({
      t,
      beat: ev.beat,
      freq: ev.freq,
      durS: ev.durBeats * SPB,
      vel,
      tech: ev.tech,
      voice: ev.voice === 0 ? ('lead' as const) : ('bass' as const),
    }));
  }
  const rendered = await ctx.startRendering();
  const data = rendered.getChannelData(0);
  // 0.25s tail fade so the PCM (and any WAV written from it) ends clean
  const fadeN = Math.min(data.length, Math.round(0.25 * sr));
  for (let i = 0; i < fadeN; i++) data[data.length - 1 - i] *= i / fadeN;
  let peak = 0;
  const i16 = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const v = Math.max(-1, Math.min(1, data[i]));
    const a = Math.abs(v);
    if (a > peak) peak = a;
    i16[i] = Math.round(v * 32767);
  }
  const bytes = new Uint8Array(i16.buffer);
  let pcm16 = '';
  const CHUNK = 32766; // multiple of 3 → concatenated base64 stays valid
  for (let i = 0; i < bytes.length; i += CHUNK) {
    let s = '';
    const end = Math.min(bytes.length, i + CHUNK);
    for (let j = i; j < end; j++) s += String.fromCharCode(bytes[j]);
    pcm16 += btoa(s);
  }
  return { sampleRate: sr, seconds, bpm: UNDERSCORE_BPM, peak, pcm16, score };
}
