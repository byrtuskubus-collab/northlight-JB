'use strict';
// Tests with fake command output. Nothing here touches the real system.
// Run: node tools/test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { assertReadOnly } = require('./lib/run');
const c = require('./lib/checks');

// Fake `run`: answers from a table keyed by a substring of the command line,
// and records every command so the read-only rule can be checked.
function fakeRunner(table) {
  const calls = [];
  async function run(cmd, args) {
    calls.push([cmd].concat(args));
    const line = [cmd].concat(args).join(' ');
    for (const key of Object.keys(table)) {
      if (line.indexOf(key) !== -1) return { ok: table[key] !== null, stdout: table[key] || '', stderr: '' };
    }
    return { ok: false, stdout: '', stderr: 'no fake answer' };
  }
  return { run, calls };
}

const PING_OK_EN = 'Reply from 1.1.1.1: bytes=32 time=11ms TTL=58';
const PING_OK_CZ = 'Odpov\u011b\u010f od 1.1.1.1: bajt\u016f=32 \u010das=11ms TTL=58';
const PING_FAIL_CZ = 'Po\u017eadavek vypr\u0161el.';
const PING_FAIL_EN = 'Request timed out.';

// ---------- parsing ----------

test('parseDisks reads DeviceID|Size|FreeSpace lines and ignores junk', () => {
  const disks = c.parseDisks('C:|500000000000|100000000000\r\nnonsense\r\nD:|1000000000000|900000000000\r\n');
  assert.equal(disks.length, 2);
  assert.equal(disks[0].id, 'C:');
  assert.equal(Math.round(disks[0].freePct), 20);
});

test('parseFirewall understands True/False and 1/0', () => {
  const p = c.parseFirewall('Domain|True\nPrivate|1\nPublic|False\n');
  assert.deepEqual(p.map((x) => x.enabled), [true, true, false]);
});

test('parseHotfix reads id and date, returns null for bad input', () => {
  const h = c.parseHotfix('KB5031234|2026-10-14');
  assert.equal(h.id, 'KB5031234');
  assert.equal(h.date.toISOString().slice(0, 10), '2026-10-14');
  assert.equal(c.parseHotfix('garbage'), null);
  assert.equal(c.parseHotfix(''), null);
});

test('parseGateway finds the router address and ignores 0.0.0.0', () => {
  assert.equal(c.parseGateway('192.168.1.1\r\n'), '192.168.1.1');
  assert.equal(c.parseGateway('default via 10.0.0.1 dev eth0 proto dhcp'), '10.0.0.1');
  assert.equal(c.parseGateway('0.0.0.0\n'), null);
  assert.equal(c.parseGateway(''), null);
});

test('pingOk works for English and Czech output', () => {
  assert.equal(c.pingOk(PING_OK_EN), true);
  assert.equal(c.pingOk(PING_OK_CZ), true);
  assert.equal(c.pingOk(PING_FAIL_EN), false);
  assert.equal(c.pingOk(PING_FAIL_CZ), false);
});

// ---------- PC health judging ----------

test('disk: PASS with enough free space, FAIL when under 10%', () => {
  assert.equal(c.checkDisks(c.parseDisks('C:|500000000000|100000000000')).status, 'PASS');
  const low = c.checkDisks(c.parseDisks('C:|500000000000|20000000000'));
  assert.equal(low.status, 'FAIL');
  assert.match(low.detail, /C:/);
});

test('firewall: FAIL if any profile is off', () => {
  assert.equal(c.checkFirewall(c.parseFirewall('Domain|True\nPrivate|True\nPublic|True')).status, 'PASS');
  assert.equal(c.checkFirewall(c.parseFirewall('Domain|True\nPrivate|True\nPublic|False')).status, 'FAIL');
});

test('updates: PASS when recent, FAIL when old, SKIP when unknown', () => {
  const now = new Date(Date.UTC(2026, 10, 27));
  assert.equal(c.checkUpdates(c.parseHotfix('KB1|2026-11-01'), now).status, 'PASS');
  assert.equal(c.checkUpdates(c.parseHotfix('KB1|2026-03-01'), now).status, 'FAIL');
  assert.equal(c.checkUpdates(null, now).status, 'SKIP');
});

test('healthReport on Windows uses the fake output', async () => {
  const fake = fakeRunner({
    Win32_LogicalDisk: 'C:|500000000000|100000000000',
    'Get-NetFirewallProfile': 'Domain|True\nPrivate|True\nPublic|False',
    'Get-HotFix': 'KB5031234|2026-11-10'
  });
  const res = await c.healthReport({
    run: fake.run, platform: 'win32', osInfo: 'Windows_NT 10.0 (fake)', now: new Date(Date.UTC(2026, 10, 27))
  });
  const by = Object.fromEntries(res.map((r) => [r.name, r.status]));
  assert.equal(by['Operating system'], 'PASS');
  assert.equal(by['Free disk space'], 'PASS');
  assert.equal(by['Firewall'], 'FAIL');
  assert.equal(by['Windows updates'], 'PASS');
  fake.calls.forEach((call) => assert.doesNotThrow(() => assertReadOnly(call[0], call.slice(1))));
});

test('healthReport SKIPs a check when the command fails', async () => {
  const fake = fakeRunner({ 'Get-HotFix': null, Win32_LogicalDisk: 'C:|100|50', 'Get-NetFirewallProfile': 'Public|True' });
  const res = await c.healthReport({ run: fake.run, platform: 'win32', osInfo: 'x', now: new Date() });
  assert.equal(res.find((r) => r.name === 'Windows updates').status, 'SKIP');
});

// ---------- network doctor ----------

function doctor(table, resolveImpl, platform) {
  const fake = fakeRunner(table);
  return c.diagnose({
    run: fake.run,
    resolve: resolveImpl,
    platform: platform || 'win32',
    site: 'example.com'
  }).then((out) => ({ out, fake }));
}

const okResolve = async () => '93.184.216.34';
const badResolve = async () => { throw new Error('ENOTFOUND'); };

test('doctor: everything fine -> no failing step', async () => {
  const { out } = await doctor({ 'Get-NetRoute': '192.168.1.1', '192.168.1.1': PING_OK_CZ, '1.1.1.1': PING_OK_CZ }, okResolve);
  assert.equal(out.firstFail, null);
  assert.deepEqual(out.steps.map((s) => s.status), ['PASS', 'PASS', 'PASS', 'PASS']);
});

test('doctor: no router found -> first failing step is "Find router"', async () => {
  const { out } = await doctor({ 'Get-NetRoute': '', '1.1.1.1': PING_FAIL_CZ }, badResolve);
  assert.match(out.firstFail.name, /Find router/);
});

test('doctor: router does not answer -> first failing step is "Ping router"', async () => {
  const { out } = await doctor({ 'Get-NetRoute': '192.168.1.1', '192.168.1.1': PING_FAIL_EN, '1.1.1.1': PING_FAIL_EN }, badResolve);
  assert.match(out.firstFail.name, /Ping router 192\.168\.1\.1/);
});

test('doctor: router ignores ping but internet works -> not a failure', async () => {
  const { out } = await doctor({ 'Get-NetRoute': '192.168.1.254', '192.168.1.254': PING_FAIL_CZ, '1.1.1.1': PING_OK_CZ }, okResolve);
  assert.equal(out.firstFail, null);
  assert.equal(out.steps[1].status, 'PASS');
  assert.match(out.steps[1].detail, /blocks ping/);
});

test('doctor: router ok, internet down -> first failing step is 1.1.1.1', async () => {
  const { out } = await doctor({ 'Get-NetRoute': '192.168.1.1', '192.168.1.1': PING_OK_EN, '1.1.1.1': PING_FAIL_EN }, badResolve);
  assert.match(out.firstFail.name, /1\.1\.1\.1/);
  assert.equal(out.steps[1].status, 'PASS');
});

test('doctor: only DNS broken -> first failing step is the website name', async () => {
  const { out } = await doctor({ 'Get-NetRoute': '192.168.1.1', '192.168.1.1': PING_OK_EN, '1.1.1.1': PING_OK_EN }, badResolve);
  assert.match(out.firstFail.name, /Resolve example\.com/);
  assert.match(out.firstFail.hint, /DNS/);
});

test('doctor on Linux uses ip route and ping -c', async () => {
  const { out, fake } = await doctor({ 'ip route': 'default via 10.0.0.1 dev eth0', '10.0.0.1': PING_OK_EN, '1.1.1.1': PING_OK_EN }, okResolve, 'linux');
  assert.equal(out.firstFail, null);
  assert.ok(fake.calls.some((cl) => cl[0] === 'ping' && cl.includes('-c')));
});

test('doctor only issues read-only commands', async () => {
  const { fake } = await doctor({ 'Get-NetRoute': '192.168.1.1', '192.168.1.1': PING_OK_EN, '1.1.1.1': PING_OK_EN }, okResolve);
  assert.ok(fake.calls.length >= 3);
  fake.calls.forEach((call) => assert.doesNotThrow(() => assertReadOnly(call[0], call.slice(1))));
});

// ---------- read-only guard ----------

test('guard refuses commands that change settings', () => {
  const bad = [
    ['powershell.exe', ['-Command', 'Set-NetFirewallProfile -Enabled False']],
    ['powershell.exe', ['-Command', 'Restart-Service Dnscache']],
    ['powershell.exe', ['-Command', 'Remove-Item C:\\x']],
    ['powershell.exe', ['-Command', 'Disable-NetAdapter -Name Wi-Fi']],
    ['powershell.exe', ['-Command', 'netsh interface ip set dns']],
    ['powershell.exe', ['-Command', 'ipconfig /release']],
    ['ipconfig', ['/flushdns']],
    ['cmd.exe', ['/c', 'echo hi']]
  ];
  bad.forEach(([cmd, args]) => assert.throws(() => assertReadOnly(cmd, args), cmd + ' ' + args.join(' ')));
});

test('guard allows the read-only commands the tools use', () => {
  assert.doesNotThrow(() => assertReadOnly('ping', ['-n', '1', '1.1.1.1']));
  assert.doesNotThrow(() => assertReadOnly('ip', ['route', 'show', 'default']));
  assert.doesNotThrow(() => assertReadOnly('powershell.exe', ['-NoProfile', '-Command', "Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 1 | ForEach-Object { 'x' }"]));
});
