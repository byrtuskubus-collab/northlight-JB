'use strict';
// Tests for the automation rules engine. Fake data and a fake localStorage only.
// Run: node tests/automation.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../automation.js');
const C = require('../contact.js');
const Crm = require('../crm.js');

const ROOT = path.join(__dirname, '..');
const RULES_FILE = JSON.parse(fs.readFileSync(path.join(ROOT, 'rules.json'), 'utf8'));
const RULES = RULES_FILE.rules;
const NOW = Date.UTC(2026, 10, 27, 12, 0, 0);

// Fake localStorage. failKeys makes writes to those keys throw (like blocked storage).
function storage(failKeys) {
  const m = new Map();
  const fail = new Set(failKeys || []);
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (fail.has(k) || fail.has('*')) throw new Error('blocked'); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    json: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null)
  };
}

const form = (extra) => Object.assign({
  name: 'Test Person', email: 'test.person@example.com', company: 'Fake Bakery', topic: 'brand', urgency: '1',
  message: 'We would like a new logo for our fake bakery.'
}, extra);

const run = (s, payload, rules, now) => A.runRules({ rules: rules || RULES, storage: s, payload: payload, now: now || NOW, source: 'rules.json' });
const urgentForm = (extra) => form(Object.assign({ message: 'This is URGENT: our website is down!' }, extra));

// ---------------------------------------------------------------- rules.json

test('rules.json is valid and identical to the built-in copy', () => {
  assert.deepEqual(A.validateRules(RULES_FILE), []);
  assert.deepEqual(RULES_FILE, A.BUILTIN_RULES);
});

test('rules.json holds the four rules in the right order', () => {
  assert.deepEqual(RULES.map((r) => r.id), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(RULES.map((r) => r.actions[0].type), ['create_lead', 'create_ticket', 'set_ticket_priority', 'add_outbox_alert']);
  assert.deepEqual(RULES[2].conditions, [{ field: 'message', op: 'contains_word', value: 'urgent' }]);
  assert.ok(RULES.every((r) => r.trigger === 'contact_form_sent'));
});

test('validateRules rejects bad rule files with a readable reason', () => {
  const good = () => JSON.parse(JSON.stringify(RULES_FILE));
  const bad = (mutate) => { const d = good(); mutate(d); return A.validateRules(d); };
  assert.ok(bad((d) => { d.version = 2; })[0].match(/version/));
  assert.ok(A.validateRules(null)[0].match(/not an object/));
  assert.ok(bad((d) => { d.rules = 'x'; })[0].match(/must be a list/));
  assert.ok(bad((d) => { d.rules[0].actions[0].type = 'send_email'; }).join().match(/unknown action "send_email"/));
  assert.ok(bad((d) => { d.rules[0].trigger = 'page_opened'; }).join().match(/unknown trigger/));
  assert.ok(bad((d) => { d.rules[2].conditions[0].op = 'regex'; }).join().match(/unknown condition operator/));
  assert.ok(bad((d) => { d.rules[2].conditions[0].field = 'password'; }).join().match(/unknown condition field/));
  assert.ok(bad((d) => { d.rules[1].id = 'R1'; }).join().match(/duplicate id/));
  assert.ok(bad((d) => { d.rules[0].actions = []; }).join().match(/at least one action/));
  assert.ok(bad((d) => { delete d.rules[3].actions[0].to; }).join().match(/needs "to"/));
  assert.ok(bad((d) => { d.rules[2].actions[0].priority = 'P9'; }).join().match(/P1, P2 or P3/));
  assert.ok(bad((d) => { d.rules[0].enabled = 'yes'; }).join().match(/true or false/));
});

// ---------------------------------------------------------------- loading rules

test('loadRules: uses rules.json when it can be fetched and is valid', async () => {
  const custom = { version: 1, rules: [RULES[0]] };
  const r = await A.loadRules(async (url) => { assert.equal(url, 'rules.json'); return { ok: true, json: async () => custom }; });
  assert.equal(r.source, 'rules.json');
  assert.equal(r.rules.length, 1);
});

test('loadRules: falls back to the built-in copy and says why', async () => {
  const builtin = A.BUILTIN_RULES.rules;
  const a = await A.loadRules(async () => { throw new TypeError('Failed to fetch'); });
  assert.deepEqual(a.rules, builtin); assert.match(a.source, /built-in copy \(rules\.json could not be loaded\)/);
  const b = await A.loadRules(async () => ({ ok: false, status: 404, json: async () => ({}) }));
  assert.deepEqual(b.rules, builtin); assert.match(b.source, /could not be loaded/);
  const c = await A.loadRules(async () => ({ ok: true, json: async () => ({ version: 1, rules: [{ id: 'X' }] }) }));
  assert.deepEqual(c.rules, builtin); assert.match(c.source, /not valid/);
  const d = await A.loadRules(null);
  assert.deepEqual(d.rules, builtin); assert.match(d.source, /built-in copy/);
});

// ---------------------------------------------------------------- the main flow

test('a normal message creates a CRM lead and a help desk ticket, and logs two rules', () => {
  const s = storage();
  const r = run(s, form());
  assert.equal(r.errors, 0);

  const crm = s.json(Crm.STORAGE_KEY);
  assert.equal(crm.leads.length, 4, 'three seeded leads plus the new one');
  const lead = crm.leads[3];
  assert.deepEqual([lead.id, lead.name, lead.company, lead.email, lead.source, lead.status], ['L4', 'Test Person', 'Fake Bakery', 'test.person@example.com', 'Website', 'New']);
  assert.equal(r.lead.id, 'L4');

  const tickets = s.json(C.STORAGE_KEY);
  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].requester, 'Test Person');
  assert.equal(tickets[0].priority, 'P3');
  assert.equal(tickets[0].status, 'New');
  assert.match(tickets[0].issue, /^Contact form \(Brand identity\): We would like a new logo/);

  assert.equal(s.json(A.OUTBOX_KEY), null, 'no alert for a normal message');
  assert.deepEqual(r.logs.map((l) => [l.ruleId, l.result]), [['R1', 'ok'], ['R2', 'ok']]);
  const log = s.json(A.LOG_KEY);
  assert.deepEqual(log.map((l) => l.ruleId), ['R2', 'R1'], 'newest first');
  assert.match(log[1].detail, /Created CRM lead L4 \(Test Person, Fake Bakery\)/);
  assert.match(log[0].detail, /Created help desk ticket #1 \(P3\)/);
});

test('an urgent message sets the ticket to P1 and queues an alert, with one log line per rule', () => {
  const s = storage();
  const r = run(s, urgentForm());
  assert.equal(r.errors, 0);

  const ticket = s.json(C.STORAGE_KEY)[0];
  assert.equal(ticket.priority, 'P1');
  assert.equal(C.priorityFor(ticket.impact, ticket.urgency), 'P1', 'impact and urgency still agree with the priority');

  const outbox = s.json(A.OUTBOX_KEY);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].to, 'oncall@example.com');
  assert.equal(outbox[0].subject, 'URGENT website enquiry from Test Person');
  assert.equal(outbox[0].body, 'Test Person <test.person@example.com> wrote: This is URGENT: our website is down! (ticket #1, priority P1)');
  assert.equal(outbox[0].status, 'Not sent (demo)');
  assert.equal(outbox[0].ticketId, 1);
  assert.equal(outbox[0].leadId, 'L4');

  assert.deepEqual(r.logs.map((l) => [l.ruleId, l.result]), [['R1', 'ok'], ['R2', 'ok'], ['R3', 'ok'], ['R4', 'ok']]);
  assert.match(s.json(A.LOG_KEY)[1].detail, /Set ticket #1 to P1 \(was P3\)/);
  assert.match(s.json(A.LOG_KEY)[0].detail, /Queued an alert to oncall@example\.com \(nothing was sent\)/);
  assert.equal(r.alerts.length, 1);
});

test('the word "urgent" matches as a whole word only, in any case', () => {
  const cond = RULES[2].conditions[0];
  const hit = (message) => A.conditionMet(cond, A.fieldValues(form({ message: message })));
  ['urgent', 'URGENT!', 'It is Urgent.', 'Urgent: help', 'very-urgent request', '"urgent"', 'please\nurgent\nthanks'].forEach((m) => assert.equal(hit(m), true, m));
  ['urgently', 'insurgent', 'urgents', 'emergency', 'a urgentx b', ''].forEach((m) => assert.equal(hit(m), false, m));
});

test('KNOWN LIMIT: "not urgent" still counts as urgent (the rule only looks for the word)', () => {
  assert.equal(A.conditionMet(RULES[2].conditions[0], A.fieldValues(form({ message: 'This is not urgent at all.' }))), true);
});

test('with no company, the lead is filed under the person\'s name', () => {
  const s = storage();
  run(s, form({ company: '' }));
  assert.equal(s.json(Crm.STORAGE_KEY).leads[3].company, 'Test Person');
});

test('existing CRM and help desk data are kept, and ids carry on', () => {
  const s = storage();
  const crm = Crm.seedState(NOW);
  Crm.convertLead(crm, 'L1', { oppName: 'Rebrand', amount: '100' }, NOW);
  s.setItem(Crm.STORAGE_KEY, JSON.stringify(crm));
  s.setItem(C.STORAGE_KEY, JSON.stringify([{ id: 4, requester: 'A', issue: 'x', impact: 2, urgency: 2, priority: 'P2', status: 'New', createdAt: 1 }, { id: 9, requester: 'B', issue: 'y', impact: 1, urgency: 1, priority: 'P3', status: 'Resolved', createdAt: 2 }]));
  const r = run(s, form());
  assert.equal(r.ticket.id, 10);
  assert.equal(s.json(C.STORAGE_KEY).length, 3);
  const after = s.json(Crm.STORAGE_KEY);
  assert.equal(after.accounts.length, 1);
  assert.equal(after.opportunities.length, 1);
  assert.equal(after.leads.length, 4);
  assert.equal(after.leads[3].id, 'L4');
});

test('only an urgent ticket changes: other tickets keep their priority', () => {
  const s = storage();
  run(s, form());
  run(s, urgentForm());
  const t = s.json(C.STORAGE_KEY);
  assert.deepEqual(t.map((x) => x.priority), ['P3', 'P1']);
});

// ---------------------------------------------------------------- the log

test('a rule whose conditions do not match leaves no log line', () => {
  const s = storage();
  run(s, form());
  const ids = s.json(A.LOG_KEY).map((l) => l.ruleId);
  assert.equal(ids.includes('R3') || ids.includes('R4'), false);
});

test('a disabled rule does not run and is not logged', () => {
  const s = storage();
  const rules = JSON.parse(JSON.stringify(RULES));
  rules[3].enabled = false;
  const r = run(s, urgentForm(), rules);
  assert.equal(s.json(A.OUTBOX_KEY), null);
  assert.deepEqual(r.logs.map((l) => l.ruleId), ['R1', 'R2', 'R3']);
});

test('log lines carry the time, rule, trigger and where the rules came from', () => {
  const s = storage();
  run(s, form(), RULES, NOW + 5000);
  const l = s.json(A.LOG_KEY)[0];
  assert.deepEqual([l.at, l.ruleId, l.ruleName, l.trigger, l.result, l.source], [NOW + 5000, 'R2', 'Website enquiry creates a help desk ticket', 'contact_form_sent', 'ok', 'rules.json']);
  assert.equal(typeof l.n, 'number');
});

test('log and outbox are capped at 200 items, newest first', () => {
  const s = storage();
  for (let i = 0; i < 201; i++) run(s, urgentForm(), RULES, NOW + i);
  const log = s.json(A.LOG_KEY), outbox = s.json(A.OUTBOX_KEY);
  assert.equal(log.length, 200);
  assert.equal(outbox.length, 200);
  assert.ok(log[0].n > log[1].n && log[0].at >= log[1].at);
  assert.equal(outbox[0].at, NOW + 200);
});

// ---------------------------------------------------------------- failures

test('an action that cannot work is logged as an error', () => {
  const s = storage();
  const r = run(s, urgentForm(), [RULES[2]]);   // "set ticket to P1" with no ticket created first
  assert.equal(r.errors, 1);
  assert.equal(r.logs[0].result, 'error');
  assert.match(r.logs[0].detail, /no ticket was created earlier/);
  assert.equal(s.json(C.STORAGE_KEY), null);
});

test('one failing rule does not stop the others', () => {
  const s = storage([C.STORAGE_KEY]);          // help desk storage cannot be written
  const r = run(s, urgentForm());
  assert.deepEqual(r.logs.map((l) => [l.ruleId, l.result]), [['R1', 'ok'], ['R2', 'error'], ['R3', 'error'], ['R4', 'ok']]);
  assert.equal(r.errors, 2);
  assert.ok(r.lead, 'the lead was still created');
  assert.equal(r.ticket, null);
  assert.equal(r.alerts.length, 1);
  assert.match(r.alerts[0].body, /ticket \(none\)/);
  assert.match(s.json(A.LOG_KEY)[2].detail, /Failed at create_ticket: blocked/);
});

test('with all storage blocked nothing is created, nothing throws, and the result says so', () => {
  const s = storage(['*']);
  let r;
  assert.doesNotThrow(() => { r = run(s, urgentForm()); });
  assert.equal(r.lead, null);
  assert.equal(r.ticket, null);
  assert.ok(r.errors >= 3);
});

test('an invalid payload for the CRM is reported by the rule, not thrown', () => {
  const s = storage();
  const r = run(s, form({ email: 'not-an-email' }));
  assert.equal(r.logs[0].result, 'error');
  assert.match(r.logs[0].detail, /name@example\.com/);
  assert.ok(r.ticket, 'the ticket rule still ran');
});

// ---------------------------------------------------------------- templates and safety

test('placeholders are filled from the form; unknown ones and markup are left as plain text', () => {
  const s = storage();
  const rules = [{
    id: 'T1', name: 'Test', enabled: true, trigger: 'contact_form_sent', conditions: [],
    actions: [{ type: 'add_outbox_alert', to: 'x@example.com', subject: 'Hi {name} {nope}', body: '{message} / {topic} / {company}' }]
  }];
  run(s, form({ message: 'Look <script>alert(1)</script> now' }), rules);
  const m = s.json(A.OUTBOX_KEY)[0];
  assert.equal(m.subject, 'Hi Test Person {nope}');
  assert.equal(m.body, 'Look <script>alert(1)</script> now / Brand identity / Fake Bakery');
});

test('conditions support contains and equals and read the topic label', () => {
  const v = A.fieldValues(form({ topic: 'print' }));
  assert.equal(A.conditionMet({ field: 'topicLabel', op: 'equals', value: 'print and packaging' }, v), true);
  assert.equal(A.conditionMet({ field: 'email', op: 'contains', value: '@EXAMPLE.com' }, v), true);
  assert.equal(A.conditionMet({ field: 'name', op: 'equals', value: 'test' }, v), false);
});

test('nothing is really sent: no network code and no web addresses in automation.js', () => {
  const js = fs.readFileSync(path.join(ROOT, 'automation.js'), 'utf8');
  ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'mailto:', 'new Image'].forEach((w) => assert.equal(js.includes(w), false, w));
  assert.equal(/https?:\/\//.test(js), false);
  // the only fetch is the one that reads rules.json
  const fetches = js.split('\n').filter((l) => /\bfetch(Fn)?\(/.test(l));
  assert.ok(fetches.every((l) => l.includes("'rules.json'")), fetches.join('\n'));
});

test('running the rules makes no fetch call', () => {
  const real = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('network used'); };
  try { assert.doesNotThrow(() => run(storage(), urgentForm())); } finally { globalThis.fetch = real; }
});

test('rule descriptions read as plain sentences', () => {
  assert.equal(A.describeCondition(RULES[2].conditions[0]), 'the message contains the word "urgent"');
  assert.equal(A.describeAction(RULES[0].actions[0]), 'Create a CRM lead (source Website)');
  assert.equal(A.describeAction(RULES[2].actions[0]), 'Set the ticket to P1');
  assert.equal(A.describeAction(RULES[3].actions[0]), 'Queue an alert to oncall@example.com (nothing is sent)');
});

// ---------------------------------------------------------------- page wiring

test('every element id used by automation.js exists in automation.html', () => {
  const js = fs.readFileSync(path.join(ROOT, 'automation.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'automation.html'), 'utf8');
  const have = new Set(); html.replace(/\bid="([^"]+)"/g, (_, i) => { have.add(i); return ''; });
  const used = new Set(); js.replace(/\$\('([^']+)'\)/g, (_, i) => { used.add(i); return ''; });
  assert.ok(used.size >= 6);
  used.forEach((id) => assert.ok(have.has(id), 'missing id in automation.html: ' + id));
  assert.ok(/<script src="automation\.js"><\/script>/.test(html));
  assert.equal(/<script[^>]+src="https?:/.test(html), false);
});

test('index.html loads the scripts in a working order and has the company field and Automation link', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const order = ['crm.js', 'automation.js', 'contact.js'].map((f) => html.indexOf('<script src="' + f + '"></script>'));
  assert.ok(order.every((i) => i > -1) && order[0] < order[1] && order[1] < order[2], JSON.stringify(order));
  assert.ok(html.includes('<label for="company">') && html.includes('id="err-company"'));
  assert.ok(/<header[\s\S]*href="automation\.html"[\s\S]*<\/header>/.test(html));
  assert.ok(fs.existsSync(path.join(ROOT, 'automation.html')));
});

test('crm.js and helpdesk.js reload their data when another tab changes it', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'crm.js'), 'utf8'), /addEventListener\('storage'/);
  assert.match(fs.readFileSync(path.join(ROOT, 'helpdesk.js'), 'utf8'), /addEventListener\('storage'/);
});
