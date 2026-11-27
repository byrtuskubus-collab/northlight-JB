'use strict';
// Pure logic for the tools: parsing command output and judging it.
// Nothing here runs commands itself; callers inject `run` so tests can use fake output.

const { powershell } = require('./run');

const GB = 1024 * 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;

function lines(text) {
  return String(text || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
}

function result(name, status, detail) {
  return { name: name, status: status, detail: detail };
}

// ---------- PC health: parsing ----------

// Lines like "C:|511000000000|120000000000" (DeviceID|Size|FreeSpace)
function parseDisks(text) {
  return lines(text).map(function (l) {
    var p = l.split('|');
    var size = Number(p[1]);
    var free = Number(p[2]);
    return { id: p[0], size: size, free: free, freePct: size > 0 ? (free / size) * 100 : NaN };
  }).filter(function (d) { return d.id && Number.isFinite(d.size) && d.size > 0 && Number.isFinite(d.free); });
}

// Lines like "Domain|True"
function parseFirewall(text) {
  return lines(text).map(function (l) {
    var p = l.split('|');
    return { name: p[0], enabled: /^(true|1)$/i.test((p[1] || '').trim()) };
  }).filter(function (p) { return p.name && p.name.indexOf('|') === -1; });
}

// One line like "KB5031234|2026-10-14"
function parseHotfix(text) {
  var l = lines(text)[0];
  if (!l) return null;
  var p = l.split('|');
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((p[1] || '').trim());
  if (!m) return null;
  return { id: p[0], date: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) };
}

// ---------- PC health: judging ----------

function checkDisks(disks, minFreePct) {
  var limit = minFreePct || 10;
  if (!disks.length) return result('Free disk space', 'SKIP', 'could not read disk information');
  var summary = disks.map(function (d) {
    return d.id + ' ' + (d.free / GB).toFixed(1) + ' GB free of ' + (d.size / GB).toFixed(0) + ' GB (' + d.freePct.toFixed(0) + '%)';
  }).join('; ');
  var low = disks.filter(function (d) { return d.freePct < limit; });
  if (low.length) {
    return result('Free disk space', 'FAIL', summary + ' - below ' + limit + '% free on ' + low.map(function (d) { return d.id; }).join(', '));
  }
  return result('Free disk space', 'PASS', summary);
}

function checkFirewall(profiles) {
  if (!profiles.length) return result('Firewall', 'SKIP', 'could not read firewall status');
  var off = profiles.filter(function (p) { return !p.enabled; });
  var summary = profiles.map(function (p) { return p.name + ' ' + (p.enabled ? 'on' : 'OFF'); }).join(', ');
  if (off.length) return result('Firewall', 'FAIL', summary);
  return result('Firewall', 'PASS', summary);
}

function checkUpdates(hotfix, now, maxDays) {
  var limit = maxDays || 60;
  if (!hotfix) return result('Windows updates', 'SKIP', 'could not read the update history');
  var age = Math.floor(((now || new Date()).getTime() - hotfix.date.getTime()) / DAY);
  var detail = 'last installed ' + hotfix.id + ' on ' + hotfix.date.toISOString().slice(0, 10) + ' (' + age + ' days ago)';
  if (age > limit) return result('Windows updates', 'FAIL', detail + ' - older than ' + limit + ' days');
  return result('Windows updates', 'PASS', detail);
}

// ---------- PC health: report ----------

var PS_DISKS = "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { '{0}|{1}|{2}' -f $_.DeviceID,$_.Size,$_.FreeSpace }";
var PS_FIREWALL = "Get-NetFirewallProfile | ForEach-Object { '{0}|{1}' -f $_.Name,$_.Enabled }";
var PS_HOTFIX = "Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 1 | ForEach-Object { '{0}|{1:yyyy-MM-dd}' -f $_.HotFixID,$_.InstalledOn }";

async function healthReport(opts) {
  var run = opts.run;
  var results = [];
  results.push(result('Operating system', 'PASS', opts.osInfo));

  if (opts.platform === 'win32') {
    var d = await powershell(PS_DISKS, run);
    results.push(checkDisks(d.ok ? parseDisks(d.stdout) : []));
    var f = await powershell(PS_FIREWALL, run);
    results.push(checkFirewall(f.ok ? parseFirewall(f.stdout) : []));
    var u = await powershell(PS_HOTFIX, run);
    results.push(checkUpdates(u.ok ? parseHotfix(u.stdout) : null, opts.now));
  } else {
    results.push(checkDisks(opts.statfsDisks ? opts.statfsDisks() : []));
    results.push(result('Firewall', 'SKIP', 'only checked on Windows'));
    results.push(result('Windows updates', 'SKIP', 'only checked on Windows'));
  }
  return results;
}

// ---------- Network doctor ----------

var DEFAULT_SITE = 'example.com';

// First IPv4 address in the text, ignoring 0.0.0.0.
function parseGateway(text) {
  var all = String(text || '').match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) || [];
  for (var i = 0; i < all.length; i++) {
    if (all[i] !== '0.0.0.0') return all[i];
  }
  return null;
}

// A ping reply always contains TTL=, in any Windows language.
function pingOk(text) {
  return /TTL=/i.test(String(text || ''));
}

function pingArgs(platform, host) {
  return platform === 'win32' ? ['-n', '1', '-w', '2000', host] : ['-c', '1', '-W', '2', host];
}

var HINTS = {
  router: 'This computer has no route to a router. Check the Wi-Fi or cable connection on this device.',
  routerPing: 'The router did not answer. Check the Wi-Fi/cable link and the router power. (Some routers ignore ping.)',
  internet: 'The router answers but the internet does not. Restart the router and check the provider line or outage.',
  dns: 'The internet works by IP, but names do not resolve. This is a DNS problem. Ask IT or the provider.'
};

// opts: { run, resolve, platform, site }
async function diagnose(opts) {
  var run = opts.run;
  var platform = opts.platform;
  var site = opts.site || DEFAULT_SITE;
  var steps = [];

  // 1. Router (default gateway)
  var gw;
  if (platform === 'win32') {
    gw = await powershell("Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric | Select-Object -First 1 -ExpandProperty NextHop", run);
  } else {
    gw = await run('ip', ['route', 'show', 'default']);
  }
  var router = gw.ok ? parseGateway(gw.stdout) : null;
  steps.push(router
    ? Object.assign(result('Find router (default gateway)', 'PASS', router), { hint: HINTS.router })
    : Object.assign(result('Find router (default gateway)', 'FAIL', 'no default route found'), { hint: HINTS.router }));

  // 2. Ping router
  if (router) {
    var r = await run('ping', pingArgs(platform, router));
    steps.push(Object.assign(
      result('Ping router ' + router, pingOk(r.stdout) ? 'PASS' : 'FAIL', pingOk(r.stdout) ? 'reply received' : 'no reply'),
      { hint: HINTS.routerPing }));
  } else {
    steps.push(Object.assign(result('Ping router', 'FAIL', 'skipped: no router address'), { hint: HINTS.router }));
  }

  // 3. Ping 1.1.1.1 (internet by IP, no DNS needed)
  var i = await run('ping', pingArgs(platform, '1.1.1.1'));
  steps.push(Object.assign(
    result('Ping 1.1.1.1 (internet by IP)', pingOk(i.stdout) ? 'PASS' : 'FAIL', pingOk(i.stdout) ? 'reply received' : 'no reply'),
    { hint: HINTS.internet }));

  // Many routers ignore ping. If the router is silent but 1.1.1.1 answers,
  // traffic clearly flows through it, so this is not a real failure.
  if (router && steps[1].status === 'FAIL' && steps[2].status === 'PASS') {
    steps[1].status = 'PASS';
    steps[1].detail = 'no reply to ping, but the internet works through it (router probably blocks ping)';
  }

  // 4. Resolve a website name (DNS)
  var dnsStep;
  try {
    var addr = await opts.resolve(site);
    dnsStep = result('Resolve ' + site + ' (DNS)', 'PASS', addr);
  } catch (e) {
    dnsStep = result('Resolve ' + site + ' (DNS)', 'FAIL', 'name did not resolve');
  }
  dnsStep.hint = HINTS.dns;
  steps.push(dnsStep);

  var firstFail = steps.filter(function (s) { return s.status === 'FAIL'; })[0] || null;
  return { steps: steps, firstFail: firstFail };
}

module.exports = {
  parseDisks: parseDisks,
  parseFirewall: parseFirewall,
  parseHotfix: parseHotfix,
  checkDisks: checkDisks,
  checkFirewall: checkFirewall,
  checkUpdates: checkUpdates,
  healthReport: healthReport,
  parseGateway: parseGateway,
  pingOk: pingOk,
  pingArgs: pingArgs,
  diagnose: diagnose,
  DEFAULT_SITE: DEFAULT_SITE
};
