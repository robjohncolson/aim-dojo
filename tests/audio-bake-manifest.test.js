"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { main, ROOT } = require("./source.js");

test("dry bake manifest covers every piano pitch and leaves the live full-tier graph in place", async () => {
  const lib = await import("../tools/audio-bake-lib.mjs");
  const manifestPath = path.join(ROOT, "assets", "audio", "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.velocityMode, "linear-gain");
  assert.equal(manifest.sampleRate, 48000);
  const themes = lib.loadThemes(path.join(ROOT, "aim-dojo-main.js"));
  const expected = { fm: lib.collectFmPitches(themes), "fm-orb": lib.collectOrbPitches(themes) };
  for (const timbre of Object.keys(expected)) {
    const voice = manifest.voices[timbre];
    assert.ok(voice, timbre);
    assert.equal(typeof voice.gateSec, "number");
    assert.ok(voice.trimSec >= 0 && voice.trimSec < 0.02, timbre + " trim stays inside a 20 ms encoder pad");
    for (const key of expected[timbre]) {
      const rel = voice.files[key];
      assert.equal(typeof rel, "string", timbre + " " + key);
      const file = path.join(ROOT, "assets", "audio", rel);
      assert.ok(fs.existsSync(file) && fs.statSync(file).size > 400, file);
    }
  }
  assert.match(main, /function n64ArmBakedVoices\(\)/);
  assert.match(main, /if\(typeof N64_TIER!=='undefined' && N64_TIER\) n64ArmBakedVoices\(\)/);
  assert.match(main, /panner\.panningModel=PIANO_PANNING/);
  assert.match(main, /chorusVoice\.maxPolyphony=chorusCap\(\)/);
  assert.equal((main.match(/bass\.triggerAttackRelease\(/g) || []).length, 6);
});
