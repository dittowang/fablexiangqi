/**
 * AudioEngine — lazy AudioContext + master chain + cue registry.
 *
 * Master chain:  sfxBus ┐
 *                musicBus ┴→ masterGain (volume/mute) → limiter
 *                (gentle DynamicsCompressor) → destination
 *
 * The context is created/resumed only on the first user gesture (unlock());
 * every public method is a safe no-op before that. Cues are pure builders
 * (see cues.ts) so the same code renders live and into an
 * OfflineAudioContext — probeCue() below is the numeric "ear" used by the
 * capture harness.
 */
import {
  CUES,
  startChariotRumble,
  startHeartbeatLoop,
  startHoofLoop,
  startMarchLoop,
  type CueBuilder,
  type CueParams,
  type LoopHandle,
} from './cues';
import { buildUnderscoreProbe } from './underscore';

export const PROBE_SAMPLE_RATE = 48000;

/**
 * mix-worst-case — compound probe cue: the loudest plausible concurrent
 * moment rendered in ONE offline context through the shared limiter.
 * Endgame underscore at full intensity + heartbeat bed + march drum +
 * war-drum alarm, then at t+1.0s a capture-impact stacked with a heavy
 * land knock, armor-shift, ui-tap, stone-impact and the trebuchet thunk
 * (fired at t+0.2 so its 0.86s thunk lands ≈1.06). Probe-checked
 * post-limiter peak must stay ≤ 0.98.
 */
const buildMixWorstCase: CueBuilder = (ctx, dest, t0) => {
  buildUnderscoreProbe(ctx, dest, t0, { duration: 4, intensity: 1, endgame: 1 });
  CUES['war-drum-march'](ctx, dest, t0, { duration: 4 });
  CUES['heartbeat'](ctx, dest, t0, { duration: 4 });
  CUES['war-drum'](ctx, dest, t0 + 0.9);
  CUES['trebuchet-fire'](ctx, dest, t0 + 0.2);
  CUES['capture-impact'](ctx, dest, t0 + 1.0);
  CUES['piece-land-heavy'](ctx, dest, t0 + 1.0);
  CUES['armor-shift'](ctx, dest, t0 + 1.0);
  CUES['ui-tap'](ctx, dest, t0 + 1.0);
  CUES['stone-impact'](ctx, dest, t0 + 1.05);
  return 4.2;
};

/** full registry: every one-shot cue + underscore + compound probe twins */
export const ALL_CUES = {
  ...CUES,
  underscore: buildUnderscoreProbe,
  'mix-worst-case': buildMixWorstCase,
};
export const CUE_NAMES: string[] = Object.keys(ALL_CUES);

/** gentle limiter shared by the live chain and the offline probe chain */
export function makeLimiter(ctx: BaseAudioContext): DynamicsCompressorNode {
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = -10;
  c.knee.value = 8;
  c.ratio.value = 10;
  c.attack.value = 0.002;
  c.release.value = 0.18;
  return c;
}

export type MovementLoopKind = 'hoof' | 'rumble';
export type AmbientKind = 'march' | 'heartbeat';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private volume = 0.8;
  private muted = false;
  private loops = new Map<string, LoopHandle>();

  /** Create/resume the context. Call from a user-gesture handler. */
  unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const limiter = makeLimiter(ctx);
      limiter.connect(ctx.destination);
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      master.connect(limiter);
      const sfx = ctx.createGain();
      sfx.gain.value = 1;
      sfx.connect(master);
      const music = ctx.createGain();
      music.gain.value = 0.9;
      music.connect(master);
      this.ctx = ctx;
      this.masterGain = master;
      this.sfxBus = sfx;
      this.musicBus = music;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** null until the first unlock() */
  get context(): AudioContext | null {
    return this.ctx;
  }
  /** underscore's destination bus (null before unlock) */
  get musicDest(): AudioNode | null {
    return this.musicBus;
  }

  /** Fire a one-shot cue. Safe no-op before unlock or while muted. */
  play(name: string, params?: CueParams): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const builder = ALL_CUES[name as keyof typeof ALL_CUES];
    if (!builder) {
      console.warn(`[audio] unknown cue: ${name}`);
      return;
    }
    builder(this.ctx, this.sfxBus, this.ctx.currentTime + 0.01, params);
  }

  /**
   * Movement loops for wave-2 choreography: hoofbeats while a horse walks,
   * chariot rumble while wheels turn. Keyed by id (piece id) so several
   * can run at once. Not auto-wired to events yet.
   */
  startMovementLoop(kind: MovementLoopKind, id: string): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const key = `${kind}:${id}`;
    if (this.loops.has(key)) return;
    const h =
      kind === 'hoof'
        ? startHoofLoop(this.ctx, this.sfxBus)
        : startChariotRumble(this.ctx, this.sfxBus);
    this.loops.set(key, h);
  }

  stopMovementLoop(kind: MovementLoopKind, id: string): void {
    const key = `${kind}:${id}`;
    const h = this.loops.get(key);
    if (h) {
      h.stop();
      this.loops.delete(key);
    }
  }

  /**
   * Ambient beds (wave 2): the intro march-drum cadence and the endgame
   * heartbeat. Routed to the MUSIC bus (they sit under the underscore, and
   * the music-bus 0.9 trim applies). Share the loops map, so mute /
   * stopAllLoops / game:end kill them too. Idempotent per kind.
   */
  startAmbient(kind: AmbientKind): void {
    if (!this.ctx || !this.musicBus || this.muted) return;
    const key = `amb:${kind}`;
    if (this.loops.has(key)) return;
    const h =
      kind === 'march'
        ? startMarchLoop(this.ctx, this.musicBus)
        : startHeartbeatLoop(this.ctx, this.musicBus);
    this.loops.set(key, h);
  }

  stopAmbient(kind: AmbientKind): void {
    const key = `amb:${kind}`;
    const h = this.loops.get(key);
    if (h) {
      h.stop(kind === 'heartbeat' ? 0.6 : 0.4);
      this.loops.delete(key);
    }
  }

  stopAllLoops(): void {
    for (const h of this.loops.values()) h.stop();
    this.loops.clear();
  }

  setVolume(v: number): void {
    this.volume = v < 0 ? 0 : v > 1 ? 1 : v;
    this.applyGain();
  }
  getVolume(): number {
    return this.volume;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (m) this.stopAllLoops();
    this.applyGain();
  }
  get isMuted(): boolean {
    return this.muted;
  }

  private applyGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const target = this.muted ? 0.0001 : Math.max(0.0001, this.volume);
    this.masterGain.gain.cancelScheduledValues(t);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), t);
    this.masterGain.gain.linearRampToValueAtTime(target, t + 0.06);
  }
}

// ---------------------------------------------------------------------------
// offline numeric probe — the capture harness's "ear"
// ---------------------------------------------------------------------------

/**
 * Render a cue by name through OfflineAudioContext @48kHz (mono) with the
 * SAME limiter as the live chain, and reduce the waveform to
 * { durationS, rms: 20 evenly-bucketed RMS values, peak }.
 * Two passes: a throwaway 128-sample context first, only to learn the
 * builder-reported duration (builders are pure — building never renders).
 */
export async function probeCue(
  name: string,
): Promise<{ durationS: number; rms: number[]; peak: number }> {
  const builder = ALL_CUES[name as keyof typeof ALL_CUES];
  if (!builder) throw new Error(`unknown cue: ${name} (have: ${CUE_NAMES.join(', ')})`);
  const sr = PROBE_SAMPLE_RATE;
  const durationS = (() => {
    const tmp = new OfflineAudioContext(1, 128, sr);
    const g = tmp.createGain();
    g.connect(tmp.destination);
    return builder(tmp, g, 0);
  })();
  const len = Math.max(128, Math.ceil((durationS + 0.05) * sr));
  const ctx = new OfflineAudioContext(1, len, sr);
  const limiter = makeLimiter(ctx);
  limiter.connect(ctx.destination);
  builder(ctx, limiter, 0);
  const rendered = await ctx.startRendering();
  const d = rendered.getChannelData(0);
  const buckets = 20;
  const per = Math.max(1, Math.floor(d.length / buckets));
  const rms: number[] = [];
  let peak = 0;
  for (let b = 0; b < buckets; b++) {
    let sum = 0;
    const start = b * per;
    const end = b === buckets - 1 ? d.length : start + per;
    for (let i = start; i < end; i++) {
      const v = d[i];
      sum += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    rms.push(Math.sqrt(sum / Math.max(1, end - start)));
  }
  return { durationS, rms, peak };
}
