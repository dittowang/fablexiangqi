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
 * Exits nonzero on any failure.
 */

const CUES = [
  'piece-land-light',
  'piece-land-mid',
  'piece-land-heavy',
  'armor-shift',
  'hoofbeat',
  'chariot-rumble',
  'elephant-step',
  'trebuchet-fire',
  'stone-impact',
  'capture-impact',
  'pigment-disperse',
  'war-drum',
  'check-clear',
  'victory',
  'defeat',
  'ui-tap',
  'select-pluck',
  'underscore',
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

  if (fails.length) throw new Error(`audio probe failures:\n${fails.join('\n')}`);
  console.log('ALL AUDIO PROBES PASS');
};
