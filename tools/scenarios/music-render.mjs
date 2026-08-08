/**
 * music-render.mjs — writes the authored underscore to WAV for human
 * audition (the only ear that finally matters).
 * Run: node tools/capture.mjs run --script tools/scenarios/music-render.mjs \
 *        --out shots/audio/music
 *
 * Writes (16-bit PCM mono 48kHz, via the same offline render the numeric
 * probe verifies):
 *   shots/audio/underscore-main.wav    — the full A+B cycle (~30.5s)
 *   shots/audio/underscore-endgame.wav — the 羽 elegy set (14s)
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { writeWav16 } from './music-lib.mjs';

export default async function run({ fx }) {
  await fx('await fx.stepFrames(3)');
  const dir = resolve('shots/audio');
  mkdirSync(dir, { recursive: true });

  const main = await fx('return await fx.debug.musicRender({ mode: "main" })');
  const end = await fx('return await fx.debug.musicRender({ mode: "endgame" })');

  const mainPath = resolve(dir, 'underscore-main.wav');
  const endPath = resolve(dir, 'underscore-endgame.wav');
  writeWav16(mainPath, main.pcm16, main.sampleRate);
  writeWav16(endPath, end.pcm16, end.sampleRate);
  console.log(`${mainPath}  (${main.seconds}s, ${main.score.length} notes, peak ${main.peak.toFixed(3)})`);
  console.log(`${endPath}  (${end.seconds}s, ${end.score.length} notes, peak ${end.peak.toFixed(3)})`);
}
