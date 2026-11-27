'use strict';
// health.json helpers: checking its shape and stamping the build date.

// Returns a list of problems (empty = fine).
function validateHealth(h) {
  const problems = [];
  if (!h || typeof h !== 'object' || Array.isArray(h)) return ['health.json must contain a JSON object.'];
  if (typeof h.name !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(h.name)) problems.push('name must be lowercase letters, digits and hyphens.');
  if (typeof h.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(h.version)) problems.push('version must look like 1.2.3.');
  if (!isRealDate(h.buildDate)) problems.push('buildDate must be a real date like 2026-11-27.');
  return problems;
}

function isRealDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

// Returns a copy with buildDate set to the given date (YYYY-MM-DD).
function stamp(h, date) {
  if (!isRealDate(date)) throw new Error('"' + date + '" is not a real date like 2026-11-27.');
  return Object.assign({}, h, { buildDate: date });
}

module.exports = { validateHealth, stamp, isRealDate };
