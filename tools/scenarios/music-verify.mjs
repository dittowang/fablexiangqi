/**
 * music-verify.mjs — the numeric ear for the AUTHORED underscore.
 * Run: node tools/capture.mjs run --script tools/scenarios/music-verify.mjs \
 *        --out shots/audio/music
 *
 * Renders the composition offline in-page (__fx.debug.musicRender, same
 * synthesis + limiter as the live chain) and verifies in node that the
 * audio IS the score:
 *   1. main render (full A+B cycle, ~30.5s): onset-detect + autocorrelation
 *      pitch-track; ≥90% of authored onsets must be heard AND pitch-match
 *      within a semitone; ≤15% spurious extra onsets.
 *   2. endgame render (羽 YU set, 14s): same checks.
 *   3. rests: every authored inter-phrase gap ≥2.2s must fall to a real
 *      RMS floor (< 0.35× the median note-attack RMS) — phrases breathe.
 *   4. no clipping (peak ≤ 0.985) and audible (peak ≥ 0.15) on both.
 *   5. reverb: a 20ms burst through the reverb send only must leave a tail
 *      that is present ~1.2s later and has decayed by ~3s (Schroeder alive,
 *      RT ≈ 1.6s).
 *   6. legacy probe shape: cue 'underscore' (8s offline) still shows ≥6
 *      pluck transients on the 20-bucket RMS reduction (audio-probe.mjs
 *      contract).
 * Exits nonzero on any failure.
 */
import { b64ToF32, cents, detectOnsets, median, pitchAt, rmsWindow } from './music-lib.mjs';

const SEMITONE = 100; // cents tolerance

/**
 * Does detected f0 match this authored onset cluster?
 * - monophonic onset: strictly within a semitone of the authored note.
 * - polyphonic onset (lead + bass dyad): a single-f0 tracker legitimately
 *   reports the dyad's common fundamental or an authored note's sub-octave
 *   — accept f0 when every authored note sits within a semitone of an
 *   integer multiple (≤6) of it, or when 2·f0 lands on an authored note.
 * Returns min cents deviation against the accepted interpretation.
 */
function pitchDeviation(f0, freqs) {
  if (!f0) return Infinity;
  const direct = Math.min(...freqs.map((f) => Math.abs(cents(f0, f))));
  if (freqs.length < 2) return direct;
  const sub = Math.min(...freqs.map((f) => Math.abs(cents(2 * f0, f))));
  const asFund = Math.max(
    ...freqs.map((f) => {
      const k = Math.max(1, Math.min(6, Math.round(f / f0)));
      return Math.abs(cents(k * f0, f));
    }),
  );
  return Math.min(direct, sub, asFund);
}

function clusterScore(score) {
  const evs = [...score].sort((a, b) => a.t - b.t);
  const clusters = [];
  for (const e of evs) {
    const c = clusters[clusters.length - 1];
    if (c && e.t - c.t < 0.035) c.freqs.push(e.freq);
    else clusters.push({ t: e.t, freqs: [e.freq] });
  }
  return clusters;
}

function analyzeRender(name, render, check) {
  const sr = render.sampleRate;
  const x = b64ToF32(render.pcm16);
  const clusters = clusterScore(render.score);
  const onsets = detectOnsets(x, sr);

  // per-authored-onset: detected onset nearby? pitch within a semitone?
  let covered = 0;
  let pitchOk = 0;
  const rows = [];
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    const hit = onsets.find((o) => Math.abs(o - c.t) < 0.08);
    if (hit !== undefined) covered++;
    const next = clusters[i + 1];
    const wEnd = Math.min(c.t + 0.27, next ? next.t - 0.015 : Infinity);
    const f0 = pitchAt(x, sr, c.t + 0.025, wEnd);
    const dev = pitchDeviation(f0, c.freqs);
    const ok = dev <= SEMITONE;
    if (ok) pitchOk++;
    rows.push({
      t: +c.t.toFixed(2),
      expect: c.freqs.map((f) => +f.toFixed(1)).join('/'),
      f0: f0 ? +f0.toFixed(1) : null,
      cents: Number.isFinite(dev) ? +dev.toFixed(0) : null,
      onset: hit !== undefined,
      pitch: ok,
    });
  }
  console.log(`--- ${name}: ${clusters.length} authored onsets, ${onsets.length} detected ---`);
  console.log(JSON.stringify(rows));
  const covFrac = covered / clusters.length;
  const pitchFrac = pitchOk / clusters.length;
  check(covFrac >= 0.9, `${name}: onsets heard ${covered}/${clusters.length} (${(covFrac * 100).toFixed(0)}% >= 90%)`);
  check(pitchFrac >= 0.9, `${name}: pitch within a semitone ${pitchOk}/${clusters.length} (${(pitchFrac * 100).toFixed(0)}% >= 90%)`);

  // spurious onsets (nothing authored within 90ms)
  const spurious = onsets.filter((o) => !clusters.some((c) => Math.abs(o - c.t) < 0.09));
  const spurFrac = onsets.length ? spurious.length / onsets.length : 0;
  check(
    spurFrac <= 0.15,
    `${name}: spurious onsets ${spurious.length}/${onsets.length} (${(spurFrac * 100).toFixed(0)}% <= 15%) at [${spurious.map((t) => t.toFixed(2)).join(', ')}]`,
  );

  // rests breathe: authored gaps >= 2.2s must reach a floor before the next attack
  const attackRms = clusters.map((c) => rmsWindow(x, sr, c.t, c.t + 0.3));
  const activeMed = median(attackRms);
  let restCount = 0;
  for (let i = 0; i + 1 < clusters.length; i++) {
    const gap = clusters[i + 1].t - clusters[i].t;
    if (gap < 2.2) continue;
    restCount++;
    const floor = rmsWindow(x, sr, clusters[i + 1].t - 0.75, clusters[i + 1].t - 0.05);
    check(
      floor < 0.35 * activeMed,
      `${name}: rest before t=${clusters[i + 1].t.toFixed(1)} floors (rms ${floor.toFixed(4)} < 0.35×${activeMed.toFixed(4)})`,
    );
  }
  check(restCount >= 2, `${name}: >= 2 authored inter-phrase rests found (${restCount})`);

  // no clipping, audible
  check(render.peak <= 0.985, `${name}: no clipping (peak ${render.peak.toFixed(3)} <= 0.985)`);
  check(render.peak >= 0.15, `${name}: audible (peak ${render.peak.toFixed(3)} >= 0.15)`);
  return { covFrac, pitchFrac };
}

export default async function run({ page, fx }) {
  // retry on the concurrent-agent vite full-reload flake (see audio-match)
  for (let attempt = 1; ; attempt++) {
    try {
      return await runOnce({ fx });
    } catch (e) {
      const msg = String(e && e.message);
      if (!msg.includes('Execution context was destroyed') || attempt >= 3) throw e;
      console.log(`[music-verify] page reloaded under us (attempt ${attempt}) — retrying`);
      await page.waitForTimeout(1500);
      await page.waitForFunction(() => !!window.__fx, undefined, { timeout: 20000 });
      await fx('await fx.ready()');
    }
  }
}

async function runOnce({ fx }) {
  const fails = [];
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
    if (!ok) fails.push(msg);
  };

  await fx('await fx.stepFrames(3)');
  const hooks = await fx('return typeof fx.debug.musicRender');
  check(hooks === 'function', 'musicRender hook published');

  console.log('[music-verify] rendering main (A+B), endgame (YU), reverb IR …');
  const main = await fx('return await fx.debug.musicRender({ mode: "main" })');
  const end = await fx('return await fx.debug.musicRender({ mode: "endgame" })');
  const ir = await fx('return await fx.debug.musicRender({ mode: "reverb-ir" })');

  analyzeRender('main(A+B)', main, check);
  analyzeRender('endgame(YU)', end, check);

  // reverb: burst fires at t=0.05 into the send only → output is pure tail
  const irX = b64ToF32(ir.pcm16);
  const sr = ir.sampleRate;
  const ref = rmsWindow(irX, sr, 0.05, 0.2);
  const tail1 = rmsWindow(irX, sr, 1.05, 1.45);
  const tail2 = rmsWindow(irX, sr, 2.85, 3.25);
  console.log(`reverb IR: ref ${ref.toFixed(5)} tail@1.2s ${tail1.toFixed(5)} tail@3s ${tail2.toFixed(5)}`);
  check(ref > 0.005, `reverb: send is alive (early ${ref.toFixed(5)} > 0.005)`);
  check(tail1 > ref * 0.004, `reverb: tail present at 1.2s (${tail1.toFixed(5)} > ${(ref * 0.004).toFixed(5)})`);
  check(tail2 < tail1 * 0.55, `reverb: tail decays by 3s (${tail2.toFixed(5)} < 0.55×${tail1.toFixed(5)})`);

  // legacy audio-probe contract on the 'underscore' cue (8s, 20 buckets)
  const probe = await fx('return await fx.audioProbe("underscore")');
  let transients = 0;
  for (let i = 1; i < probe.rms.length; i++)
    if (probe.rms[i] > 0.006 && probe.rms[i] > probe.rms[i - 1] * 1.25) transients++;
  check(transients >= 6, `legacy probe: underscore(8s) ${transients} pluck transients >= 6`);
  check(probe.peak <= 0.98, `legacy probe: peak ${probe.peak.toFixed(3)} <= 0.98`);

  if (fails.length) throw new Error(`music-verify failures:\n${fails.join('\n')}`);
  console.log('ALL MUSIC VERIFY CHECKS PASS');
}
