// Shared pitch census for the dry piano bake. No browser, no Tone.
// Pitches are the ones the piano path actually requests: theme scales and
// their kill/sparkle octaves, chord stacks, bass transposition, arp octaves,
// the metronome and the three piano sound effects. Orb pitches follow
// humFieldPitch at the authored hum octave.

import fs from 'node:fs';

export const FM_PATCH = {
  harmonicity: 3,
  modulationIndex: 2.2,
  oscillator: { type: 'sine' },
  envelope: { attack: 0.002, decay: 1.1, sustain: 0.04, release: 0.55 },
  modulation: { type: 'sine' },
  modulationEnvelope: { attack: 0.001, decay: 0.28, sustain: 0, release: 0.18 }
};

export const VOICES = {
  fm: { patch: FM_PATCH, gateSec: 1.45, seconds: 2.2 },
  'fm-orb': {
    patch: {
      ...FM_PATCH,
      envelope: { ...FM_PATCH.envelope, decay: 2, sustain: 0.08, release: 1.2 }
    },
    gateSec: 1.2,
    seconds: 2.6
  }
};

// Authored trigger velocities. Arrival tightness and the tide lift are continuous,
// so playback applies them as a gain on the unity bake. Tone 14.8.49 scales this
// FM patch linearly (measured rms ratio 0.500 at velocity 0.5).
export const DISCRETE_VELOCITIES = [0.14, 0.28, 0.3, 0.35, 0.42, 0.45, 0.5, 0.55, 0.62, 0.65, 0.7, 0.72, 0.75, 0.78, 0.85, 0.88, 0.9, 0.95];

export function pitchKey(freq) {
  const f = +freq;
  if (!(f > 0)) return '';
  return (Math.round(f * 100) / 100).toFixed(2);
}

export function loadThemes(mainPath) {
  const src = fs.readFileSync(mainPath, 'utf8');
  const a = src.indexOf('const THEMES=[');
  const b = src.indexOf('\n];', a);
  if (a < 0 || b < 0) throw new Error('THEMES array not found in ' + mainPath);
  return Function('return ' + src.slice(a + 'const THEMES='.length, b + 2))();
}

export function collectFmPitches(themes) {
  const set = new Set();
  const add = (f) => {
    if (Number.isFinite(f) && f > 8 && f < 8000) set.add(pitchKey(f));
  };
  for (const t of themes) {
    for (const n of t.scale) {
      for (const m of [0.5, 1, 1.5, 2, 3, 4, 6, 8]) add(n * m);
    }
    for (const n of t.root) {
      add(n);
      add(n * 1.5);
      add(n * 2);
      add(n * 3);
    }
    for (const tri of t.triad) {
      for (const n of tri) {
        add(n);
        add(n * 2);
        add(n * 0.5);
      }
    }
    let lifted = t.root[0];
    const lo = t.scale[0];
    for (let g = 0; g < 8 && lifted < lo * 0.99; g++) lifted *= 2;
    add(lifted);
  }
  for (const n of [2093, 1568, 1760, 1480, 110, 165, 220]) add(n);
  return [...set].sort((a, b) => Number(a) - Number(b));
}

export function collectOrbPitches(themes) {
  const set = new Set();
  for (const t of themes) {
    for (const tri of t.triad) {
      for (const n of tri) {
        for (const rung of [0, 1, 2, 3, 4]) set.add(pitchKey(n * 2 ** (Math.floor(rung / 3) + 1)));
      }
    }
  }
  return [...set].sort((a, b) => Number(a) - Number(b));
}

export function onsetSec(samples, rate) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  const thr = Math.max(0.001, peak * 0.05);
  for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]) > thr) return i / rate;
  return 0;
}

export function level(samples) {
  let energy = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
    energy += samples[i] * samples[i];
  }
  return { rms: Math.sqrt(energy / Math.max(1, samples.length)), peak };
}

export function spectrum(samples, rate, start) {
  const n = 4096;
  const from = Math.max(0, start | 0);
  if (from + 256 > samples.length) return { centroid: 0, peakHz: 0 };
  const len = Math.min(n, samples.length - from);
  const kMax = Math.min(len / 2, Math.ceil((8000 * len) / rate));
  let num = 0;
  let den = 0;
  let peak = 0;
  let peakHz = 0;
  for (let k = 1; k < kMax; k++) {
    let re = 0;
    let im = 0;
    const w = (2 * Math.PI * k) / len;
    for (let i = 0; i < len; i++) {
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
      const x = samples[from + i] * hann;
      re += x * Math.cos(w * i);
      im -= x * Math.sin(w * i);
    }
    const mag = Math.hypot(re, im);
    const f = (k * rate) / len;
    num += f * mag;
    den += mag;
    if (mag > peak) {
      peak = mag;
      peakHz = f;
    }
  }
  return { centroid: den ? num / den : 0, peakHz };
}

export function writeWav(file, samples, rate) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE((s < 0 ? s * 32768 : s * 32767) | 0, 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

export function floatsToB64(samples) {
  return Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).toString('base64');
}

export function b64ToFloats(b64) {
  const buf = Buffer.from(b64, 'base64');
  const copy = new ArrayBuffer(buf.byteLength);
  new Uint8Array(copy).set(buf);
  return new Float32Array(copy);
}
