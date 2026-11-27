#!/usr/bin/env node
'use strict';
// Sets buildDate in health.json to today (UTC). The deploy workflow runs this on the runner's copy,
// so the published site shows the real build date. Nothing is committed.
// Usage: node tools/stamp-health.js [path/to/health.json]      (BUILD_DATE=YYYY-MM-DD overrides "today")

const fs = require('node:fs');
const path = require('node:path');
const { validateHealth, stamp } = require('./lib/health');

const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'health.json'));

let health;
try {
  health = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
} catch (e) {
  console.error('Cannot read ' + file + ': ' + e.message);
  process.exit(1);
}

const problems = validateHealth(health);
if (problems.length) {
  problems.forEach((p) => { console.error('health.json: ' + p); if (process.env.GITHUB_ACTIONS === 'true') console.log('::error file=health.json::' + p); });
  process.exit(1);
}

const date = process.env.BUILD_DATE || new Date().toISOString().slice(0, 10);
try {
  fs.writeFileSync(file, JSON.stringify(stamp(health, date), null, 2) + '\n');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
console.log('health.json: buildDate set to ' + date + ' (version ' + health.version + ')');
