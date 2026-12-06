"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { html, main, recordsUi } = require("./source.js");
const fs = require("node:fs");
const path = require("node:path");

test("records and share load only when opened, and never while offline", () => {
  assert.doesNotMatch(html, /src="dojo-records-ui\.js"/);
  assert.match(recordsUi, /function mount\(deps\)/);
  assert.match(recordsUi, /deps\.netEnabled\(\)/);
  assert.match(main, /function ensureDojoRecordsUi\(\)\{\n  if\(typeof netEnabled==='function' && !netEnabled\(\)\) return Promise\.resolve\(null\);/);
  assert.match(main, /AimDojoRecords\.mount\(deps\)/);
  assert.match(main, /loadScriptOnce\('dojo-records-ui\.js'\)/);
  const vercel = fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8");
  assert.match(vercel, /dojo-records-ui/);
  const workflow = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "tests.yml"), "utf8");
  assert.match(workflow, /node --check dojo-records-ui\.js/);
});
