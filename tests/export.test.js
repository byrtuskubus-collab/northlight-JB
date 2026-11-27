'use strict';
// Tests for export.js, config.js and the footer wiring in index.html. Fake data and a fake localStorage only.
// Run: node tests/export.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../export.js');
const config = require('../config.js');

const ROOT = path.join(__dirname, '..');
const NOW = Date.UTC(2026, 10, 27, 12, 0, 0);
const META = { name: 'northlight-studio', version: '1.0.0', buildDate: '2026-11-27', healthSource: 'health.json' };

// Fake localStorage with the same shape as the real one (length, key(i), getItem).
function fakeStorage(entries) {
  const keys = Object.keys(entries);
  return { get length() { return keys.length; }, key: (i) => (i < keys.length ? keys[i] : null), getItem: (k) => (k in entries ? entries[k] : null) };
}

test('every record is exported, sorted by key, with the metadata', () => {
  const s = fakeStorage({
    'northlight-helpdesk-tickets-v1': JSON.stringify([{ id: 1 }]),
    'northlight-crm-v1': JSON.stringify({ leads: [] }),
    'northlight-staff-v1': JSON.stringify({ users: [] })
  });
  const r = E.buildExport(s, META, NOW);
  assert.deepEqual(Object.keys(r.data), ['northlight-crm-v1', 'northlight-helpdesk-tickets-v1', 'northlight-staff-v1']);
  assert.deepEqual(r.export, { app: 'northlight-studio', version: '1.0.0', buildDate: '2026-11-27', healthSource: 'health.json', exportedAt: '2026-11-27T12:00:00.000Z', recordCount: 3 });
  assert.deepEqual(r.data['northlight-helpdesk-tickets-v1'], { type: 'json', value: [{ id: 1 }] });
});

test('values that are not JSON are kept as text, not lost', () => {
  const r = E.buildExport(fakeStorage({ plain: 'hello world', num: '42', str: '"quoted"', bad: '{oops' }), META, NOW);
  assert.deepEqual(r.data.plain, { type: 'text', value: 'hello world' });
  assert.deepEqual(r.data.num, { type: 'json', value: 42 });
  assert.deepEqual(r.data.str, { type: 'json', value: 'quoted' });
  assert.deepEqual(r.data.bad, { type: 'text', value: '{oops' });
  assert.equal(r.export.recordCount, 4);
});

test('keys from other apps are included too: "every localStorage record"', () => {
  const r = E.buildExport(fakeStorage({ 'northlight-crm-v1': '{}', 'something-else': '1' }), META, NOW);
  assert.equal(r.export.recordCount, 2);
  assert.ok('something-else' in r.data);
});

test('an empty storage gives recordCount 0 and no data', () => {
  const r = E.buildExport(fakeStorage({}), META, NOW);
  assert.equal(r.export.recordCount, 0);
  assert.deepEqual(r.data, {});
});

test('the result survives JSON.stringify and parse unchanged', () => {
  const r = E.buildExport(fakeStorage({ a: JSON.stringify({ x: [1, 2, { y: 'z' }], when: 1764244800000 }), b: 'text' }), META, NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(r, null, config.export.indent)), r);
});

test('the file name is safe and stamped in UTC', () => {
  assert.equal(E.fileName('northlight-export', NOW), 'northlight-export-2026-11-27T12-00-00.json');
  assert.match(E.fileName(config.export.filePrefix, Date.now()), /^northlight-export-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/);
});

test('config.js has the settings, is frozen, and holds no secrets', () => {
  assert.equal(config.appId, 'northlight-studio');
  assert.equal(config.healthUrl, 'health.json');
  assert.equal(config.export.filePrefix, 'northlight-export');
  assert.equal(Object.isFrozen(config) && Object.isFrozen(config.export), true);
  const src = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
  assert.equal(/password|secret|token|apikey|api_key/i.test(src), false);
});

test('export.js sends nothing anywhere: no network code or web addresses except reading health.json', () => {
  const js = fs.readFileSync(path.join(ROOT, 'export.js'), 'utf8');
  ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'new Image', 'mailto:'].forEach((w) => assert.equal(js.includes(w), false, w));
  assert.equal(/https?:\/\//.test(js), false);
  const fetches = js.split('\n').filter((l) => /\bfetch\(/.test(l));
  assert.ok(fetches.every((l) => l.includes('config.healthUrl')), fetches.join('\n'));
});

test('index.html has the Export button, the warning, the version line and loads config.js and export.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ['id="export-data"', 'id="export-status"', 'id="app-version"'].forEach((s) => assert.ok(html.includes(s), s));
  assert.match(html, /<button type="button" class="button" id="export-data">Export all data<\/button>/);
  assert.match(html, /Treat it like a password file/);
  const order = ['config.js', 'export.js'].map((f) => html.indexOf('<script src="' + f + '"></script>'));
  assert.ok(order[0] > -1 && order[1] > order[0], JSON.stringify(order));
});

test('every element id used by export.js exists in index.html', () => {
  const js = fs.readFileSync(path.join(ROOT, 'export.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const have = new Set(); html.replace(/\bid="([^"]+)"/g, (_, i) => { have.add(i); return ''; });
  js.replace(/\$\('([^']+)'\)/g, (_, i) => { assert.ok(have.has(i), 'missing id ' + i); return ''; });
});
