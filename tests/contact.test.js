'use strict';
// Tests for contact.js and the static quality of index.html. Fake data only.
// Run: node tests/contact.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../contact.js');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function fakeStorage(initial, failWrites) {
  const m = new Map(initial === undefined ? [] : [[C.STORAGE_KEY, initial]]);
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (failWrites) throw new Error('blocked'); m.set(k, String(v)); },
    raw: () => m.get(C.STORAGE_KEY)
  };
}

const good = { name: 'Test Person', email: 'test.person@example.com', topic: 'brand', urgency: '2', message: 'We would like a new logo for our fake bakery.' };
const NOW = Date.UTC(2026, 10, 27, 12, 0, 0);

// ---------------------------------------------------------------- validation

test('a complete form is valid', () => {
  assert.equal(C.validate(good).ok, true);
});

test('an empty form names every field with a clear message', () => {
  const v = C.validate({});
  assert.equal(v.ok, false);
  assert.equal(v.errors.name, 'Enter your name.');
  assert.equal(v.errors.email, 'Enter your email address.');
  assert.equal(v.errors.topic, 'Choose what your message is about.');
  assert.equal(v.errors.urgency, 'Choose how soon you need a reply.');
  assert.equal(v.errors.message, 'Write a short message.');
});

test('bad email gets an example in the message', () => {
  ['abc', 'a@b', 'a b@c.com', '@x.com', 'a@.com'].forEach((e) => {
    const v = C.validate(Object.assign({}, good, { email: e }));
    assert.match(v.errors.email, /name@example\.com/, e);
  });
});

test('message length messages include how many characters were written', () => {
  assert.match(C.validate(Object.assign({}, good, { message: 'hi' })).errors.message, /at least 10 characters \(you wrote 2\)/);
  assert.match(C.validate(Object.assign({}, good, { message: 'x'.repeat(181) })).errors.message, /180 characters or fewer \(you wrote 181\)/);
  assert.equal(C.validate(Object.assign({}, good, { message: 'x'.repeat(180) })).ok, true);
});

test('whitespace-only fields count as empty, and long names are rejected', () => {
  assert.equal(C.validate(Object.assign({}, good, { name: '   ' })).errors.name, 'Enter your name.');
  assert.match(C.validate(Object.assign({}, good, { name: 'N'.repeat(61) })).errors.name, /60 characters or fewer/);
});

test('unknown topic or urgency values are rejected', () => {
  assert.ok(C.validate(Object.assign({}, good, { topic: 'hack' })).errors.topic);
  assert.ok(C.validate(Object.assign({}, good, { urgency: '9' })).errors.urgency);
  assert.ok(C.validate(Object.assign({}, good, { topic: '__proto__' })).errors.topic);
});

// ---------------------------------------------------------------- tickets

test('priority rule matches the help desk (impact is always Low here)', () => {
  assert.equal(C.priorityFor(1, 1), 'P3');
  assert.equal(C.priorityFor(1, 2), 'P2');
  assert.equal(C.priorityFor(1, 3), 'P2');
  assert.equal(C.priorityFor(2, 1), 'P2');
  assert.equal(C.priorityFor(3, 3), 'P1');
});

test('a sent form becomes a ticket in the help desk shape', () => {
  const s = fakeStorage();
  const r = C.submit(s, Object.assign({}, good, { urgency: '3' }), NOW);
  assert.equal(r.ok, true);
  const stored = JSON.parse(s.raw());
  assert.equal(stored.length, 1);
  const t = stored[0];
  assert.deepEqual(Object.keys(t).sort(), ['createdAt', 'id', 'impact', 'issue', 'priority', 'requester', 'status', 'urgency']);
  assert.equal(t.id, 1);
  assert.equal(t.requester, 'Test Person');
  assert.equal(t.status, 'New');
  assert.equal(t.priority, 'P2');
  assert.equal(t.createdAt, NOW);
  assert.match(t.issue, /^Contact form \(Brand identity\): We would like a new logo/);
  assert.match(t.issue, /reply to test\.person@example\.com$/);
});

test('contact tickets are never P1', () => {
  ['1', '2', '3'].forEach((u) => {
    const r = C.submit(fakeStorage(), Object.assign({}, good, { urgency: u }), NOW);
    assert.notEqual(r.ticket.priority, 'P1');
  });
});

test('existing help desk tickets are kept and the new id follows the highest one', () => {
  const existing = [{ id: 4, requester: 'A', issue: 'x', impact: 2, urgency: 2, priority: 'P2', status: 'New', createdAt: 1 }, { id: 9, requester: 'B', issue: 'y', impact: 1, urgency: 1, priority: 'P3', status: 'Resolved', createdAt: 2 }];
  const s = fakeStorage(JSON.stringify(existing));
  const r = C.submit(s, good, NOW);
  assert.equal(r.ticket.id, 10);
  const stored = JSON.parse(s.raw());
  assert.equal(stored.length, 3);
  assert.equal(stored[0].id, 4);
});

test('invalid input does not touch storage', () => {
  const s = fakeStorage(JSON.stringify([]));
  const r = C.submit(s, Object.assign({}, good, { email: 'nope' }), NOW);
  assert.equal(r.ok, false);
  assert.ok(r.errors.email);
  assert.equal(s.raw(), '[]');
});

test('corrupt storage is replaced instead of crashing', () => {
  const s = fakeStorage('{not json');
  assert.equal(C.submit(s, good, NOW).ok, true);
  assert.equal(JSON.parse(s.raw()).length, 1);
});

test('blocked storage is reported, not thrown', () => {
  const r = C.submit(fakeStorage(undefined, true), good, NOW);
  assert.deepEqual(r, { ok: false, storageError: true });
});

test('storage key and priority targets match helpdesk.js', () => {
  const js = fs.readFileSync(path.join(ROOT, 'helpdesk.js'), 'utf8');
  assert.equal(/STORAGE_KEY = '([^']+)'/.exec(js)[1], C.STORAGE_KEY);
  const t = /TARGETS = \{ P1: (\d+), P2: (\d+), P3: (\d+) \}/.exec(js);
  assert.deepEqual([C.TARGETS.P1, C.TARGETS.P2, C.TARGETS.P3], [Number(t[1]), Number(t[2]), Number(t[3])]);
});

test('the issue text always fits the help desk limit of 300 characters', () => {
  const r = C.submit(fakeStorage(), { name: 'N', email: 'e'.repeat(48) + '@x.com', topic: 'print', urgency: '1', message: 'm'.repeat(180) }, NOW);
  assert.equal(r.ok, true);
  assert.ok(r.ticket.issue.length <= 300, String(r.ticket.issue.length));
});

// ---------------------------------------------------------------- index.html quality

function decode(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

test('SEO: title under 60 characters and description under 155', () => {
  const title = decode(/<title>([^<]*)<\/title>/.exec(html)[1]);
  const desc = decode(/<meta name="description" content="([^"]*)"/.exec(html)[1]);
  assert.ok(title.length > 0 && title.length < 60, 'title is ' + title.length);
  assert.ok(desc.length > 50 && desc.length < 155, 'description is ' + desc.length);
});

test('SEO: exactly one H1', () => {
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
});

test('SEO: every image has a non-empty alt text and the file exists', () => {
  const imgs = html.match(/<img\b[^>]*>/g) || [];
  assert.ok(imgs.length >= 4);
  imgs.forEach((tag) => {
    const alt = /\balt="([^"]*)"/.exec(tag);
    assert.ok(alt && alt[1].trim().length >= 10, 'missing or short alt: ' + tag);
    const src = /\bsrc="([^"]+)"/.exec(tag)[1];
    assert.ok(fs.existsSync(path.join(ROOT, src)), 'missing image file ' + src);
    assert.ok(/\bwidth="\d+"/.test(tag) && /\bheight="\d+"/.test(tag), 'width/height missing: ' + tag);
  });
});

test('SEO: JSON-LD is a FAQPage with four questions that match the visible FAQ', () => {
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);
  assert.equal(ld['@type'], 'FAQPage');
  assert.equal(ld.mainEntity.length, 4);
  const visible = [];
  const re = /<details>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g;
  let m;
  while ((m = re.exec(html))) visible.push([decode(m[1].trim()), decode(m[2].trim())]);
  assert.equal(visible.length, 4);
  ld.mainEntity.forEach((q, i) => {
    assert.equal(q['@type'], 'Question');
    assert.equal(q.name, visible[i][0]);
    assert.equal(q.acceptedAnswer.text, visible[i][1]);
  });
});

test('no outside scripts, styles, fonts or images', () => {
  const refs = [];
  html.replace(/\b(?:src|href)="([^"]+)"/g, (_, u) => { refs.push(u); return ''; });
  refs.forEach((u) => {
    if (/^https?:\/\//i.test(u)) assert.ok(/rel="canonical"/.test(html) && /github\.io\/northlight-JB/.test(u), 'outside reference: ' + u);
  });
  assert.equal(/<script[^>]+src="https?:/i.test(html), false);
  // the one stylesheet is the site's own file
  (html.match(/<link[^>]+rel="stylesheet"[^>]*>/gi) || []).forEach((tag) => assert.equal(/href="https?:/i.test(tag), false, tag));
});

test('header links to the other pages and every local link or anchor resolves', () => {
  const header = /<header[\s\S]*?<\/header>/.exec(html)[0];
  ['helpdesk.html', 'automation.html', 'troubleshoot.html', 'staff.html'].forEach((p) => assert.ok(header.includes('href="' + p + '"'), p));
  const ids = new Set();
  html.replace(/\bid="([^"]+)"/g, (_, i) => { ids.add(i); return ''; });
  html.replace(/\bhref="([^"]+)"/g, (_, u) => {
    if (u.charAt(0) === '#') assert.ok(ids.has(u.slice(1)), 'missing anchor ' + u);
    else if (!/^https?:/.test(u)) assert.ok(fs.existsSync(path.join(ROOT, u)), 'missing file ' + u);
    return '';
  });
});

test('three services and four FAQ entries are present', () => {
  assert.equal((html.match(/<li class="card">/g) || []).length, 3);
  assert.equal((html.match(/<details>/g) || []).length, 4);
});

test('every form field has a label and an error slot', () => {
  ['name', 'email', 'company', 'topic', 'urgency', 'message'].forEach((f) => {
    assert.ok(html.includes('<label for="' + f + '">'), 'label for ' + f);
    assert.ok(html.includes('id="err-' + f + '"'), 'error slot for ' + f);
  });
  assert.ok(/<meta name="viewport" content="width=device-width, initial-scale=1">/.test(html));
});
