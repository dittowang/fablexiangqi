/**
 * audio-probe.mjs — numeric verification of every synthesized cue.
 * Run: node tools/capture.mjs run --script tools/scenarios/audio-probe.mjs \
 *        --out shots/audio/probe --params "audio=1"
 *
 * Renders each cue through OfflineAudioContext (48kHz, post-limiter) and
 * checks the {durationS, rms[20], peak} numbers:
 *   - every cue: peak <= 0.98 (no clipping)
 *   - piece-land knocks: decayed inside 0.45s
 *   - war-drum: sustains >= 0.5s of energy (low-band 70-100Hz synthesis)
 *   - trebuchet-fire: 3-part envelope (creak / whoosh / thunk humps)
 *   - underscore (8s): >= 6 pluck transients
 * Wave-2 additions:
 *   - footfall cues (footstep / hoof-tick / wheel-click): short + audible,
 *     footstep quieter than a heavy land knock
 *   - war-drum-march (4s @96bpm): quiet (maxRms <= 0.15), periodic
 *     (>= 4 hit transients)
 *   - heartbeat (6.8s / 2.2s period): quiet + SPARSE (energy in <= 45% of
 *     buckets, >= 2 hit transients)
 *   - mix pass: armor-shift + ui-tap raised ~+4dB (peak floors), yet
 *     capture-impact still dominates both
 *   - victory vs defeat phrases measurably differ (transient count +
 *     normalized envelope L1 distance)
 *   - mix-worst-case compound render (underscore + beds + drum + impact
 *     stack in ONE offline context): post-limiter peak <= 0.98
 * Exits nonzero on any failure.
 */

const CUES = [
  'piece-land-light',
  'piece-land-mid',
  'piece-land-heavy',
  'armor-shift',
  'footstep',
  'hoof-tick',
  'wheel-click',
  'hoofbeat',
  'chariot-rumble',
  'elephant-step',
  'trebuchet-fire',
  'stone-impact',
  'capture-impact',
  'pigment-disperse',
  'war-drum',
  'war-drum-march',
  'heartbeat',
  'check-clear',
  'victory',
  'defeat',
  'ui-tap',
  'select-pluck',
  'underscore',
  'mix-worst-case',
];

/** seconds covered by one rms bucket */
const bucketS = (r) => r.durationS / r.rms.length;

/** time of the last bucket whose rms exceeds `thr` (end of that bucket) */
function decayTime(r, thr = 0.02) {
  let last = -1;
  r.rms.forEach((v, i) => {
    if (v > thr) last = i;
  });
  return last < 0 ? 0 : (last + 1) * bucketS(r);
}

/** total seconds with rms above thr */
function sustainTime(r, thr = 0.02) {
  return r.rms.filter((v) => v > thr).length * bucketS(r);
}

/** count local rms humps: maxima > floor, separated by a real valley */
function countHumps(r, floor = 0.015, valleyRatio = 0.6) {
  const a = r.rms;
  const peaks = [];
  for (let i = 0; i < a.length; i++) {
    const l = i > 0 ? a[i - 1] : -1;
    const rt = i < a.length - 1 ? a[i + 1] : -1;
    if (a[i] > floor && a[i] >= l && a[i] > rt) peaks.push(i);
  }
  // merge peaks not separated by a valley below valleyRatio * min(peaks)
  const humps = [];
  for (const p of peaks) {
    if (!humps.length) {
      humps.push(p);
      continue;
    }
    const prev = humps[humps.length - 1];
    let valley = Infinity;
    for (let i = prev; i <= p; i++) valley = Math.min(valley, a[i]);
    if (valley < valleyRatio * Math.min(a[prev], a[p])) humps.push(p);
    else if (a[p] > a[prev]) humps[humps.length - 1] = p;
  }
  return humps.length;
}

/** count pluck transients: rms rising sharply from the previous bucket */
function countTransients(r, riseRatio = 1.25, floor = 0.006) {
  let n = 0;
  for (let i = 1; i < r.rms.length; i++) {
    if (r.rms[i] > floor && r.rms[i] > r.rms[i - 1] * riseRatio) n++;
  }
  return n;
}

export default async ({ fx }) => {
  const results = {};
  for (const name of CUES) {
    results[name] = await fx(`return await fx.audioProbe(${JSON.stringify(name)})`);
  }

  // print compact table
  const rows = CUES.map((name) => {
    const r = results[name];
    return {
      cue: name,
      durS: +r.durationS.toFixed(2),
      peak: +r.peak.toFixed(3),
      maxRms: +Math.max(...r.rms).toFixed(3),
      rms: r.rms.map((v) => +v.toFixed(3)),
    };
  });
  console.log(JSON.stringify(rows, null, 1));

  const fails = [];
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
    if (!ok) fails.push(msg);
  };

  for (const name of CUES) {
    const r = results[name];
    check(r.peak <= 0.98, `${name}: peak ${r.peak.toFixed(3)} <= 0.98`);
    check(r.peak > 0.005, `${name}: audible (peak ${r.peak.toFixed(3)} > 0.005)`);
  }

  for (const name of ['piece-land-light', 'piece-land-mid', 'piece-land-heavy']) {
    const t = decayTime(results[name]);
    check(t <= 0.45, `${name}: knock decays by ${t.toFixed(2)}s <= 0.45s`);
  }

  const drumSustain = sustainTime(results['war-drum']);
  check(drumSustain >= 0.5, `war-drum: sustains ${drumSustain.toFixed(2)}s >= 0.5s`);

  const humps = countHumps(results['trebuchet-fire']);
  check(humps >= 3, `trebuchet-fire: ${humps} envelope parts >= 3 (creak/whoosh/thunk)`);

  const plucks = countTransients(results['underscore']);
  check(plucks >= 6, `underscore(8s): ${plucks} pluck transients >= 6`);

  // --- wave-2: footfall step cues — short, audible, march-safe quiet ---
  for (const name of ['footstep', 'hoof-tick', 'wheel-click']) {
    const r = results[name];
    check(r.durationS <= 0.25, `${name}: short (${r.durationS.toFixed(2)}s <= 0.25s)`);
  }
  check(
    results['footstep'].peak < results['piece-land-heavy'].peak,
    `footstep peak ${results['footstep'].peak.toFixed(3)} < piece-land-heavy ${results['piece-land-heavy'].peak.toFixed(3)} (march stays under move knocks)`,
  );

  // --- wave-2: intro march cadence — quiet + periodic ---
  const march = results['war-drum-march'];
  const marchMax = Math.max(...march.rms);
  check(marchMax <= 0.15, `war-drum-march: quiet bed (maxRms ${marchMax.toFixed(3)} <= 0.15)`);
  const marchHits = countTransients(march, 1.2, 0.004);
  check(marchHits >= 4, `war-drum-march(4s@96bpm): ${marchHits} hit transients >= 4`);

  // --- wave-2: endgame heartbeat — quiet + sparse ---
  const hb = results['heartbeat'];
  const hbMax = Math.max(...hb.rms);
  check(hbMax <= 0.12, `heartbeat: quiet (maxRms ${hbMax.toFixed(3)} <= 0.12)`);
  const hbActive = hb.rms.filter((v) => v > 0.012).length / hb.rms.length;
  check(hbActive <= 0.45, `heartbeat: sparse (${(hbActive * 100).toFixed(0)}% buckets active <= 45%)`);
  const hbHits = countTransients(hb, 1.2, 0.004);
  check(hbHits >= 2, `heartbeat(6.8s/2.2s period): ${hbHits} hit transients >= 2`);

  // --- wave-2 mix pass: armor-shift / ui-tap raised ~+4dB. Wave-1 probe
  // peaks were 0.077 / 0.055; +4dB = x1.585 → expect >= 0.115 / 0.083 ---
  check(results['armor-shift'].peak >= 0.115, `armor-shift raised +4dB: peak ${results['armor-shift'].peak.toFixed(3)} >= 0.115 (wave-1 0.077)`);
  check(results['ui-tap'].peak >= 0.083, `ui-tap raised +4dB: peak ${results['ui-tap'].peak.toFixed(3)} >= 0.083 (wave-1 0.055)`);
  for (const name of ['armor-shift', 'ui-tap', 'piece-land-heavy', 'footstep']) {
    check(
      results['capture-impact'].peak > results[name].peak,
      `capture-impact peak ${results['capture-impact'].peak.toFixed(3)} dominates ${name} ${results[name].peak.toFixed(3)}`,
    );
  }

  // --- wave-2: victory vs defeat phrases measurably differ ---
  const vic = results['victory'];
  const def = results['defeat'];
  const vicHits = countTransients(vic, 1.2, 0.01);
  check(vicHits >= 4, `victory: ${vicHits} ascending bell attacks >= 4`);
  // energy centroid (0..1 of duration): defeat is a front-loaded gong
  // swell; victory's peals keep energy arriving through the phrase
  const centroid = (r) => {
    let num = 0;
    let den = 0;
    r.rms.forEach((v, i) => {
      num += v * (i + 0.5);
      den += v;
    });
    return den > 0 ? num / den / r.rms.length : 0;
  };
  const cv = centroid(vic);
  const cd = centroid(def);
  check(
    cv >= cd + 0.08,
    `phrase shapes: victory centroid ${cv.toFixed(3)} >= defeat ${cd.toFixed(3)} + 0.08 (peal vs front-loaded gong)`,
  );
  const norm = (r) => {
    const m = Math.max(...r.rms, 1e-6);
    return r.rms.map((v) => v / m);
  };
  const nv = norm(vic);
  const nd = norm(def);
  const l1 = nv.reduce((a, v, i) => a + Math.abs(v - nd[i]), 0) / nv.length;
  check(l1 >= 0.2, `victory/defeat normalized envelope L1 distance ${l1.toFixed(3)} >= 0.2`);

  // --- wave-2: compound worst-case stays under the clipping ceiling ---
  const worst = results['mix-worst-case'];
  check(
    worst.peak <= 0.98 && worst.peak >= 0.3,
    `mix-worst-case: post-limiter peak ${worst.peak.toFixed(3)} in [0.3, 0.98]`,
  );

  if (fails.length) throw new Error(`audio probe failures:\n${fails.join('\n')}`);
  console.log('ALL AUDIO PROBES PASS');
};
