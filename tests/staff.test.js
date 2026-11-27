'use strict';
// Tests for the staff model in staff.js. Fake data and a fake localStorage only.
// Run: node tests/staff.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../staff.js');

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Array.from(m.values()).join('\n')
  };
}

const T0 = Date.UTC(2026, 10, 27, 12, 0, 0);
const demo = (username) => S.DEMO.find((d) => d.username === username);

async function signIn(state, username, now) {
  const d = demo(username);
  const p = await S.checkPassword(state, username, d.password, now);
  if (!p.ok) return p;
  const code = await S.totpAt(d.secret, now, 6);
  return S.checkTotp(state, p.user.id, code, now);
}

// ---------------------------------------------------------------- TOTP

test('TOTP matches the RFC 6238 test vectors (SHA-1, 8 digits)', async () => {
  const secret = S.base32Encode(new TextEncoder().encode('12345678901234567890'));
  assert.equal(await S.totpAt(secret, 59 * 1000, 8), '94287082');
  assert.equal(await S.totpAt(secret, 1111111109 * 1000, 8), '07081804');
  assert.equal(await S.totpAt(secret, 1234567890 * 1000, 8), '89005924');
  assert.equal(await S.totpAt(secret, 59 * 1000, 6), '287082');
});

test('base32 round-trips and rejects bad characters', () => {
  const bytes = new Uint8Array([1, 2, 3, 250, 251, 252, 0, 9, 8, 7]);
  assert.deepEqual(Array.from(S.base32Decode(S.base32Encode(bytes))), Array.from(bytes));
  assert.throws(() => S.base32Decode('ABC1'), /Invalid base32/);
  S.DEMO.forEach((d) => assert.doesNotThrow(() => S.base32Decode(d.secret), d.username));
});

test('verifyTotp: current and neighbouring steps pass, older steps fail', async () => {
  const secret = demo('alice.example').secret;
  const step = Math.floor(T0 / S.TOTP_STEP_MS);
  const at = (s) => S.totpAt(secret, s * S.TOTP_STEP_MS, 6);
  assert.equal(await S.verifyTotp(secret, await at(step), T0, 0), step);
  assert.equal(await S.verifyTotp(secret, await at(step - 1), T0, 0), step - 1);
  assert.equal(await S.verifyTotp(secret, await at(step + 1), T0, 0), step + 1);
  assert.equal(await S.verifyTotp(secret, await at(step - 2), T0, 0), null);
  assert.equal(await S.verifyTotp(secret, 'abc123', T0, 0), null);
  assert.equal(await S.verifyTotp(secret, '', T0, 0), null);
});

test('verifyTotp: a code that was already used is refused (replay)', async () => {
  const secret = demo('alice.example').secret;
  const step = Math.floor(T0 / S.TOTP_STEP_MS);
  const code = await S.totpAt(secret, T0, 6);
  assert.equal(await S.verifyTotp(secret, code, T0, step), null);
});

// ---------------------------------------------------------------- passwords

test('hashPassword is deterministic per salt and differs between salts', async () => {
  const a = await S.hashPassword('pw', '00112233445566778899aabbccddeeff', 1000);
  const b = await S.hashPassword('pw', '00112233445566778899aabbccddeeff', 1000);
  const c = await S.hashPassword('pw', 'ffeeddccbbaa99887766554433221100', 1000);
  const d = await S.hashPassword('pw2', '00112233445566778899aabbccddeeff', 1000);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.match(a, /^[0-9a-f]{64}$/);
});

// ---------------------------------------------------------------- seed data

test('seed: six users, two per group, each with its own salt', async () => {
  const state = await S.seedState(T0);
  assert.equal(state.users.length, 6);
  S.GROUPS.forEach((g) => assert.equal(state.users.filter((u) => u.group === g).length, 2, g));
  assert.equal(new Set(state.users.map((u) => u.salt)).size, 6);
  state.users.forEach((u) => assert.equal(u.status, 'Active'));
});

test('stored data never contains the plain passwords', async () => {
  const storage = fakeStorage();
  const state = await S.loadState(storage, T0);
  S.save(storage, state);
  const raw = storage.dump();
  S.DEMO.forEach((d) => assert.equal(raw.includes(d.password), false, d.username));
});

test('state survives a save and load', async () => {
  const storage = fakeStorage();
  const state = await S.loadState(storage, T0);
  S.leaver(state, 'u5', 'u1', T0);
  S.save(storage, state);
  const again = await S.loadState(storage, T0 + 1000);
  assert.equal(S.byId(again, 'u1').status, 'Left');
  assert.equal(again.users.length, 6);
});

test('broken storage falls back to fresh demo data', async () => {
  const storage = fakeStorage();
  storage.setItem(S.STORAGE_KEY, '{not json');
  const state = await S.loadState(storage, T0);
  assert.equal(state.users.length, 6);
});

// ---------------------------------------------------------------- sign-in

test('every demo user can sign in with password and code', async () => {
  const state = await S.seedState(T0);
  for (const d of S.DEMO) {
    const r = await signIn(state, d.username, T0);
    assert.equal(r.ok, true, d.username);
  }
});

test('wrong password and unknown user give the same answer', async () => {
  const state = await S.seedState(T0);
  const wrong = await S.checkPassword(state, 'alice.example', 'nope', T0);
  const unknown = await S.checkPassword(state, 'nobody.here', 'nope', T0);
  assert.deepEqual(wrong, { ok: false, reason: 'bad' });
  assert.deepEqual(unknown, { ok: false, reason: 'bad' });
});

test('username match ignores case and surrounding spaces', async () => {
  const state = await S.seedState(T0);
  const r = await S.checkPassword(state, '  Alice.Example ', demo('alice.example').password, T0);
  assert.equal(r.ok, true);
});

test('a wrong or reused code does not sign in', async () => {
  const state = await S.seedState(T0);
  const d = demo('bob.sample');
  const p = await S.checkPassword(state, d.username, d.password, T0);
  assert.equal((await S.checkTotp(state, p.user.id, '000000', T0)).ok, false);
  const code = await S.totpAt(d.secret, T0, 6);
  assert.equal((await S.checkTotp(state, p.user.id, code, T0)).ok, true);
  assert.equal((await S.checkTotp(state, p.user.id, code, T0)).ok, false);
});

// ---------------------------------------------------------------- access rules

test('only active IT staff may open the admin section', async () => {
  const state = await S.seedState(T0);
  state.users.forEach((u) => assert.equal(S.canOpenAdmin(u), u.group === 'IT', u.username));
  assert.equal(S.canOpenAdmin(null), false);
});

test('non-IT users cannot add or remove people, even by calling the model directly', async () => {
  const state = await S.seedState(T0);
  await assert.rejects(S.joiner(state, 'u1', { name: 'X Y', group: 'Design', role: 'Designer' }, T0), /Only active IT/);
  assert.throws(() => S.leaver(state, 'u3', 'u2', T0), /Only active IT/);
  assert.equal(state.users.length, 6);
  assert.equal(S.byId(state, 'u2').status, 'Active');
});

// ---------------------------------------------------------------- leaver

test('a leaver cannot sign in: refused at the password step', async () => {
  const state = await S.seedState(T0);
  S.leaver(state, 'u5', 'u3', T0);
  const d = demo('carol.test');
  const r = await S.checkPassword(state, d.username, d.password, T0);
  assert.deepEqual(r, { ok: false, reason: 'disabled' });
});

test('a leaver with the right code is still refused at the code step', async () => {
  const state = await S.seedState(T0);
  const d = demo('dan.demo');
  const p = await S.checkPassword(state, d.username, d.password, T0);
  S.leaver(state, 'u5', p.user.id, T0);
  const code = await S.totpAt(d.secret, T0, 6);
  assert.deepEqual(await S.checkTotp(state, p.user.id, code, T0), { ok: false, reason: 'disabled' });
});

test('a leaver who is also IT can no longer open admin or remove others', async () => {
  const state = await S.seedState(T0);
  S.leaver(state, 'u5', 'u6', T0);
  assert.equal(S.canOpenAdmin(S.byId(state, 'u6')), false);
  assert.throws(() => S.leaver(state, 'u6', 'u1', T0), /Only active IT/);
});

test('the last active IT user cannot be removed', async () => {
  const state = await S.seedState(T0);
  S.leaver(state, 'u5', 'u6', T0);
  assert.throws(() => S.leaver(state, 'u5', 'u5', T0), /last active IT/);
  assert.equal(S.byId(state, 'u5').status, 'Active');
});

test('removing someone twice is an error', async () => {
  const state = await S.seedState(T0);
  S.leaver(state, 'u5', 'u1', T0);
  assert.throws(() => S.leaver(state, 'u5', 'u1', T0), /already a leaver/);
});

// ---------------------------------------------------------------- joiner

test('joiner creates a user who can sign in with the temporary password and code', async () => {
  const state = await S.seedState(T0);
  const r = await S.joiner(state, 'u5', { name: 'Grace Hopper', group: 'Design', role: 'Designer' }, T0);
  assert.equal(r.user.username, 'grace.hopper');
  assert.equal(r.user.status, 'Active');
  assert.equal(r.tempPassword.length, 14);
  const p = await S.checkPassword(state, 'grace.hopper', r.tempPassword, T0);
  assert.equal(p.ok, true);
  const code = await S.totpAt(r.secret, T0, 6);
  assert.equal((await S.checkTotp(state, p.user.id, code, T0)).ok, true);
  assert.equal(state.users.length, 7);
});

test('joiner makes unique usernames and strips accents', async () => {
  const state = await S.seedState(T0);
  const a = await S.joiner(state, 'u5', { name: 'Alice Example', group: 'Sales', role: 'Intern' }, T0);
  const b = await S.joiner(state, 'u5', { name: 'Žofie Nováková', group: 'IT', role: 'Technician' }, T0);
  assert.equal(a.user.username, 'alice.example2');
  assert.equal(b.user.username, 'zofie.novakova');
});

test('joiner rejects bad input', async () => {
  const state = await S.seedState(T0);
  await assert.rejects(S.joiner(state, 'u5', { name: '', group: 'IT', role: 'x' }, T0), /name/i);
  await assert.rejects(S.joiner(state, 'u5', { name: 'A B', group: 'Finance', role: 'x' }, T0), /group/i);
  await assert.rejects(S.joiner(state, 'u5', { name: 'A B', group: 'IT', role: '' }, T0), /role/i);
  assert.equal(state.users.length, 6);
});

test('actions and failures are written to the audit log', async () => {
  const state = await S.seedState(T0);
  await S.checkPassword(state, 'alice.example', 'wrong', T0);
  S.leaver(state, 'u5', 'u1', T0);
  const text = state.audit.map((a) => a.text).join('\n');
  assert.match(text, /Sign-in failed \(password\)/);
  assert.match(text, /marked alice\.example as leaver/);
});
