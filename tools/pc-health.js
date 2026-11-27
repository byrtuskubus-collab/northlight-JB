#!/usr/bin/env node
'use strict';
// PC health report. Read-only: it only reads system information and changes nothing.
// Usage: node tools/pc-health.js

const os = require('node:os');
const fs = require('node:fs');
const { run } = require('./lib/run');
const { healthReport } = require('./lib/checks');

function statfsDisks() {
  const s = fs.statfsSync('/');
  return [{ id: '/', size: s.blocks * s.bsize, free: s.bavail * s.bsize, freePct: (s.bavail / s.blocks) * 100 }];
}

async function main() {
  const results = await healthReport({
    run: run,
    platform: process.platform,
    osInfo: os.type() + ' ' + os.release() + ' (' + os.version() + '), host ' + os.hostname(),
    now: new Date(),
    statfsDisks: statfsDisks
  });

  console.log('PC health report (read-only)\n');
  results.forEach(function (r) {
    console.log('[' + r.status + '] ' + r.name + ' - ' + r.detail);
  });

  const fails = results.filter(function (r) { return r.status === 'FAIL'; }).length;
  const skips = results.filter(function (r) { return r.status === 'SKIP'; }).length;
  console.log('\n' + (fails ? fails + ' check(s) FAILED.' : 'No failed checks.') + (skips ? ' ' + skips + ' skipped (could not be read).' : ''));
  process.exitCode = fails ? 1 : 0;
}

main();
