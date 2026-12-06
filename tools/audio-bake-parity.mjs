// Compare every shipped dry note with a live Tone.FMSynth render.
// Onset must land within 1 ms after the manifest trim. Browser decode stays
// in tools/ so CI's node --test run never needs Chrome.
//   node tools/audio-bake-parity.mjs
//   node tools/audio-bake-parity.mjs --limit=4

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICES, onsetSec, level, spectrum, b64ToFloats } from './audio-bake-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'audio');
const RATE = 48000;
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.slice(8)) : 0;

const modules = process.env.COLDLOAD_MODULES
  || (fs.existsSync('C:/Users/rober/AppData/Local/Temp/aim-dojo-n64-puppeteer/node_modules/puppeteer-core')
    ? 'C:/Users/rober/AppData/Local/Temp/aim-dojo-n64-puppeteer/node_modules'
    : 'C:/Users/rober/AppData/Local/Temp/aim-dojo-parcel-e-puppeteer/node_modules');
const tonePath = process.env.TONE_JS || 'C:/Users/rober/AppData/Local/Temp/aim-dojo-chip-test-draft/Tone-14.8.49.js';
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function renderNote(patch, freq, gate, seconds, rate, velocity) {
  const buf = await Tone.Offline(() => {
    const synth = new Tone.FMSynth(patch).toDestination();
    synth.triggerAttackRelease(freq, gate, 0, velocity);
  }, seconds, 1, rate);
  const data = buf.get().getChannelData(0);
  const copy = new Float32Array(data.length);
  copy.set(data);
  const bytes = new Uint8Array(copy.buffer);
  let bin = '';
  const size = 4096;
  for (let i = 0; i < bytes.length; i += size) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + size, bytes.length)));
  }
  return btoa(bin);
}

async function decodeOgg(b64, rate) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const ctx = new AudioContext({ sampleRate: rate });
  const audio = await ctx.decodeAudioData(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  const data = audio.getChannelData(0);
  const copy = new Float32Array(data.length);
  copy.set(data);
  const bytes = new Uint8Array(copy.buffer);
  let raw = '';
  const size = 4096;
  for (let i = 0; i < bytes.length; i += size) {
    raw += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + size, bytes.length)));
  }
  return { b64: btoa(raw), rate: audio.sampleRate };
}

function sliceTrim(samples, rate, trimSec) {
  const skip = Math.max(0, Math.round(trimSec * rate));
  return skip ? samples.subarray(skip) : samples;
}

function compare(live, decoded, rate) {
  const n = Math.min(live.length, decoded.length);
  const a = live.subarray(0, n);
  const b = decoded.subarray(0, n);
  const liveLevel = level(a);
  const fileLevel = level(b);
  const liveOn = onsetSec(a, rate);
  const fileOn = onsetSec(b, rate);
  const at = Math.round((liveOn + 0.06) * rate);
  const liveS = spectrum(a, rate, at);
  const fileS = spectrum(b, rate, at);
  return {
    onsetMs: Math.abs(fileOn - liveOn) * 1000,
    rmsRatio: fileLevel.rms / Math.max(1e-9, liveLevel.rms),
    peakRatio: fileLevel.peak / Math.max(1e-9, liveLevel.peak),
    centroidDelta: Math.abs(fileS.centroid - liveS.centroid),
    centroid: liveS.centroid,
    peakDelta: Math.abs(fileS.peakHz - liveS.peakHz),
    peakHz: liveS.peakHz
  };
}

function fail(row) {
  if (row.onsetMs > 1) return 'onset ' + row.onsetMs.toFixed(3) + ' ms';
  if (row.rmsRatio < 0.82 || row.rmsRatio > 1.18) return 'rms ' + row.rmsRatio.toFixed(3);
  // High FM partials overshoot after Opus. One passing run peaked at 1.606. The ceiling leaves room for that live render to jitter. A doubled peak still fails. RMS stays inside 18%.
  if (row.peakRatio < 0.72 || row.peakRatio > 1.85) return 'peak ' + row.peakRatio.toFixed(3);
  if (row.peakHz > 20 && row.peakDelta > Math.max(12, row.peakHz * 0.03)) return 'pitch ' + row.peakDelta.toFixed(1);
  if (row.centroid > 40 && row.centroidDelta > Math.max(60, row.centroid * 0.1)) return 'centroid ' + row.centroidDelta.toFixed(1);
  return '';
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8'));
  const req = createRequire(path.join(modules, 'puppeteer-core', 'package.json'));
  const puppeteer = req('puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--no-first-run']
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(120000);
  await page.addScriptTag({ path: tonePath });
  const problems = [];
  let peakMax = 0;
  try {
    for (const timbre of Object.keys(manifest.voices)) {
      const voice = manifest.voices[timbre];
      const spec = VOICES[timbre];
      const trim = +voice.trimSec || +manifest.trimSec || 0;
      const keys = Object.keys(voice.files);
      const check = limit > 0 ? keys.slice(0, limit) : keys;
      for (const key of check) {
        const ogg = fs.readFileSync(path.join(OUT, voice.files[key])).toString('base64');
        const liveB64 = await page.evaluate(renderNote, spec.patch, Number(key), spec.gateSec, spec.seconds, RATE, 1);
        const dec = await page.evaluate(decodeOgg, ogg, RATE);
        const row = compare(b64ToFloats(liveB64), sliceTrim(b64ToFloats(dec.b64), dec.rate, trim), RATE);
        if (row.peakRatio > peakMax) peakMax = row.peakRatio;
        const why = fail(row);
        if (why) problems.push(timbre + ' ' + key + ' ' + why);
      }
      const sample = keys[Math.floor(keys.length / 2)];
      const unityB64 = await page.evaluate(renderNote, spec.patch, Number(sample), spec.gateSec, spec.seconds, RATE, 1);
      const unity = level(b64ToFloats(unityB64));
      for (const vel of manifest.discreteVelocities) {
        const heardB64 = await page.evaluate(renderNote, spec.patch, Number(sample), spec.gateSec, spec.seconds, RATE, vel);
        const heard = level(b64ToFloats(heardB64));
        const ratio = heard.rms / Math.max(1e-9, unity.rms);
        if (Math.abs(ratio - vel) > 0.04) problems.push(timbre + ' vel ' + vel + ' ratio ' + ratio.toFixed(3));
      }
      console.log(timbre + ' notes ' + check.length + ' velocity samples ' + manifest.discreteVelocities.length);
    }
  } finally {
    await browser.close();
  }
  console.log('PEAK_MAX ' + peakMax.toFixed(3));
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error('FAIL ' + problems.length);
    process.exit(1);
  }
  console.log('PARITY_OK');
}

main().catch((err) => {
  console.error(err && err.stack || err);
  process.exit(1);
});
