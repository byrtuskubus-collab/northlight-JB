'use strict';
// Looks for passwords and keys in text. Used by tests/e2e/no-secrets.spec.js.
// Findings never contain the secret itself, only where it is and a redacted hint.

const crypto = require('node:crypto');

// The fake demo credentials in staff.js (learning model). Only their SHA-256 hashes are listed here, so this file
// does not repeat them, and any other (or changed) value is still reported.
const ALLOWED_FAKE_VALUE_HASHES = new Set([
  '0422194dee64296b488d65456e5ac6f3d032dac5deca0dbf93b957a4b37fb40d',
  '3a53d0a064baf78cea93be533489094bf896fb7644d9331619ec25b927e7ce27',
  '85048c8508e42c9c11400b8acb8d3996692be8aea93de5ff45d610192ab582b5',
  '03ea3a2b51a088b2f938813dba51ea1361d2a97de0d77c0dec01db460afa88a2',
  '265aba0bdfc8967cd05afc534350fa315e9b59d5606cb36292825f2643dae379',
  '74506c4779d439fa0f0b1f2c1741db9345998243df8812491a0e4d1b142226fc',
  'b91f6e288f71d9745c197c39f995126b875ad3abe39318343e68c2757f0e23b4',
  '49ac9cc43758637132ba1e681bd4995f3566a34517faf2174ffb59eb42f05cdf',
  '37d6abb7611c8ae8c8b2424baa06d609a8f8fb61229437e8566c6b038256754c',
  '2b7c313a66ed4564bebd098825d8d685492bd3c2d01e99a73eeb3f7e1467796d',
  '4b01e752cf882acb98a9d9db9e9ae6755d3c437063d5940d43614cda564b524f',
  '12130f388f0149488ce1549d55998d9195cda0494598c98d8a93ceb0f4bc3a98'
]);

// Each rule: id, regex (global), and which capture group holds the secret value (0 = the whole match).
const RULES = [
  { id: 'private-key-block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, group: 0 },
  { id: 'aws-access-key-id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, group: 0 },
  { id: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g, group: 0 },
  { id: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, group: 0 },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, group: 0 },
  { id: 'json-web-token', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, group: 0 },
  { id: 'azure-storage-key', re: /\bAccountKey=[A-Za-z0-9+/=]{20,}/g, group: 0 },
  { id: 'azure-sas-token', re: /[?&]sig=[A-Za-z0-9%+/=]{20,}/g, group: 0 },
  { id: 'password-in-url', re: /\bhttps?:\/\/[^/\s:@'"]+:[^/\s:@'"]+@[^\s'"]+/g, group: 0 },
  {
    id: 'assigned-password-or-key',
    re: /\b(?:pass(?:word|wd)?|secret|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|token)\b["']?\s*[:=]\s*(["'`])([^"'`\s]{8,})\1/gi,
    group: 2
  }
];

// File names that should never be committed.
const SECRET_FILE_NAMES = [
  /(^|\/)\.env(\..+)?$/i,
  /\.(pem|key|pfx|p12|jks|keystore|kdbx|ppk)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /(^|\/)(credentials|secrets?)\.(json|ya?ml|txt|ini)$/i,
  /(^|\/)\.npmrc$/i
];

function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function redact(value) {
  return value.slice(0, 2) + '*'.repeat(Math.max(0, Math.min(value.length, 12) - 2)) + ' (' + value.length + ' characters)';
}

// Returns findings: { file, line, rule, hint, allowed }. "allowed" = one of the known fake demo values.
function scanText(file, text) {
  const findings = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, i) => {
    RULES.forEach((rule) => {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line))) {
        const value = m[rule.group];
        findings.push({ file, line: i + 1, rule: rule.id, hint: redact(value), allowed: ALLOWED_FAKE_VALUE_HASHES.has(sha256(value)) });
        if (m[0] === '') rule.re.lastIndex++;
      }
    });
  });
  return findings;
}

function badFileNames(names) {
  return names.filter((n) => SECRET_FILE_NAMES.some((re) => re.test(n.replace(/\\/g, '/'))));
}

module.exports = { scanText, badFileNames, ALLOWED_FAKE_VALUE_HASHES, RULES };
