// The repository must not contain a password or a key.
// It scans every file Git tracks (or would commit) and every line ever added in the history.
// The only exception is the fake demo credentials of the staff.js learning model, matched by hash.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { scanText, badFileNames } = require('./helpers/secret-scan');

const ROOT = path.resolve(__dirname, '..', '..');
const MAX_BYTES = 2 * 1024 * 1024;

function findGit() {
  const candidates = ['git', 'C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe'];
  for (const c of candidates) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    if (!r.error && r.status === 0) return c;
  }
  return null;
}
const GIT = findGit();
const inRepo = GIT && spawnSync(GIT, ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT, encoding: 'utf8' }).status === 0;

// Files Git tracks, plus new files that are not ignored (what would be committed next).
function listFiles() {
  if (inRepo) {
    const r = spawnSync(GIT, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return r.stdout.split('\0').filter(Boolean);
  }
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (['.git', 'node_modules', 'test-results', 'playwright-report', 'blob-report'].includes(e.name)) continue;
      const rel = dir ? dir + '/' + e.name : e.name;
      if (e.isDirectory()) walk(rel); else out.push(rel);
    }
  })('');
  return out;
}

function readText(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return null;             // listed but deleted in the working tree
  const buf = fs.readFileSync(full);
  if (buf.length > MAX_BYTES || buf.includes(0)) return null;   // skip binary and huge files
  return buf.toString('utf8');
}

const describeFinding = (f) => f.file + ':' + f.line + '  ' + f.rule + '  ' + f.hint;

test.describe('no password or key in the repository', () => {
  test('the scanner catches planted secrets and ignores harmless text (so a pass means something)', () => {
    // Built at run time so this file itself contains no secret-looking text.
    const planted = [
      ['private-key-block', '-----BEGIN ' + 'RSA PRIVATE KEY-----'],
      ['aws-access-key-id', 'AKIA' + 'IOSFODNN7EXAMPLE'],
      ['github-token', 'ghp_' + 'a1B2c3D4e5'.repeat(4)],
      ['slack-token', 'xoxb-' + '1234567890-abcdefghij'],
      ['google-api-key', 'AIza' + 'Sy' + 'A'.repeat(33)],
      ['json-web-token', 'eyJhbGciOiJIUzI1NiJ9' + '.eyJzdWIiOiIxMjM0NTY3ODkwIn0' + '.abcdefghijklmnop'],
      ['azure-storage-key', 'DefaultEndpointsProtocol=https;AccountName=x;AccountKey=' + 'A'.repeat(30)],
      ['azure-sas-token', 'https://x.blob.core.windows.net/c?sv=2022-11-02&sig=' + 'Ab1'.repeat(10)],
      ['password-in-url', 'https://admin:' + 'hunter2hunter2' + '@example.com/path'],
      ['assigned-password-or-key', 'const ' + 'password' + ': "' + 'CorrectHorse9' + '"']
    ];
    for (const [rule, text] of planted) {
      const hits = scanText('planted.txt', text);
      expect(hits.map((h) => h.rule), 'rule ' + rule + ' should fire on: ' + text.slice(0, 12) + '...').toContain(rule);
      expect(hits.every((h) => !h.allowed), 'a planted secret is never on the allowlist').toBe(true);
      expect(JSON.stringify(hits), 'findings never contain the secret').not.toContain(text.slice(-8));
    }    const harmless = [
      'Treat it like a password file.',
      'document.getElementById("password").value = ""',
      'password: ""',
      'const password = readPassword();',
      'token = nextToken',
      'placeholder="e.g. Fake Bakery"',
      'https://byrtuskubus-collab.github.io/northlight-JB/',
      'hashPassword(password, salt, 100000)',
      'secret: x'
    ];
    for (const text of harmless) expect(scanText('ok.txt', text), 'should not flag: ' + text).toEqual([]);
  });

  test('secret-looking file names are not in the repository', () => {
    const files = listFiles();
    expect(files.length, 'the file list is not empty').toBeGreaterThan(20);
    expect(badFileNames(files), 'files that look like secrets (.env, .pem, .key, id_rsa, credentials.json ...)').toEqual([]);
  });

  test('no file contains a password or a key (except the known fake demo credentials in staff.js)', () => {
    const findings = [];
    for (const rel of listFiles()) {
      const text = readText(rel);
      if (text !== null) findings.push(...scanText(rel.replace(/\\/g, '/'), text));
    }
    const bad = findings.filter((f) => !f.allowed);
    expect(bad.map(describeFinding), 'possible secrets (values are redacted)').toEqual([]);

    const allowed = findings.filter((f) => f.allowed);
    expect(allowed.length, 'the allowlist must really match something, or the scanner is not working').toBeGreaterThan(0);
    expect(allowed.filter((f) => f.file !== 'staff.js').map(describeFinding), 'fake demo credentials may only appear in staff.js').toEqual([]);
    expect(allowed.length).toBeLessThanOrEqual(12);
  });

  test('no commit in the history added a password or a key', async () => {
    test.skip(!inRepo, 'not inside a Git repository (no history to scan)');
    const r = spawnSync(GIT, ['log', '--all', '-p', '--no-color', '--format=@@commit %h'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
    expect(r.status, 'git log worked').toBe(0);
    const bad = [];
    let commit = '?', file = '?';
    for (const line of r.stdout.split('\n')) {
      if (line.startsWith('@@commit ')) { commit = line.slice(9).trim(); continue; }
      if (line.startsWith('+++ ')) { file = line.slice(4).replace(/^b\//, '').trim(); continue; }
      if (!line.startsWith('+')) continue;
      for (const f of scanText(file, line.slice(1))) {
        if (f.allowed && file === 'staff.js') continue;
        bad.push(commit + '  ' + f.file + '  ' + f.rule + '  ' + f.hint);
      }
    }
    expect(bad, 'possible secrets added in earlier commits (commit, file, rule, redacted value)').toEqual([]);
  });
});
