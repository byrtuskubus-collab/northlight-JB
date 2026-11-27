'use strict';
// Tests for the CRM model in crm.js. Fake data and a fake localStorage only.
// Run: node tests/crm.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../crm.js');

const ROOT = path.join(__dirname, '..');
const NOW = new Date(2026, 10, 27, 12, 0, 0).getTime();
const HOUR = 3600000;

function fakeStorage(initial) {
  const m = new Map(initial === undefined ? [] : [[C.STORAGE_KEY, initial]]);
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: () => m.get(C.STORAGE_KEY) };
}

const fresh = () => C.seedState(NOW);
const counts = (s) => [s.leads.length, s.accounts.length, s.contacts.length, s.opportunities.length, s.cases.length];

// ---------------------------------------------------------------- seed

test('seed: three fake leads, one open case, nothing else', () => {
  const s = fresh();
  assert.deepEqual(counts(s), [3, 0, 0, 0, 1]);
  s.leads.forEach((l) => assert.equal(l.status, 'New'));
  assert.equal(s.cases[0].status, 'Open');
  assert.ok(s.cases[0].dueAt > NOW, 'seed case is not overdue yet');
  assert.ok(s.leads.every((l) => /@example\.com$/.test(l.email)), 'fake emails only');
});

// ---------------------------------------------------------------- leads

test('addLead validates every field with a clear message', () => {
  const r = C.addLead(fresh(), {}, NOW);
  assert.equal(r.ok, false);
  assert.equal(r.errors.name, 'Enter the lead\'s name.');
  assert.equal(r.errors.company, 'Enter the company name.');
  assert.equal(r.errors.email, 'Enter an email address.');
  assert.equal(r.errors.source, 'Choose where the lead came from.');
  assert.match(C.addLead(fresh(), { name: 'A', company: 'B', email: 'nope', source: 'Website' }, NOW).errors.email, /name@example\.com/);
});

test('addLead trims and collapses spaces and gives the next id', () => {
  const s = fresh();
  const r = C.addLead(s, { name: '  Grace   Hopper ', company: ' Fake  Navy ', email: ' grace@example.com ', source: 'Referral' }, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.lead.id, 'L4');
  assert.equal(r.lead.name, 'Grace Hopper');
  assert.equal(r.lead.company, 'Fake Navy');
  assert.equal(s.leads.length, 4);
});

// ---------------------------------------------------------------- convert

test('convert turns a lead into a linked account, contact and opportunity', () => {
  const s = fresh();
  const r = C.convertLead(s, 'L1', { oppName: 'Rebrand', amount: '12000' }, NOW);
  assert.equal(r.ok, true);
  assert.deepEqual(counts(s), [3, 1, 1, 1, 1]);
  assert.equal(r.account.name, 'Sunrise Bakery');
  assert.equal(r.contact.name, 'Ivana Fiala');
  assert.equal(r.contact.accountId, r.account.id);
  assert.equal(r.opportunity.accountId, r.account.id);
  assert.equal(r.opportunity.contactId, r.contact.id);
  assert.equal(r.opportunity.name, 'Rebrand');
  assert.equal(r.opportunity.amount, 12000);
  assert.equal(r.opportunity.stage, 'Qualified');
  const lead = C.find(s.leads, 'L1');
  assert.equal(lead.status, 'Converted');
  assert.deepEqual([lead.accountId, lead.contactId, lead.opportunityId], [r.account.id, r.contact.id, r.opportunity.id]);
});

test('a lead cannot be converted twice', () => {
  const s = fresh();
  C.convertLead(s, 'L1', { oppName: '', amount: '0' }, NOW);
  const before = JSON.stringify(s);
  const r = C.convertLead(s, 'L1', { oppName: '', amount: '5' }, NOW);
  assert.equal(r.ok, false);
  assert.match(r.errors._, /already converted/);
  assert.equal(JSON.stringify(s), before);
});

test('a blank opportunity name defaults to "<company> project"', () => {
  const s = fresh();
  const r = C.convertLead(s, 'L2', { oppName: '  ', amount: '0' }, NOW);
  assert.equal(r.opportunity.name, 'Blue Harbour Hotel project');
  assert.equal(r.opportunity.amount, 0);
});

test('a bad amount changes nothing', () => {
  ['', 'abc', '-5', '12k', '1e3', '9999999999999'].forEach((amount) => {
    const s = fresh();
    const before = JSON.stringify(s);
    const r = C.convertLead(s, 'L1', { oppName: 'x', amount: amount }, NOW);
    assert.equal(r.ok, false, JSON.stringify(amount));
    assert.ok(r.errors.amount, JSON.stringify(amount));
    assert.equal(JSON.stringify(s), before, 'state unchanged for ' + JSON.stringify(amount));
  });
});

test('amounts accept decimal comma and spaces', () => {
  assert.equal(C.parseAmount('1 234,50'), 1234.5);
  assert.equal(C.parseAmount('0'), 0);
  assert.equal(C.parseAmount(' 7.256 '), 7.26);
});

test('converting a lead of an existing company reuses the account, and a repeated email reuses the contact', () => {
  const s = fresh();
  const first = C.convertLead(s, 'L1', { oppName: 'A', amount: '1' }, NOW);
  C.addLead(s, { name: 'Second Person', company: 'SUNRISE  bakery', email: 'second@example.com', source: 'Website' }, NOW);
  C.addLead(s, { name: 'Ivana Again', company: 'Sunrise Bakery', email: 'IVANA.FIALA@example.com', source: 'Other' }, NOW);
  const second = C.convertLead(s, 'L4', { oppName: 'B', amount: '2' }, NOW);
  assert.equal(second.reusedAccount, true);
  assert.equal(second.account.id, first.account.id);
  assert.equal(second.reusedContact, false);
  const third = C.convertLead(s, 'L5', { oppName: 'C', amount: '3' }, NOW);
  assert.equal(third.reusedContact, true);
  assert.equal(third.contact.id, first.contact.id);
  assert.equal(s.accounts.length, 1);
  assert.equal(s.contacts.length, 2);
  assert.equal(s.opportunities.length, 3);
});

test('ids stay unique across several conversions', () => {
  const s = fresh();
  ['L1', 'L2', 'L3'].forEach((id) => C.convertLead(s, id, { oppName: '', amount: '1' }, NOW));
  assert.deepEqual(s.accounts.map((a) => a.id), ['A1', 'A2', 'A3']);
  assert.deepEqual(s.contacts.map((a) => a.id), ['C1', 'C2', 'C3']);
  assert.deepEqual(s.opportunities.map((a) => a.id), ['O1', 'O2', 'O3']);
});

test('converting an unknown lead is an error', () => {
  assert.match(C.convertLead(fresh(), 'L99', { oppName: '', amount: '1' }, NOW).errors._, /no longer exists/);
});

// ---------------------------------------------------------------- opportunities and stages

test('addOpportunity needs an existing account, a name, an amount and a stage', () => {
  const s = fresh();
  assert.match(C.addOpportunity(s, { accountId: '', name: 'x', amount: '1', stage: 'Lead' }, NOW).errors.accountId, /Convert a lead first/);
  C.convertLead(s, 'L1', { oppName: '', amount: '1' }, NOW);
  const bad = C.addOpportunity(s, { accountId: 'A99', name: '', amount: 'x', stage: 'Nope' }, NOW);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['accountId', 'amount', 'name', 'stage']);
  const ok = C.addOpportunity(s, { accountId: 'A1', name: 'Website', amount: '800', stage: 'Lead' }, NOW);
  assert.equal(ok.ok, true);
  assert.equal(ok.opportunity.stage, 'Lead');
  assert.equal(ok.opportunity.closedAt, null);
});

test('setStage records the close time for Won and Lost and clears it again', () => {
  const s = fresh();
  const o = C.convertLead(s, 'L1', { oppName: '', amount: '5' }, NOW).opportunity;
  C.setStage(s, o.id, 'Won', NOW + 1000);
  assert.equal(o.stage, 'Won');
  assert.equal(o.closedAt, NOW + 1000);
  C.setStage(s, o.id, 'Quote', NOW + 2000);
  assert.equal(o.closedAt, null);
  assert.equal(C.setStage(s, o.id, 'Banana', NOW).ok, false);
  assert.equal(o.stage, 'Quote');
  assert.equal(C.setStage(s, 'O99', 'Won', NOW).ok, false);
});

test('stageSummary counts and adds up amounts for all five stages', () => {
  const s = fresh();
  assert.deepEqual(C.stageSummary(s).map((x) => x.stage), ['Lead', 'Qualified', 'Quote', 'Won', 'Lost']);
  assert.ok(C.stageSummary(s).every((x) => x.count === 0 && x.amount === 0));
  C.convertLead(s, 'L1', { oppName: '', amount: '1000' }, NOW);
  C.convertLead(s, 'L2', { oppName: '', amount: '500.5' }, NOW);
  C.setStage(s, 'O2', 'Won', NOW);
  const sum = Object.fromEntries(C.stageSummary(s).map((x) => [x.stage, x]));
  assert.deepEqual([sum.Qualified.count, sum.Qualified.amount], [1, 1000]);
  assert.deepEqual([sum.Won.count, sum.Won.amount], [1, 500.5]);
  assert.equal(sum.Lead.count + sum.Quote.count + sum.Lost.count, 0);
});

// ---------------------------------------------------------------- chart

test('chartGeometry: bar heights are proportional and stay inside the plot', () => {
  const g = C.chartGeometry([
    { stage: 'Lead', count: 0, amount: 0 }, { stage: 'Qualified', count: 2, amount: 0 }, { stage: 'Quote', count: 4, amount: 0 },
    { stage: 'Won', count: 1, amount: 0 }, { stage: 'Lost', count: 0, amount: 0 }
  ], { width: 480, height: 260 });
  assert.equal(g.bars.length, 5);
  assert.equal(g.yMax, 4);
  const byStage = Object.fromEntries(g.bars.map((b) => [b.stage, b]));
  assert.equal(byStage.Lead.height, 0);
  assert.equal(byStage.Quote.height, g.plot.h);
  assert.equal(byStage.Qualified.height, g.plot.h / 2);
  assert.equal(byStage.Won.height, g.plot.h / 4);
  g.bars.forEach((b) => {
    assert.ok(b.x >= g.plot.x && b.x + b.width <= g.plot.x + g.plot.w + 1e-9, b.stage + ' inside horizontally');
    assert.ok(Math.abs(b.y + b.height - (g.plot.y + g.plot.h)) < 1e-9, b.stage + ' sits on the baseline');
  });
  for (let i = 1; i < g.bars.length; i++) assert.ok(g.bars[i].x > g.bars[i - 1].x + g.bars[i - 1].width - 1e-9, 'bars do not overlap');
});

test('chartGeometry: empty data still has a sensible axis, large counts get whole-number ticks', () => {
  const empty = C.chartGeometry(C.stageSummary(fresh()));
  assert.equal(empty.yMax, 1);
  assert.deepEqual(empty.ticks.map((t) => t.value), [0, 1]);
  const big = C.chartGeometry([{ stage: 'a', count: 13, amount: 0 }, { stage: 'b', count: 1, amount: 0 }]);
  assert.ok(big.yMax >= 13);
  big.ticks.forEach((t) => assert.ok(Number.isInteger(t.value)));
  assert.ok(big.ticks.length <= 7);
});

// ---------------------------------------------------------------- cases

const goodCase = (extra) => Object.assign({ subject: 'Printer will not print', requester: 'Test Person', accountId: '', priority: 'High', due: C.toLocalInput(NOW + 4 * HOUR) }, extra);

test('addCase creates an open case with priority and due time', () => {
  const s = fresh();
  const r = C.addCase(s, goodCase(), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.caseRecord.id, 'S2');
  assert.equal(r.caseRecord.status, 'Open');
  assert.equal(r.caseRecord.priority, 'High');
  assert.equal(r.caseRecord.dueAt, NOW + 4 * HOUR);
  assert.equal(r.caseRecord.accountId, null);
});

test('addCase gives clear messages for every problem', () => {
  const s = fresh();
  const e = C.addCase(s, {}, NOW).errors;
  assert.equal(e.subject, 'Describe the problem in a few words.');
  assert.equal(e.requester, 'Enter who reported the problem.');
  assert.equal(e.priority, 'Choose a priority.');
  assert.equal(e.due, 'Choose a due date and time.');
  assert.match(C.addCase(s, goodCase({ subject: 'abc' }), NOW).errors.subject, /at least 5 characters \(you wrote 3\)/);
  assert.match(C.addCase(s, goodCase({ due: C.toLocalInput(NOW - HOUR) }), NOW).errors.due, /in the future/);
  assert.match(C.addCase(s, goodCase({ due: 'tomorrow' }), NOW).errors.due, /valid due date/);
  assert.match(C.addCase(s, goodCase({ due: '2026-02-31T10:00' }), NOW).errors.due, /valid due date/);
  assert.match(C.addCase(s, goodCase({ accountId: 'A42' }), NOW).errors.accountId, /does not exist/);
  assert.equal(s.cases.length, 1);
});

test('a case can be linked to an existing account', () => {
  const s = fresh();
  C.convertLead(s, 'L1', { oppName: '', amount: '1' }, NOW);
  assert.equal(C.addCase(s, goodCase({ accountId: 'A1' }), NOW).caseRecord.accountId, 'A1');
});

test('overdue: only open cases past their due time', () => {
  const s = fresh();
  const c = s.cases[0];
  assert.equal(C.isOverdue(c, NOW), false);
  assert.equal(C.isOverdue(c, c.dueAt + 1), true);
  C.setCaseStatus(s, c.id, 'Resolved', c.dueAt + 5);
  assert.equal(c.resolvedAt, c.dueAt + 5);
  assert.equal(C.isOverdue(c, c.dueAt + 10 * HOUR), false);
  C.setCaseStatus(s, c.id, 'Open', c.dueAt + 6);
  assert.equal(c.resolvedAt, null);
  assert.equal(C.isOverdue(c, c.dueAt + 10 * HOUR), true);
  assert.equal(C.setCaseStatus(s, 'S99', 'Open', NOW).ok, false);
});

test('local date helpers round-trip and the default due time follows the priority', () => {
  assert.equal(C.parseLocal(C.toLocalInput(NOW)), NOW);
  assert.equal(C.parseLocal('2026-13-01T10:00'), null);
  assert.equal(C.parseLocal('2026-11-27 10:00'), null);
  assert.equal(C.parseLocal(C.defaultDue('High', NOW)), NOW + 4 * HOUR);
  assert.equal(C.parseLocal(C.defaultDue('Medium', NOW)), NOW + 24 * HOUR);
  assert.equal(C.parseLocal(C.defaultDue('Low', NOW)), NOW + 72 * HOUR);
});

// ---------------------------------------------------------------- storage

test('state survives a save and load', () => {
  const storage = fakeStorage();
  const s = C.loadState(storage, NOW);
  C.convertLead(s, 'L1', { oppName: 'Rebrand', amount: '10' }, NOW);
  C.save(storage, s);
  const again = C.loadState(storage, NOW + 1000);
  assert.deepEqual(counts(again), [3, 1, 1, 1, 1]);
  assert.equal(C.find(again.leads, 'L1').status, 'Converted');
  assert.equal(again.seq.A, 1);
});

test('broken or wrong-shaped storage falls back to the seed', () => {
  assert.deepEqual(counts(C.loadState(fakeStorage('{not json'), NOW)), [3, 0, 0, 0, 1]);
  assert.deepEqual(counts(C.loadState(fakeStorage('{"leads":5}'), NOW)), [3, 0, 0, 0, 1]);
  assert.deepEqual(counts(C.loadState(fakeStorage('null'), NOW)), [3, 0, 0, 0, 1]);
});

// ---------------------------------------------------------------- page wiring

test('every element id used by crm.js exists in crm.html', () => {
  const js = fs.readFileSync(path.join(ROOT, 'crm.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'crm.html'), 'utf8');
  const have = new Set();
  html.replace(/\bid="([^"]+)"/g, (_, i) => { have.add(i); return ''; });
  const used = new Set();
  js.replace(/\$\('([^']+)'\)/g, (_, i) => { used.add(i); return ''; });
  assert.ok(used.size > 30);
  used.forEach((id) => assert.ok(have.has(id), 'missing id in crm.html: ' + id));
  ['leads', 'accounts', 'contacts', 'opportunities', 'cases'].forEach((t) => ['tab-' + t, 'tabbtn-' + t, 'count-' + t].forEach((id) => assert.ok(have.has(id), id)));
});

test('index.html links to the CRM page and the file exists', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(/<header[\s\S]*href="crm\.html"[\s\S]*<\/header>/.test(html));
  assert.ok(fs.existsSync(path.join(ROOT, 'crm.html')));
});
