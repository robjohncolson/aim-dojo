// Bake dry Opus notes for the N64 tier. Headless Chrome + pinned Tone 14.8.49.
// No reverb and no HRTF go into the files. Run from the repo root:
//   node tools/bake-audio.mjs
//   node tools/bake-audio.mjs --pilot
//
// --pilot renders one note, encodes it, and prints the onset delta. It writes
// nothing under assets/.

import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VOICES, DISCRETE_VELOCITIES, loadThemes, collectFmPitches, collectOrbPitches,
  onsetSec, b64ToFloats, writeWav
} from './audio-bake-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = path.join(ROOT, 'aim-dojo-main.js');
const OUT = path.join(ROOT, 'assets', 'audio');
const RATE = 48000;
const pilot = process.argv.includes('--pilot');
const limitArg = process.argv.find(a => a.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.slice(8)) : 0;

const modules = process.env.COLDLOAD_MODULES
  || (fs.existsSync('C:/Users/rober/AppData/Local/Temp/aim-dojo-n64-puppeteer/node_modules/puppeteer-core')
    ? 'C:/Users/rober/AppData/Local/Temp/aim-dojo-n64-puppeteer/node_modules'
    : 'C:/Users/rober/AppData/Local/Temp/aim-dojo-parcel-e-puppeteer/node_modules');
const tonePath = process.env.TONE_JS || 'C:/Users/rober/AppData/Local/Temp/aim-dojo-chip-test-draft/Tone-14.8.49.js';
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

function requirePuppeteer() {
  const req = createRequire(path.join(modules, 'puppeteer-core', 'package.json'));
  return req('puppeteer-core');
}

async function renderNote(patch, freq, gate, seconds, rate) {
  const buf = await Tone.Offline(() => {
    const synth = new Tone.FMSynth(patch).toDestination();
    synth.triggerAttackRelease(freq, gate, 0, 1);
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

function encodeOpus(wav, ogg) {
  const run = spawnSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', wav,
    '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on', '-application', 'audio',
    '-frame_duration', '2.5', '-ac', '1', ogg
  ], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error('ffmpeg failed for ' + ogg + '\n' + (run.stderr || run.stdout || ''));
}

async function main() {
  if (!fs.existsSync(tonePath)) throw new Error('pinned Tone build not found: ' + tonePath);
  if (!fs.existsSync(chrome)) throw new Error('Chrome not found: ' + chrome);
  const themes = loadThemes(MAIN);
  const pitches = { fm: collectFmPitches(themes), 'fm-orb': collectOrbPitches(themes) };
  const puppeteer = requirePuppeteer();
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--no-first-run']
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(120000);
  await page.addScriptTag({ path: tonePath });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-dojo-bake-'));
  const manifest = {
    version: 1,
    sampleRate: RATE,
    velocityMode: 'linear-gain',
    trimSec: 0,
    discreteVelocities: DISCRETE_VELOCITIES,
    note: 'Dry FM only. Velocity is a playback gain. Chorus and the ?piano=0 graph stay live. Reverb and HRTF are applied at playback.',
    voices: {}
  };
  try {
    if (pilot) {
      const freq = pitches.fm.includes('440.00') ? 440 : Number(pitches.fm[0]);
      const voice = VOICES.fm;
      const b64 = await page.evaluate(renderNote, voice.patch, freq, voice.gateSec, voice.seconds, RATE);
      const live = b64ToFloats(b64);
      const wav = path.join(tmp, 'pilot.wav');
      const ogg = path.join(tmp, 'pilot.ogg');
      writeWav(wav, live, RATE);
      encodeOpus(wav, ogg);
      const decoded = await page.evaluate(decodeOgg, fs.readFileSync(ogg).toString('base64'), RATE);
      const got = b64ToFloats(decoded.b64);
      const liveAt = onsetSec(live, RATE);
      const fileAt = onsetSec(got, decoded.rate);
      console.log(JSON.stringify({
        pilot: true,
        freq,
        liveOnsetMs: +(liveAt * 1000).toFixed(3),
        fileOnsetMs: +(fileAt * 1000).toFixed(3),
        deltaMs: +((fileAt - liveAt) * 1000).toFixed(3),
        rate: decoded.rate,
        oggBytes: fs.statSync(ogg).size
      }));
      return;
    }
    let rendered = 0;
    const trims = [];
    for (const timbre of ['fm', 'fm-orb']) {
      const voice = VOICES[timbre];
      const files = {};
      const dir = path.join(OUT, timbre);
      fs.mkdirSync(dir, { recursive: true });
      const list = limit > 0 ? pitches[timbre].slice(0, limit) : pitches[timbre];
      for (const key of list) {
        const ogg = path.join(dir, key + '.ogg');
        const rel = timbre + '/' + key + '.ogg';
        if (!(fs.existsSync(ogg) && fs.statSync(ogg).size > 400)) {
          const b64 = await page.evaluate(renderNote, voice.patch, Number(key), voice.gateSec, voice.seconds, RATE);
          const live = b64ToFloats(b64);
          const wav = path.join(tmp, 'note.wav');
          writeWav(wav, live, RATE);
          encodeOpus(wav, ogg);
          if (trims.length < 3) {
            const decoded = await page.evaluate(decodeOgg, fs.readFileSync(ogg).toString('base64'), RATE);
            const got = b64ToFloats(decoded.b64);
            trims.push(onsetSec(got, decoded.rate) - onsetSec(live, RATE));
          }
        } else if (trims.length < 3) {
          const decoded = await page.evaluate(decodeOgg, fs.readFileSync(ogg).toString('base64'), RATE);
          const got = b64ToFloats(decoded.b64);
          trims.push(onsetSec(got, decoded.rate));
        }
        files[key] = rel;
        rendered += 1;
        if (rendered % 25 === 0) console.log('baked ' + rendered);
      }
      const trimSec = trims.length ? Math.max(0, trims.reduce((a, b) => a + b, 0) / trims.length) : 0;
      manifest.voices[timbre] = {
        gateSec: voice.gateSec,
        seconds: voice.seconds,
        trimSec: +trimSec.toFixed(6),
        files
      };
    }
    manifest.trimSec = manifest.voices.fm ? manifest.voices.fm.trimSec : 0;
    if (limit > 0) {
      console.log(JSON.stringify({ limited: true, trimSec: manifest.trimSec, fm: Object.keys(manifest.voices.fm.files).length }));
      return;
    }
    fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log('manifest ' + path.join(OUT, 'manifest.json'));
    console.log(JSON.stringify({ fm: Object.keys(manifest.voices.fm.files).length, orb: Object.keys(manifest.voices['fm-orb'].files).length, trimSec: manifest.trimSec }));
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err && err.stack || err);
  process.exit(1);
});
