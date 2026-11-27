(function (root) {
  'use strict';

  // LEARNING MODEL ONLY. Everything runs in the browser and is stored in localStorage,
  // so anyone with access to this browser can read or change it. Real systems keep
  // password hashes, TOTP secrets and access rules on a server.

  var GROUPS = ['Design', 'Sales', 'IT'];
  var STORAGE_KEY = 'northlight-staff-v1';
  var ITERATIONS = 100000;
  var TOTP_STEP_MS = 30000;
  var B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  var DUMMY_SALT = '00000000000000000000000000000000';

  // Fake demo accounts. Passwords and secrets are made up and shown on the page.
  var DEMO = [
    { name: 'Alice Example',    username: 'alice.example',    group: 'Design', role: 'Designer',            password: 'Blue-Canvas-17',  secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' },
    { name: 'Bob Sample',       username: 'bob.sample',       group: 'Design', role: 'Art Director',        password: 'Green-Pixel-23',  secret: 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U' },
    { name: 'Carol Test',       username: 'carol.test',       group: 'Sales',  role: 'Account Manager',     password: 'Amber-Deal-58',   secret: 'ONSWG4TFOQYTEMZUHEZDSNRTGQ3TQMRV' },
    { name: 'Dan Demo',         username: 'dan.demo',         group: 'Sales',  role: 'Sales Lead',          password: 'Coral-Quote-34',  secret: 'PFXXK4TBNVSXGZLSORUGS3THEBZGKZLU' },
    { name: 'Eve Placeholder',  username: 'eve.placeholder',  group: 'IT',     role: 'IT Administrator',    password: 'Slate-Router-72', secret: 'KNSWG5LSMFZGS3THEBSWY3DPEB2W4ZDF' },
    { name: 'Frank Fake',       username: 'frank.fake',       group: 'IT',     role: 'Helpdesk Technician', password: 'Iron-Ticket-46',  secret: 'MZXW6YTBOI4TQMJRGAYDAMBQGEZDGNBV' }
  ];

  // ---------------------------------------------------------------- crypto helpers

  function toHex(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += ('0' + b[i].toString(16)).slice(-2);
    return s;
  }

  function fromHex(h) {
    var out = new Uint8Array(h.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
    return out;
  }

  function randomBytes(n) {
    var a = new Uint8Array(n);
    root.crypto.getRandomValues(a);
    return a;
  }

  // Constant-time string comparison (no early exit on the first difference).
  function safeEqual(a, b) {
    if (a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  // Password -> hash with PBKDF2-SHA-256 from the Web Crypto API. Slow on purpose.
  async function hashPassword(password, saltHex, iterations) {
    var key = await root.crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    var bits = await root.crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: iterations }, key, 256);
    return toHex(bits);
  }

  function base32Decode(str) {
    var clean = String(str).toUpperCase().replace(/[\s=-]/g, '');
    var bits = 0, value = 0, out = [];
    for (var i = 0; i < clean.length; i++) {
      var idx = B32.indexOf(clean.charAt(i));
      if (idx < 0) throw new Error('Invalid base32 character');
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
        value &= (1 << bits) - 1;
      }
    }
    return new Uint8Array(out);
  }

  function base32Encode(bytes) {
    var bits = 0, value = 0, out = '';
    for (var i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        out += B32.charAt((value >>> (bits - 5)) & 31);
        bits -= 5;
        value &= (1 << bits) - 1;
      }
    }
    if (bits > 0) out += B32.charAt((value << (5 - bits)) & 31);
    return out;
  }

  // HOTP (RFC 4226): HMAC-SHA-1 of the counter, then "dynamic truncation".
  async function hotp(keyBytes, counter, digits) {
    var key = await root.crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    var buf = new ArrayBuffer(8);
    var dv = new DataView(buf);
    dv.setUint32(0, Math.floor(counter / 4294967296));
    dv.setUint32(4, counter >>> 0);
    var mac = new Uint8Array(await root.crypto.subtle.sign('HMAC', key, buf));
    var off = mac[mac.length - 1] & 0x0f;
    var bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
    var code = String(bin % Math.pow(10, digits));
    while (code.length < digits) code = '0' + code;
    return code;
  }

  // TOTP (RFC 6238): HOTP where the counter is the current 30-second time step.
  function totpAt(secretBase32, timeMs, digits) {
    return hotp(base32Decode(secretBase32), Math.floor(timeMs / TOTP_STEP_MS), digits || 6);
  }

  // Returns the matched time step, or null. Accepts one step either side (clock drift)
  // and refuses any step that was already used (replay protection).
  async function verifyTotp(secretBase32, code, nowMs, lastUsedStep) {
    var c = String(code || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(c)) return null;
    var key = base32Decode(secretBase32);
    var now = Math.floor(nowMs / TOTP_STEP_MS);
    var last = lastUsedStep || 0;
    for (var d = -1; d <= 1; d++) {
      var step = now + d;
      if (step <= last) continue;
      if (safeEqual(await hotp(key, step, 6), c)) return step;
    }
    return null;
  }

  // ---------------------------------------------------------------- model

  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) + '...' : s;
  }

  async function makeUser(o, now) {
    var salt = toHex(randomBytes(16));
    return {
      id: o.id,
      username: o.username,
      name: o.name,
      group: o.group,
      role: o.role,
      status: 'Active',
      salt: salt,
      iterations: ITERATIONS,
      hash: await hashPassword(o.password, salt, ITERATIONS),
      totpSecret: o.secret,
      lastTotpStep: 0,
      joinedAt: now,
      leftAt: null
    };
  }

  async function seedState(now) {
    var users = [];
    for (var i = 0; i < DEMO.length; i++) {
      var d = DEMO[i];
      users.push(await makeUser({ id: 'u' + (i + 1), username: d.username, name: d.name, group: d.group, role: d.role, password: d.password, secret: d.secret }, now));
    }
    return { users: users, audit: [{ at: now, text: 'Demo data created' }] };
  }

  function save(storage, state) {
    try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* storage may be unavailable */ }
  }

  async function loadState(storage, now) {
    try {
      var raw = storage.getItem(STORAGE_KEY);
      if (raw !== null) {
        var s = JSON.parse(raw);
        if (s && Array.isArray(s.users) && s.users.length && Array.isArray(s.audit)) return s;
      }
    } catch (e) { /* fall through to a fresh seed */ }
    var fresh = await seedState(now);
    save(storage, fresh);
    return fresh;
  }

  function addAudit(state, text, now) {
    state.audit.unshift({ at: now, text: text });
    if (state.audit.length > 50) state.audit.length = 50;
  }

  function byId(state, id) {
    for (var i = 0; i < state.users.length; i++) if (state.users[i].id === id) return state.users[i];
    return null;
  }

  function findByUsername(state, username) {
    var u = String(username || '').trim().toLowerCase();
    for (var i = 0; i < state.users.length; i++) if (state.users[i].username === u) return state.users[i];
    return null;
  }

  // Step 1: password. Unknown users cost the same time as known ones, and the
  // message for "wrong user" and "wrong password" is the same.
  async function checkPassword(state, username, password, now) {
    var user = findByUsername(state, username);
    var hash = await hashPassword(String(password == null ? '' : password), user ? user.salt : DUMMY_SALT, user ? user.iterations : ITERATIONS);
    if (!user || !safeEqual(hash, user.hash)) {
      addAudit(state, 'Sign-in failed (password) for "' + clip(username, 40) + '"', now);
      return { ok: false, reason: 'bad' };
    }
    if (user.status !== 'Active') {
      addAudit(state, 'Sign-in refused: ' + user.username + ' is a leaver', now);
      return { ok: false, reason: 'disabled' };
    }
    return { ok: true, user: user };
  }

  // Step 2: one-time code. Re-checks that the account is still active.
  async function checkTotp(state, userId, code, now) {
    var user = byId(state, userId);
    if (!user || user.status !== 'Active') return { ok: false, reason: 'disabled' };
    var step = await verifyTotp(user.totpSecret, code, now, user.lastTotpStep);
    if (step === null) {
      addAudit(state, 'Sign-in failed (code) for ' + user.username, now);
      return { ok: false, reason: 'bad' };
    }
    user.lastTotpStep = step;
    addAudit(state, user.username + ' signed in', now);
    return { ok: true, user: user };
  }

  // Access rule: only active members of IT may open the admin section.
  function canOpenAdmin(user) {
    return !!user && user.status === 'Active' && user.group === 'IT';
  }

  function requireAdmin(state, actorId) {
    var actor = byId(state, actorId);
    if (!canOpenAdmin(actor)) throw new Error('Only active IT staff may do this.');
    return actor;
  }

  function usernameFor(state, name) {
    var parts = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z\s]/g, '').trim().split(/\s+/).filter(Boolean);
    var base = parts.length > 1 ? parts[0] + '.' + parts[parts.length - 1] : (parts[0] || 'user');
    var u = base, n = 2;
    while (findByUsername(state, u)) { u = base + n; n++; }
    return u;
  }

  function randomPassword(len) {
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    var limit = 256 - (256 % alphabet.length);
    var out = '';
    while (out.length < len) {
      var bytes = randomBytes(len);
      for (var i = 0; i < bytes.length && out.length < len; i++) {
        if (bytes[i] < limit) out += alphabet.charAt(bytes[i] % alphabet.length);
      }
    }
    return out;
  }

  // Joiner: IT creates a new account with a random temporary password and TOTP secret.
  async function joiner(state, actorId, data, now) {
    var actor = requireAdmin(state, actorId);
    var name = String((data && data.name) || '').trim();
    var role = String((data && data.role) || '').trim();
    var group = data && data.group;
    if (!name || name.length > 40) throw new Error('Enter a name (up to 40 characters).');
    if (!role || role.length > 40) throw new Error('Enter a role (up to 40 characters).');
    if (GROUPS.indexOf(group) === -1) throw new Error('Choose a group.');

    var maxId = 0;
    state.users.forEach(function (u) { maxId = Math.max(maxId, Number(u.id.slice(1)) || 0); });
    var password = randomPassword(14);
    var secret = base32Encode(randomBytes(20));
    var user = await makeUser({ id: 'u' + (maxId + 1), username: usernameFor(state, name), name: name, group: group, role: role, password: password, secret: secret }, now);
    state.users.push(user);
    addAudit(state, actor.username + ' added joiner ' + user.username + ' (' + group + ')', now);
    return { user: user, tempPassword: password, secret: secret };
  }

  // Leaver: IT disables an account. The record stays (for the audit trail) but cannot sign in.
  function leaver(state, actorId, userId, now) {
    var actor = requireAdmin(state, actorId);
    var target = byId(state, userId);
    if (!target) throw new Error('Unknown user.');
    if (target.status !== 'Active') throw new Error(target.name + ' is already a leaver.');
    if (target.group === 'IT') {
      var activeIt = state.users.filter(function (u) { return u.group === 'IT' && u.status === 'Active'; });
      if (activeIt.length <= 1) throw new Error('The last active IT user cannot be removed.');
    }
    target.status = 'Left';
    target.leftAt = now;
    target.lastTotpStep = 0;
    addAudit(state, actor.username + ' marked ' + target.username + ' as leaver', now);
    return target;
  }

  var api = {
    GROUPS: GROUPS, STORAGE_KEY: STORAGE_KEY, DEMO: DEMO, TOTP_STEP_MS: TOTP_STEP_MS,
    hashPassword: hashPassword, base32Decode: base32Decode, base32Encode: base32Encode,
    totpAt: totpAt, verifyTotp: verifyTotp,
    seedState: seedState, loadState: loadState, save: save,
    byId: byId, findByUsername: findByUsername,
    checkPassword: checkPassword, checkTotp: checkTotp,
    canOpenAdmin: canOpenAdmin, joiner: joiner, leaver: leaver, addAudit: addAudit
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.Staff = api;
  }

  // ---------------------------------------------------------------- user interface

  if (typeof document === 'undefined') return;

  var state = null;
  var ui = { stage: 'password', pendingId: null, sessionId: null, tab: 'home', msg: '', totpFails: 0, created: null, adminMsg: '' };

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function fmt(ms) {
    return new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  }

  function persist() { save(root.localStorage, state); }

  function table(headers, rows) {
    var t = el('table');
    var thead = el('thead'), hr = el('tr');
    headers.forEach(function (h) { hr.appendChild(el('th', '', h)); });
    thead.appendChild(hr);
    t.appendChild(thead);
    var tb = el('tbody');
    rows.forEach(function (r) {
      var tr = el('tr');
      r.forEach(function (cell, i) {
        var td = el('td');
        td.setAttribute('data-label', headers[i]);
        if (cell instanceof Node) td.appendChild(cell); else td.textContent = cell;
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    return t;
  }

  function signOut(msg) {
    ui = { stage: 'password', pendingId: null, sessionId: null, tab: 'home', msg: msg || '', totpFails: 0, created: null, adminMsg: '' };
    render();
  }

  function currentUser() {
    return ui.sessionId ? byId(state, ui.sessionId) : null;
  }

  function render() {
    // A leaver is signed out even in the middle of a session.
    if (ui.stage === 'in') {
      var me = currentUser();
      if (!me || me.status !== 'Active') { ui.msg = 'Your account was disabled, so you were signed out.'; ui.stage = 'password'; ui.sessionId = null; }
    }

    $('signin-section').hidden = ui.stage === 'in';
    $('session-section').hidden = ui.stage !== 'in';
    $('pw-form').hidden = ui.stage !== 'password';
    $('totp-form').hidden = ui.stage !== 'totp';
    $('signin-msg').textContent = ui.msg;

    if (ui.stage === 'totp') {
      var pending = byId(state, ui.pendingId);
      $('totp-who').textContent = pending ? 'Password accepted for ' + pending.name + '. Enter the 6-digit code from the authenticator.' : '';
    }

    if (ui.stage === 'in') {
      var user = currentUser();
      $('welcome').textContent = 'Signed in as ' + user.name + ' (' + user.group + ', ' + user.role + ')';
      $('tab-home').setAttribute('aria-pressed', String(ui.tab === 'home'));
      $('tab-admin').setAttribute('aria-pressed', String(ui.tab === 'admin'));
      $('home-view').hidden = ui.tab !== 'home';
      $('admin-view').hidden = ui.tab !== 'admin';
      if (ui.tab === 'home') renderHome(user); else renderAdmin(user);
    }
    renderDemoSelect();
  }

  function renderHome(user) {
    var box = $('home-view');
    box.textContent = '';
    box.appendChild(el('h2', '', 'My profile'));
    box.appendChild(table(['Name', 'Username', 'Group', 'Role', 'Member since'],
      [[user.name, user.username, user.group, user.role, fmt(user.joinedAt)]]));
    box.appendChild(el('h2', '', 'Staff directory'));
    var active = state.users.filter(function (u) { return u.status === 'Active'; });
    box.appendChild(table(['Name', 'Group', 'Role'], active.map(function (u) { return [u.name, u.group, u.role]; })));
  }

  function renderAdmin(user) {
    var box = $('admin-view');
    box.textContent = '';
    if (!canOpenAdmin(user)) {
      var denied = el('div', 'denied');
      denied.setAttribute('role', 'alert');
      denied.appendChild(el('strong', '', 'Access denied. '));
      denied.appendChild(document.createTextNode('The admin section is only for active members of the IT group.'));
      box.appendChild(denied);
      return;
    }

    box.appendChild(el('h2', '', 'Admin'));
    if (ui.adminMsg) {
      var m = el('p', 'denied', ui.adminMsg);
      m.setAttribute('role', 'alert');
      box.appendChild(m);
    }

    box.appendChild(el('h3', '', 'Accounts'));
    var rows = state.users.map(function (u) {
      var action;
      if (u.status === 'Active') {
        action = el('button', 'danger', 'Leaver');
        action.type = 'button';
        action.setAttribute('aria-label', 'Mark ' + u.name + ' as leaver');
        action.addEventListener('click', function () { onLeaver(u); });
      } else {
        action = document.createTextNode('Left ' + (u.leftAt ? fmt(u.leftAt) : ''));
      }
      return [u.username, u.name, u.group, u.role, u.status, action];
    });
    box.appendChild(table(['Username', 'Name', 'Group', 'Role', 'Status', ''], rows));

    box.appendChild(el('h3', '', 'Joiner'));
    var form = el('form', 'joiner');
    var name = labelled('Name', el('input'));
    name.input.required = true; name.input.maxLength = 40; name.input.placeholder = 'e.g. Grace Hopper';
    var group = labelled('Group', el('select'));
    GROUPS.forEach(function (g) { var o = el('option', '', g); o.value = g; group.input.appendChild(o); });
    var role = labelled('Role', el('input'));
    role.input.required = true; role.input.maxLength = 40; role.input.placeholder = 'e.g. Designer';
    var btn = el('button', '', 'Joiner');
    btn.type = 'submit';
    form.appendChild(name.label); form.appendChild(group.label); form.appendChild(role.label); form.appendChild(btn);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      onJoiner({ name: name.input.value, group: group.input.value, role: role.input.value });
    });
    box.appendChild(form);

    if (ui.created) {
      var c = el('div', 'created');
      c.appendChild(el('strong', '', 'Account created (shown once): '));
      c.appendChild(document.createTextNode('username ' + ui.created.username + ', temporary password ' + ui.created.tempPassword + ', authenticator secret ' + ui.created.secret));
      box.appendChild(c);
    }

    box.appendChild(el('h3', '', 'Audit log'));
    box.appendChild(table(['When', 'Event'], state.audit.slice(0, 15).map(function (a) { return [fmt(a.at), a.text]; })));
  }

  function labelled(text, input) {
    var label = el('label', '', text);
    label.appendChild(input);
    return { label: label, input: input };
  }

  async function onLeaver(u) {
    if (!root.confirm('Mark ' + u.name + ' as leaver? They will no longer be able to sign in.')) return;
    ui.adminMsg = '';
    try {
      leaver(state, ui.sessionId, u.id, Date.now());
      persist();
    } catch (e) {
      ui.adminMsg = e.message;
    }
    render();
  }

  async function onJoiner(data) {
    ui.adminMsg = '';
    ui.created = null;
    try {
      var r = await joiner(state, ui.sessionId, data, Date.now());
      ui.created = { username: r.user.username, tempPassword: r.tempPassword, secret: r.secret };
      persist();
    } catch (e) {
      ui.adminMsg = e.message;
    }
    render();
  }

  // ---- demo helper panel (fake accounts and a stand-in for the phone app)

  function renderDemoTable() {
    var box = $('demo-accounts');
    box.textContent = '';
    box.appendChild(table(['Username', 'Password', 'Group', 'Role'],
      DEMO.map(function (d) { return [d.username, d.password, d.group, d.role]; })));
  }

  function renderDemoSelect() {
    var sel = $('demo-user');
    var prev = sel.value;
    sel.textContent = '';
    state.users.forEach(function (u) {
      var o = el('option', '', u.username + (u.status === 'Active' ? '' : ' (leaver)'));
      o.value = u.id;
      sel.appendChild(o);
    });
    if (prev && byId(state, prev)) sel.value = prev;
    updateAuthenticator();
  }

  async function updateAuthenticator() {
    var u = byId(state, $('demo-user').value);
    if (!u) return;
    var now = Date.now();
    var code = await totpAt(u.totpSecret, now, 6);
    if ($('demo-user').value !== u.id) return;
    $('demo-code').textContent = code.slice(0, 3) + ' ' + code.slice(3);
    $('demo-left').textContent = String(Math.ceil((TOTP_STEP_MS - (now % TOTP_STEP_MS)) / 1000)) + ' s left';
    $('demo-secret').textContent = u.totpSecret;
  }

  // ---- events

  async function init() {
    if (!root.crypto || !root.crypto.subtle) {
      $('signin-msg').textContent = 'This browser cannot use the Web Crypto API here (it needs https or a local file). The page cannot run.';
      return;
    }
    // Handlers are attached at once and wait for the data. On a first visit seeding the accounts takes a moment,
    // and a click before the handler exists would be a plain browser form submit (password in the address bar).
    var ready = loadState(root.localStorage, Date.now()).then(function (s) { state = s; });

    $('pw-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      await ready;
      var r = await checkPassword(state, $('username').value, $('password').value, Date.now());
      persist();
      $('password').value = '';
      if (!r.ok) {
        ui.msg = r.reason === 'disabled'
          ? 'This account has been disabled because the person has left.'
          : 'Sign-in failed. Check the username and password.';
      } else {
        ui.msg = '';
        ui.stage = 'totp';
        ui.pendingId = r.user.id;
        ui.totpFails = 0;
      }
      render();
      if (ui.stage === 'totp') $('code').focus();
    });

    $('totp-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      await ready;
      var r = await checkTotp(state, ui.pendingId, $('code').value, Date.now());
      persist();
      $('code').value = '';
      if (r.ok) {
        ui.msg = ''; ui.stage = 'in'; ui.sessionId = r.user.id; ui.pendingId = null; ui.tab = 'home'; ui.created = null; ui.adminMsg = '';
      } else if (r.reason === 'disabled') {
        ui.stage = 'password'; ui.pendingId = null; ui.msg = 'This account has been disabled because the person has left.';
      } else {
        ui.totpFails += 1;
        if (ui.totpFails >= 5) { ui.stage = 'password'; ui.pendingId = null; ui.msg = 'Too many wrong codes. Start again.'; }
        else ui.msg = 'That code is not valid, or it was already used. Wait for the next code and try again.';
      }
      render();
    });

    $('totp-back').addEventListener('click', function () { ui.stage = 'password'; ui.pendingId = null; ui.msg = ''; render(); });
    $('signout').addEventListener('click', function () { signOut('You were signed out.'); });
    $('tab-home').addEventListener('click', function () { ui.tab = 'home'; render(); });
    $('tab-admin').addEventListener('click', function () {
      ui.tab = 'admin';
      var me = currentUser();
      if (me && !canOpenAdmin(me)) { addAudit(state, 'Admin access denied for ' + me.username, Date.now()); persist(); }
      render();
    });
    $('demo-user').addEventListener('change', updateAuthenticator);
    $('reset').addEventListener('click', async function () {
      await ready;
      if (!root.confirm('Replace all accounts and the audit log with the original demo data?')) return;
      try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      state = await loadState(root.localStorage, Date.now());
      signOut('Demo data was reset.');
    });

    await ready;
    renderDemoTable();
    render();
    setInterval(updateAuthenticator, 1000);
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : window);
