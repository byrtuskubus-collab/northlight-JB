#!/usr/bin/env node
'use strict';
// Checks northlight.cloud.json: every resource needs a good name and the tags owner, env and cost-center.
// Read-only. Exit code 0 = fine, 1 = a problem was found (or the file cannot be read).
// Usage: node tools/check-cloud.js [path/to/northlight.cloud.json]

const fs = require('node:fs');
const path = require('node:path');
const { checkCloud } = require('./lib/cloud-check');

const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'northlight.cloud.json'));
const shown = path.basename(file);
const inActions = process.env.GITHUB_ACTIONS === 'true';

function fail(messages) {
  messages.forEach((m) => {
    console.log('  - ' + m);
    // Shows up as a red annotation on the GitHub Actions run.
    if (inActions) console.log('::error file=' + shown + '::' + m.replace(/[\r\n]+/g, ' '));
  });
  process.exit(1);
}

console.log('Cloud description check (read-only): ' + shown + '\n');

let doc;
try {
  // Windows editors sometimes save a byte-order mark at the start; JSON.parse would reject it.
  doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
} catch (e) {
  console.log('[FAIL] Cannot read ' + shown);
  fail([e.code === 'ENOENT' ? 'File not found: ' + file : 'Not valid JSON: ' + e.message]);
}

const problems = checkCloud(doc);
const resources = Array.isArray(doc.resources) ? doc.resources : [];

resources.forEach((r, i) => {
  const mine = problems.filter((p) => p.index === i);
  const label = (r && r.type ? r.type : 'resource') + ' ' + (r && r.name ? r.name : '(no name)');
  console.log('[' + (mine.length ? 'FAIL' : 'PASS') + '] ' + label);
});
const general = problems.filter((p) => p.index === -1);
if (general.length) console.log('[FAIL] file as a whole');

if (!problems.length) {
  console.log('\nAll ' + resources.length + ' resources have good names and the tags owner, env and cost-center.');
  process.exit(0);
}

console.log('\n' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + ' found:');
fail(problems.map((p) => p.message));
