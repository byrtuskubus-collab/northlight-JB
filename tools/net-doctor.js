#!/usr/bin/env node
'use strict';
// Network doctor. Read-only: it only pings and looks up names, and changes nothing.
// Checks in order: router, 1.1.1.1, a website name. Names the first failing step.
// Usage: node tools/net-doctor.js [website]     (default website: example.com)

const dns = require('node:dns').promises;
const { run } = require('./lib/run');
const { diagnose, DEFAULT_SITE } = require('./lib/checks');

async function resolve(name) {
  const r = await dns.lookup(name);
  return r.address;
}

async function main() {
  const site = process.argv[2] || DEFAULT_SITE;
  const out = await diagnose({ run: run, resolve: resolve, platform: process.platform, site: site });

  console.log('Network doctor (read-only)\n');
  out.steps.forEach(function (s, i) {
    console.log('[' + s.status + '] ' + (i + 1) + '. ' + s.name + ' - ' + s.detail);
  });

  console.log('');
  if (out.firstFail) {
    console.log('First failing step: ' + out.firstFail.name);
    console.log('Likely cause: ' + out.firstFail.hint);
    process.exitCode = 1;
  } else {
    console.log('All checks passed. The connection looks fine from this computer.');
  }
}

main();
