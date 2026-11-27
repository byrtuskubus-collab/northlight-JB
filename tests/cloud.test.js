'use strict';
// Tests for the cloud description checker, the health.json stamp and the deploy workflow.
// Run: node tests/cloud.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { checkCloud, envInName } = require('../tools/lib/cloud-check');
const { validateHealth, stamp } = require('../tools/lib/health');

const ROOT = path.join(__dirname, '..');
const CLOUD_FILE = path.join(ROOT, 'northlight.cloud.json');
const good = () => JSON.parse(fs.readFileSync(CLOUD_FILE, 'utf8'));
const messages = (doc) => checkCloud(doc).map((p) => p.message);
const mutated = (fn) => { const d = good(); fn(d); return d; };

// ---------------------------------------------------------------- the real file

test('northlight.cloud.json passes the check', () => {
  assert.deepEqual(checkCloud(good()), []);
});

test('the file describes a resource group, a web app and a storage account with all three tags', () => {
  const d = good();
  assert.deepEqual(d.resources.map((r) => r.type), ['resourceGroup', 'webApp', 'storageAccount']);
  d.resources.forEach((r) => assert.deepEqual(Object.keys(r.tags).sort(), ['cost-center', 'env', 'owner']));
});

// ---------------------------------------------------------------- tags

test('a missing tag is an error that names the resource and the tag', () => {
  ['owner', 'env', 'cost-center'].forEach((tag) => {
    const m = messages(mutated((d) => { delete d.resources[1].tags[tag]; }));
    assert.ok(m.some((x) => x.includes('app-northlight-prod-weu') && x.includes('missing the tag "' + tag + '"')), tag + ': ' + m.join(' | '));
  });
});

test('a resource with no tags at all is an error', () => {
  assert.ok(messages(mutated((d) => { delete d.resources[2].tags; })).some((x) => /has no tags/.test(x)));
});

test('a tag written with the wrong case is reported with the right spelling', () => {
  const m = messages(mutated((d) => { d.resources[0].tags.Owner = d.resources[0].tags.owner; delete d.resources[0].tags.owner; }));
  assert.ok(m.some((x) => /tag "Owner" must be written "owner"/.test(x)), m.join(' | '));
});

test('empty or wrong tag values are errors', () => {
  assert.ok(messages(mutated((d) => { d.resources[0].tags.owner = '  '; })).some((x) => /tag "owner" is empty/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources[0].tags.owner = 'the IT team'; })).some((x) => /must be an email address/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources[0].tags['cost-center'] = '1001'; })).some((x) => /must look like CC-1234/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources[0].tags.env = 'staging'; })).some((x) => /must be one of dev, test, prod/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources[0].tags.env = 42; })).some((x) => /tag "env" is empty/.test(x)));
});

test('the env tag must agree with the env in the name', () => {
  const m = messages(mutated((d) => { d.resources[1].tags.env = 'dev'; }));
  assert.ok(m.some((x) => /name says env "prod" but the tag env is "dev"/.test(x)), m.join(' | '));
});

test('extra tags are allowed', () => {
  assert.deepEqual(checkCloud(mutated((d) => { d.resources[0].tags.project = 'website'; })), []);
});

// ---------------------------------------------------------------- names

test('bad resource group names are errors', () => {
  ['northlight', 'rg-northlight-prod', 'RG-northlight-prod-weu', 'rg-northlight-production-weu', 'rg_northlight_prod_weu', 'rg-north light-prod-weu', 'rg--prod-weu'].forEach((name) => {
    const m = messages(mutated((d) => { d.resources[0].name = name; d.resources[1].resourceGroup = name; d.resources[2].resourceGroup = name; }));
    assert.ok(m.some((x) => x.includes('Resource group name "' + name + '"')), name + ' -> ' + m.join(' | '));
  });
});

test('bad web app names are errors', () => {
  ['northlight-web', 'app-northlight-prod', 'App-northlight-prod-weu', 'app-northlight-qa-weu', 'app-northlight-prod-weu-1'].forEach((name) => {
    const m = messages(mutated((d) => { d.resources[1].name = name; }));
    assert.ok(m.some((x) => x.includes('Web app name "' + name + '"')), name + ' -> ' + m.join(' | '));
  });
});

test('storage account names: lowercase letters and digits only, 3 to 24 long, convention st<workload><env><region>', () => {
  const bad = {
    'st-northlight-prod-weu': /only lowercase letters and digits/,
    'StNorthlightProdWeu': /only lowercase letters and digits/,
    'st_northlight': /only lowercase letters and digits/,
    'stnorthlightproductionweu': /3 to 24 characters/,
    'st': /3 to 24 characters/,
    'northlightprodweu': /must look like st<workload>/,
    'stnorthlightqaweu': /must look like st<workload>/
  };
  Object.keys(bad).forEach((name) => {
    const m = messages(mutated((d) => { d.resources[2].name = name; }));
    assert.ok(m.some((x) => bad[name].test(x)), name + ' -> ' + m.join(' | '));
  });
  assert.deepEqual(checkCloud(mutated((d) => { d.resources[2].name = 'stnorthlightprodweu'; })), []);
});

test('a missing name is an error', () => {
  assert.ok(messages(mutated((d) => { delete d.resources[1].name; })).some((x) => /needs a name/.test(x)));
});

test('names must be unique', () => {
  const m = messages(mutated((d) => { d.resources.push(JSON.parse(JSON.stringify(d.resources[1]))); }));
  assert.ok(m.some((x) => /used more than once/.test(x)), m.join(' | '));
});

test('envInName reads the environment out of a valid name', () => {
  assert.equal(envInName('resourceGroup', 'rg-northlight-prod-weu'), 'prod');
  assert.equal(envInName('webApp', 'app-northlight-dev-weu'), 'dev');
  assert.equal(envInName('storageAccount', 'stnorthlighttestweu'), 'test');
  assert.equal(envInName('storageAccount', 'stcontestprodweu'), 'prod');
  assert.equal(envInName('resourceGroup', 'nope'), null);
});

// ---------------------------------------------------------------- structure and placement

test('a resource group that does not exist, or a different environment, is an error', () => {
  assert.ok(messages(mutated((d) => { d.resources[1].resourceGroup = 'rg-other-prod-weu'; })).some((x) => /not in this file/.test(x)));
  assert.ok(messages(mutated((d) => { delete d.resources[2].resourceGroup; })).some((x) => /needs a resourceGroup/.test(x)));
  const m = messages(mutated((d) => { d.resources[1].name = 'app-northlight-dev-weu'; d.resources[1].tags.env = 'dev'; }));
  assert.ok(m.some((x) => /says env "dev" but its resource group/.test(x)), m.join(' | '));
});

test('the file must describe all three kinds of resource', () => {
  assert.ok(messages(mutated((d) => { d.resources.splice(0, 1); })).some((x) => /must describe a resource group/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources.splice(1, 1); })).some((x) => /must describe a web app/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources.splice(2, 1); })).some((x) => /must describe a storage account/.test(x)));
});

test('a resource group needs a location; unknown types and bad documents are errors', () => {
  assert.ok(messages(mutated((d) => { delete d.resources[0].location; })).some((x) => /needs a location/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources[1].type = 'vm'; })).some((x) => /Unknown type "vm"/.test(x)));
  assert.ok(messages(mutated((d) => { d.schemaVersion = 2; })).some((x) => /schemaVersion/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources = []; })).some((x) => /non-empty list/.test(x)));
  assert.ok(messages(null).some((x) => /JSON object/.test(x)));
  assert.ok(messages(mutated((d) => { d.resources.push('oops'); })).some((x) => /must be an object/.test(x)));
});

test('problems point at the resource they belong to', () => {
  const p = checkCloud(mutated((d) => { delete d.resources[2].tags.owner; }));
  assert.equal(p.length, 1);
  assert.equal(p[0].index, 2);
});

// ---------------------------------------------------------------- the command-line tool

function runCheck(contents, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloudcheck-'));
  try {
    const file = path.join(dir, 'x.cloud.json');
    if (contents !== null) fs.writeFileSync(file, typeof contents === 'string' ? contents : JSON.stringify(contents));
    return spawnSync(process.execPath, [path.join(ROOT, 'tools', 'check-cloud.js'), file], { encoding: 'utf8', env: Object.assign({}, process.env, { GITHUB_ACTIONS: '' }, env || {}) });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('check-cloud exits 0 for the real file and prints PASS for each resource', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'check-cloud.js')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal((r.stdout.match(/\[PASS\]/g) || []).length, 3);
  assert.equal(/\[FAIL\]/.test(r.stdout), false);
});

test('check-cloud exits 1 on a missing tag and says which', () => {
  const r = runCheck(mutated((d) => { delete d.resources[1].tags['cost-center']; }));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\[FAIL\] webApp app-northlight-prod-weu/);
  assert.match(r.stdout, /\[PASS\] resourceGroup/);
  assert.match(r.stdout, /missing the tag "cost-center"/);
});

test('check-cloud exits 1 on a bad name', () => {
  const r = runCheck(mutated((d) => { d.resources[2].name = 'st-northlight'; }));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Storage account name "st-northlight"/);
});

test('check-cloud exits 1 for broken JSON and for a missing file', () => {
  const a = runCheck('{ not json');
  assert.equal(a.status, 1);
  assert.match(a.stdout, /Not valid JSON/);
  const b = runCheck(null);
  assert.equal(b.status, 1);
  assert.match(b.stdout, /File not found/);
});

test('a file saved with a byte-order mark (common on Windows) is still read', () => {
  assert.equal(runCheck('﻿' + JSON.stringify(good())).status, 0);
  const bad = runCheck('﻿' + JSON.stringify(mutated((d) => { delete d.resources[0].tags.env; })));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /missing the tag "env"/);
});

test('inside GitHub Actions each problem also becomes an error annotation', () => {
  const r = runCheck(mutated((d) => { delete d.resources[0].tags.owner; }), { GITHUB_ACTIONS: 'true' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^::error file=x\.cloud\.json::.*missing the tag "owner"/m);
});

test('the checker only reads: it never writes to the file it checks', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'check-cloud.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'tools', 'lib', 'cloud-check.js'), 'utf8');
  assert.equal(/writeFile|appendFile|unlink|rmSync|child_process|\bfetch\(|https?:\/\//.test(src), false);
});

// ---------------------------------------------------------------- health.json and stamp

test('health.json has a name, a version and a build date in the right format', () => {
  const h = JSON.parse(fs.readFileSync(path.join(ROOT, 'health.json'), 'utf8'));
  assert.deepEqual(validateHealth(h), []);
  assert.deepEqual(Object.keys(h).sort(), ['buildDate', 'name', 'version']);
  assert.equal(h.name, require('../config.js').appId);
});

test('validateHealth rejects bad values', () => {
  const base = { name: 'northlight-studio', version: '1.0.0', buildDate: '2026-11-27' };
  assert.deepEqual(validateHealth(base), []);
  assert.equal(validateHealth(Object.assign({}, base, { name: 'Northlight Studio' })).length, 1);
  assert.equal(validateHealth(Object.assign({}, base, { version: '1.0' })).length, 1);
  assert.equal(validateHealth(Object.assign({}, base, { buildDate: '2026-02-31' })).length, 1);
  assert.equal(validateHealth(Object.assign({}, base, { buildDate: 'yesterday' })).length, 1);
  assert.equal(validateHealth(null).length, 1);
  assert.equal(validateHealth({}).length, 3);
});

test('stamp sets only the build date', () => {
  const base = { name: 'northlight-studio', version: '1.2.3', buildDate: '2026-01-01' };
  assert.deepEqual(stamp(base, '2026-11-27'), { name: 'northlight-studio', version: '1.2.3', buildDate: '2026-11-27' });
  assert.equal(base.buildDate, '2026-01-01', 'the original is not changed');
  assert.throws(() => stamp(base, '2026-13-01'), /not a real date/);
});

test('stamp-health rewrites buildDate in a file and refuses an invalid health.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-'));
  try {
    const file = path.join(dir, 'health.json');
    fs.writeFileSync(file, JSON.stringify({ name: 'northlight-studio', version: '2.0.0', buildDate: '2026-01-01' }));
    const run = () => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'stamp-health.js'), file], { encoding: 'utf8', env: Object.assign({}, process.env, { BUILD_DATE: '2027-03-04', GITHUB_ACTIONS: '' }) });
    const r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { name: 'northlight-studio', version: '2.0.0', buildDate: '2027-03-04' });
    fs.writeFileSync(file, JSON.stringify({ name: 'x y', version: 'one', buildDate: 'no' }));
    const bad = run();
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /version must look like/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- the workflow

const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'deploy.yml'), 'utf8');

test('workflow: the cloud check runs in its own job before the deploy job', () => {
  const check = workflow.indexOf('\n  check:');
  const deploy = workflow.indexOf('\n  deploy:');
  assert.ok(check > -1 && deploy > check, 'check job comes first');
  const checkJob = workflow.slice(check, deploy);
  const deployJob = workflow.slice(deploy);
  assert.match(checkJob, /run: node tools\/check-cloud\.js/);
  assert.match(deployJob, /\n    needs: \[check, e2e\]\n/);
  assert.equal(/continue-on-error/.test(workflow), false, 'a failing check must stop the deploy');
  assert.equal(/check-cloud/.test(deployJob), false, 'the check is not repeated in the deploy job');
});

test('workflow: the Playwright tests run in their own job, and the deploy waits for them', () => {
  const e2eAt = workflow.indexOf('\n  e2e:');
  const deployAt = workflow.indexOf('\n  deploy:');
  assert.ok(e2eAt > workflow.indexOf('\n  check:') && deployAt > e2eAt, 'job order: check, e2e, deploy');
  const e2e = workflow.slice(e2eAt, deployAt);
  assert.match(e2e, /run: npm ci/);
  assert.match(e2e, /run: npx playwright install --with-deps chromium/);
  assert.match(e2e, /run: npx playwright test/);
  assert.ok(e2e.indexOf('npm ci') < e2e.indexOf('playwright install') && e2e.indexOf('playwright install') < e2e.indexOf('playwright test'), 'install before test');
  assert.match(e2e, /fetch-depth: 0/, 'full history for the secret scan');
  assert.equal(/SITE_URL/.test(e2e.replace(/#.*$/gm, '')), false, 'no SITE_URL set, so the local server is used');
  assert.equal(/pages: write|id-token: write/.test(e2e), false, 'the test job has no deploy permissions');
  assert.equal(/continue-on-error/.test(workflow), false);
  assert.match(workflow.slice(deployAt), /needs: \[check, e2e\]/);
});

test('workflow: the deploy job stamps the build date before it uploads the site', () => {
  const deployJob = workflow.slice(workflow.indexOf('\n  deploy:'));
  const stampAt = deployJob.indexOf('node tools/stamp-health.js');
  const uploadAt = deployJob.indexOf('actions/upload-pages-artifact');
  assert.ok(stampAt > -1 && uploadAt > stampAt);
});

test('workflow: still deploys on push to main with Pages permissions only on the deploy job', () => {
  assert.match(workflow, /on:\n  push:\n    branches: \[main\]/);
  assert.match(workflow, /actions\/deploy-pages@v4/);
  const check = workflow.slice(workflow.indexOf('\n  check:'), workflow.indexOf('\n  deploy:'));
  assert.equal(/pages: write|id-token: write/.test(check), false, 'the check job has no deploy permissions');
  assert.match(workflow.slice(workflow.indexOf('\n  deploy:')), /pages: write\n      id-token: write/);
});
