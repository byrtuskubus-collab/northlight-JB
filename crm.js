(function (root) {
  'use strict';

  // Small CRM demo: leads, accounts, contacts, opportunities and support cases.
  // Fake data only. Everything is stored in this browser's localStorage.

  var STORAGE_KEY = 'northlight-crm-v1';
  var STAGES = ['Lead', 'Qualified', 'Quote', 'Won', 'Lost'];
  var CLOSED_STAGES = ['Won', 'Lost'];
  var SOURCES = ['Website', 'Referral', 'Trade show', 'Other'];
  var PRIORITIES = ['High', 'Medium', 'Low'];
  var DEFAULT_DUE_HOURS = { High: 4, Medium: 24, Low: 72 };
  var CASE_STATUSES = ['Open', 'Resolved'];
  var CONVERT_STAGE = 'Qualified';
  var HOUR = 60 * 60 * 1000;
  var DAY = 24 * HOUR;
  var MAX_AMOUNT = 1000000000;

  // ---------------------------------------------------------------- helpers

  function collapse(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  function isEmail(s) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
  }

  function lower(s) {
    return String(s).toLowerCase();
  }

  // "1 234,50" or "1234.5" -> 1234.5, or null when it is not a usable amount.
  function parseAmount(v) {
    var s = collapse(v).replace(/\s/g, '').replace(',', '.');
    if (s === '' || !/^\d+(\.\d+)?$/.test(s)) return null;
    var n = Number(s);
    if (!isFinite(n) || n > MAX_AMOUNT) return null;
    return Math.round(n * 100) / 100;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ms -> "YYYY-MM-DDTHH:mm" in local time (the format of <input type="datetime-local">).
  function toLocalInput(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // "YYYY-MM-DDTHH:mm" (local time) -> ms, or null for anything that is not a real date and time.
  function parseLocal(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), h = Number(m[4]), mi = Number(m[5]);
    var date = new Date(y, mo - 1, d, h, mi, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d || date.getHours() !== h || date.getMinutes() !== mi) return null;
    return date.getTime();
  }

  function defaultDue(priority, now) {
    return toLocalInput(now + (DEFAULT_DUE_HOURS[priority] || 24) * HOUR);
  }

  // ---------------------------------------------------------------- state

  function seedState(now) {
    return {
      seq: { L: 3, A: 0, C: 0, O: 0, S: 1 },
      leads: [
        { id: 'L1', name: 'Ivana Fiala', company: 'Sunrise Bakery', email: 'ivana.fiala@example.com', source: 'Website', status: 'New', createdAt: now - 1 * DAY },
        { id: 'L2', name: 'Marek Dvorak', company: 'Blue Harbour Hotel', email: 'marek.dvorak@example.com', source: 'Referral', status: 'New', createdAt: now - 2 * DAY },
        { id: 'L3', name: 'Petra Kral', company: 'Greenleaf Clinic', email: 'petra.kral@example.com', source: 'Trade show', status: 'New', createdAt: now - 3 * DAY }
      ],
      accounts: [],
      contacts: [],
      opportunities: [],
      cases: [
        { id: 'S1', subject: 'Print shop cannot open the logo files', requester: 'Tomas Fake', accountId: null, priority: 'High', status: 'Open', createdAt: now - 1 * HOUR, dueAt: now + 3 * HOUR, resolvedAt: null }
      ]
    };
  }

  function save(storage, state) {
    try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* storage may be unavailable */ }
  }

  function validShape(s) {
    return !!s && ['leads', 'accounts', 'contacts', 'opportunities', 'cases'].every(function (k) { return Array.isArray(s[k]); }) &&
      !!s.seq && typeof s.seq === 'object';
  }

  function loadState(storage, now) {
    try {
      var raw = storage.getItem(STORAGE_KEY);
      if (raw !== null) {
        var s = JSON.parse(raw);
        if (validShape(s)) return s;
      }
    } catch (e) { /* fall through to seed */ }
    var fresh = seedState(now);
    save(storage, fresh);
    return fresh;
  }

  function nextId(state, prefix) {
    state.seq[prefix] = (Number(state.seq[prefix]) || 0) + 1;
    return prefix + state.seq[prefix];
  }

  function find(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function fail(errors) { return { ok: false, errors: errors }; }

  // ---------------------------------------------------------------- leads

  function addLead(state, data, now) {
    var errors = {};
    var name = collapse(data && data.name);
    var company = collapse(data && data.company);
    var email = collapse(data && data.email);
    var source = String((data && data.source) || '');

    if (!name) errors.name = 'Enter the lead\'s name.';
    else if (name.length > 60) errors.name = 'Name must be 60 characters or fewer (you wrote ' + name.length + ').';
    if (!company) errors.company = 'Enter the company name.';
    else if (company.length > 60) errors.company = 'Company must be 60 characters or fewer (you wrote ' + company.length + ').';
    if (!email) errors.email = 'Enter an email address.';
    else if (!isEmail(email)) errors.email = 'Enter an email address like name@example.com.';
    else if (email.length > 60) errors.email = 'Email must be 60 characters or fewer (you wrote ' + email.length + ').';
    if (SOURCES.indexOf(source) === -1) errors.source = 'Choose where the lead came from.';
    if (Object.keys(errors).length) return fail(errors);

    var lead = { id: nextId(state, 'L'), name: name, company: company, email: email, source: source, status: 'New', createdAt: now };
    state.leads.push(lead);
    return { ok: true, lead: lead };
  }

  // Convert: one lead becomes an account, a contact and an opportunity.
  // Everything is checked first, so a failed conversion changes nothing.
  function convertLead(state, leadId, data, now) {
    var lead = find(state.leads, leadId);
    if (!lead) return fail({ _: 'That lead no longer exists.' });
    if (lead.status === 'Converted') return fail({ _: 'This lead was already converted.' });

    var errors = {};
    var oppName = collapse(data && data.oppName) || (lead.company + ' project');
    if (oppName.length > 80) errors.oppName = 'Opportunity name must be 80 characters or fewer (you wrote ' + oppName.length + ').';
    var amount = parseAmount(data && data.amount);
    if (amount === null) errors.amount = collapse(data && data.amount) === '' ? 'Enter an amount (use 0 if it is not known yet).' : 'Enter the amount as a number, for example 12000.';
    if (Object.keys(errors).length) return fail(errors);

    var account = null;
    for (var i = 0; i < state.accounts.length; i++) {
      if (lower(state.accounts[i].name) === lower(lead.company)) { account = state.accounts[i]; break; }
    }
    var reusedAccount = !!account;
    if (!account) {
      account = { id: nextId(state, 'A'), name: lead.company, createdAt: now, fromLeadId: lead.id };
      state.accounts.push(account);
    }

    var contact = null;
    for (var j = 0; j < state.contacts.length; j++) {
      var c = state.contacts[j];
      if (c.accountId === account.id && lower(c.email) === lower(lead.email)) { contact = c; break; }
    }
    var reusedContact = !!contact;
    if (!contact) {
      contact = { id: nextId(state, 'C'), accountId: account.id, name: lead.name, email: lead.email, createdAt: now, fromLeadId: lead.id };
      state.contacts.push(contact);
    }

    var opportunity = {
      id: nextId(state, 'O'), accountId: account.id, contactId: contact.id, name: oppName, amount: amount,
      stage: CONVERT_STAGE, createdAt: now, closedAt: null, fromLeadId: lead.id
    };
    state.opportunities.push(opportunity);

    lead.status = 'Converted';
    lead.convertedAt = now;
    lead.accountId = account.id;
    lead.contactId = contact.id;
    lead.opportunityId = opportunity.id;

    return { ok: true, account: account, contact: contact, opportunity: opportunity, reusedAccount: reusedAccount, reusedContact: reusedContact };
  }

  // ---------------------------------------------------------------- opportunities

  function addOpportunity(state, data, now) {
    var errors = {};
    var account = find(state.accounts, String((data && data.accountId) || ''));
    var name = collapse(data && data.name);
    var amount = parseAmount(data && data.amount);
    var stage = String((data && data.stage) || '');

    if (!account) errors.accountId = state.accounts.length ? 'Choose an account.' : 'There is no account yet. Convert a lead first.';
    if (!name) errors.name = 'Enter a name for the opportunity.';
    else if (name.length > 80) errors.name = 'Name must be 80 characters or fewer (you wrote ' + name.length + ').';
    if (amount === null) errors.amount = collapse(data && data.amount) === '' ? 'Enter an amount (use 0 if it is not known yet).' : 'Enter the amount as a number, for example 12000.';
    if (STAGES.indexOf(stage) === -1) errors.stage = 'Choose a stage.';
    if (Object.keys(errors).length) return fail(errors);

    var opp = {
      id: nextId(state, 'O'), accountId: account.id, contactId: null, name: name, amount: amount, stage: stage,
      createdAt: now, closedAt: CLOSED_STAGES.indexOf(stage) > -1 ? now : null, fromLeadId: null
    };
    state.opportunities.push(opp);
    return { ok: true, opportunity: opp };
  }

  function setStage(state, oppId, stage, now) {
    var opp = find(state.opportunities, oppId);
    if (!opp) return fail({ _: 'That opportunity no longer exists.' });
    if (STAGES.indexOf(stage) === -1) return fail({ stage: 'Choose a stage.' });
    opp.stage = stage;
    opp.closedAt = CLOSED_STAGES.indexOf(stage) > -1 ? now : null;
    return { ok: true, opportunity: opp };
  }

  function stageSummary(state) {
    return STAGES.map(function (stage) {
      var list = state.opportunities.filter(function (o) { return o.stage === stage; });
      return { stage: stage, count: list.length, amount: list.reduce(function (sum, o) { return sum + o.amount; }, 0) };
    });
  }

  // Geometry for the bar chart, so it can be tested without a browser.
  function chartGeometry(summary, opts) {
    var width = (opts && opts.width) || 480;
    var height = (opts && opts.height) || 260;
    var m = { left: 36, right: 12, top: 28, bottom: 44 };
    var plot = { x: m.left, y: m.top, w: width - m.left - m.right, h: height - m.top - m.bottom };
    var maxCount = Math.max.apply(null, summary.map(function (s) { return s.count; }).concat([1]));
    var step = maxCount <= 5 ? 1 : Math.ceil(maxCount / 5);
    var yMax = Math.ceil(maxCount / step) * step;
    var slot = plot.w / summary.length;
    var barW = slot * 0.6;
    var bars = summary.map(function (s, i) {
      var h = (s.count / yMax) * plot.h;
      return { stage: s.stage, count: s.count, amount: s.amount, x: plot.x + i * slot + (slot - barW) / 2, width: barW, height: h, y: plot.y + plot.h - h, labelX: plot.x + i * slot + slot / 2 };
    });
    var ticks = [];
    for (var v = 0; v <= yMax; v += step) ticks.push({ value: v, y: plot.y + plot.h - (v / yMax) * plot.h });
    return { width: width, height: height, plot: plot, yMax: yMax, bars: bars, ticks: ticks };
  }

  // ---------------------------------------------------------------- cases

  function addCase(state, data, now) {
    var errors = {};
    var subject = collapse(data && data.subject);
    var requester = collapse(data && data.requester);
    var accountId = String((data && data.accountId) || '');
    var priority = String((data && data.priority) || '');
    var dueRaw = collapse(data && data.due);
    var dueAt = null;

    if (!subject) errors.subject = 'Describe the problem in a few words.';
    else if (subject.length < 5) errors.subject = 'Subject must be at least 5 characters (you wrote ' + subject.length + ').';
    else if (subject.length > 100) errors.subject = 'Subject must be 100 characters or fewer (you wrote ' + subject.length + ').';
    if (!requester) errors.requester = 'Enter who reported the problem.';
    else if (requester.length > 60) errors.requester = 'Requester must be 60 characters or fewer (you wrote ' + requester.length + ').';
    if (accountId && !find(state.accounts, accountId)) errors.accountId = 'That account does not exist. Choose another or leave it empty.';
    if (PRIORITIES.indexOf(priority) === -1) errors.priority = 'Choose a priority.';
    if (!dueRaw) errors.due = 'Choose a due date and time.';
    else {
      dueAt = parseLocal(dueRaw);
      if (dueAt === null) errors.due = 'Enter a valid due date and time.';
      else if (dueAt <= now) errors.due = 'Choose a due time in the future.';
    }
    if (Object.keys(errors).length) return fail(errors);

    var c = {
      id: nextId(state, 'S'), subject: subject, requester: requester, accountId: accountId || null, priority: priority,
      status: 'Open', createdAt: now, dueAt: dueAt, resolvedAt: null
    };
    state.cases.push(c);
    return { ok: true, caseRecord: c };
  }

  function setCaseStatus(state, id, status, now) {
    var c = find(state.cases, id);
    if (!c) return fail({ _: 'That case no longer exists.' });
    if (CASE_STATUSES.indexOf(status) === -1) return fail({ _: 'Unknown status.' });
    c.status = status;
    c.resolvedAt = status === 'Resolved' ? now : null;
    return { ok: true, caseRecord: c };
  }

  function isOverdue(c, now) {
    return c.status === 'Open' && now > c.dueAt;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY, STAGES: STAGES, SOURCES: SOURCES, PRIORITIES: PRIORITIES, CONVERT_STAGE: CONVERT_STAGE,
    parseAmount: parseAmount, parseLocal: parseLocal, toLocalInput: toLocalInput, defaultDue: defaultDue,
    seedState: seedState, loadState: loadState, save: save, find: find,
    addLead: addLead, convertLead: convertLead, addOpportunity: addOpportunity, setStage: setStage,
    stageSummary: stageSummary, chartGeometry: chartGeometry,
    addCase: addCase, setCaseStatus: setCaseStatus, isOverdue: isOverdue
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }
  root.Crm = api;

  // Other pages (index.html) load this file only for the model; draw the CRM page only on crm.html.
  if (typeof document === 'undefined' || !document.getElementById('chart')) return;

  // ---------------------------------------------------------------- user interface

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var STAGE_COLORS = { Lead: '#5b6f99', Qualified: '#2b59c3', Quote: '#b45f00', Won: '#1e6b2a', Lost: '#b3261e' };
  var TABS = ['leads', 'accounts', 'contacts', 'opportunities', 'cases'];

  var state = null;
  var ui = { tab: 'leads', convertId: null };

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function svg(tag, attrs, text) {
    var n = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function money(n) {
    return Number(n).toLocaleString('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  }

  function fmt(ms) {
    return new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  }

  function persist() { save(root.localStorage, state); }

  function table(headers, rows, emptyText) {
    var wrap = el('div', 'tablewrap');
    if (!rows.length) { wrap.appendChild(el('p', 'empty', emptyText)); return wrap; }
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
    wrap.appendChild(t);
    return wrap;
  }

  function showErrors(listId, errors) {
    var ul = $(listId);
    ul.textContent = '';
    var keys = Object.keys(errors || {});
    keys.forEach(function (k) { ul.appendChild(el('li', '', errors[k])); });
    ul.hidden = keys.length === 0;
  }

  function accountName(id) {
    var a = id ? find(state.accounts, id) : null;
    return a ? a.name : '';
  }

  // ---- chart

  function renderChart() {
    var summary = stageSummary(state);
    var g = chartGeometry(summary, { width: 480, height: 260 });
    var total = summary.reduce(function (s, x) { return s + x.count; }, 0);

    var chart = $('chart');
    chart.textContent = '';
    chart.setAttribute('viewBox', '0 0 ' + g.width + ' ' + g.height);
    chart.appendChild(svg('title', { id: 'chart-title' }, 'Opportunities by stage'));
    chart.appendChild(svg('desc', { id: 'chart-desc' }, total + ' opportunities: ' + summary.map(function (s) { return s.stage + ' ' + s.count; }).join(', ') + '.'));

    g.ticks.forEach(function (t) {
      chart.appendChild(svg('line', { x1: g.plot.x, x2: g.plot.x + g.plot.w, y1: t.y, y2: t.y, stroke: t.value === 0 ? '#5b6475' : '#d9dee7', 'stroke-width': t.value === 0 ? 2 : 1 }));
      chart.appendChild(svg('text', { x: g.plot.x - 8, y: t.y + 5, 'text-anchor': 'end', 'font-size': 14, fill: '#4a5365' }, String(t.value)));
    });

    g.bars.forEach(function (b) {
      var bar = svg('rect', { x: b.x, y: b.y, width: b.width, height: b.height, fill: STAGE_COLORS[b.stage], rx: 3, 'data-stage': b.stage, 'data-count': b.count });
      bar.appendChild(svg('title', {}, b.stage + ': ' + b.count + (b.count === 1 ? ' opportunity, ' : ' opportunities, ') + money(b.amount)));
      chart.appendChild(bar);
      chart.appendChild(svg('text', { x: b.labelX, y: b.y - 6, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 700, fill: '#1a1f2b' }, String(b.count)));
      chart.appendChild(svg('text', { x: b.labelX, y: g.plot.y + g.plot.h + 22, 'text-anchor': 'middle', 'font-size': 14, fill: '#1a1f2b' }, b.stage));
    });

    // Text version of the same numbers (for screen readers and for exact values).
    var box = $('chart-table');
    box.textContent = '';
    box.appendChild(table(['Stage', 'Opportunities', 'Value'], summary.map(function (s) { return [s.stage, String(s.count), money(s.amount)]; }), ''));
  }

  // ---- tables

  function renderLeads() {
    var rows = state.leads.slice().sort(function (a, b) { return b.createdAt - a.createdAt; }).map(function (l) {
      var action;
      if (l.status === 'Converted') {
        action = document.createTextNode('Converted to ' + accountName(l.accountId));
      } else {
        action = el('button', 'small-btn', 'Convert');
        action.type = 'button';
        action.setAttribute('aria-label', 'Convert lead ' + l.name);
        action.addEventListener('click', function () { openConvert(l.id); });
      }
      return [l.name, l.company, l.email, l.source, l.status, action];
    });
    var box = $('leads-table');
    box.textContent = '';
    box.appendChild(table(['Name', 'Company', 'Email', 'Source', 'Status', ''], rows, 'No leads yet.'));
  }

  function renderAccounts() {
    var rows = state.accounts.map(function (a) {
      var contacts = state.contacts.filter(function (c) { return c.accountId === a.id; }).length;
      var opps = state.opportunities.filter(function (o) { return o.accountId === a.id; });
      var open = opps.filter(function (o) { return o.stage !== 'Won' && o.stage !== 'Lost'; });
      return [a.id, a.name, String(contacts), String(opps.length), money(open.reduce(function (s, o) { return s + o.amount; }, 0)), fmt(a.createdAt)];
    });
    var box = $('accounts-table');
    box.textContent = '';
    box.appendChild(table(['ID', 'Account', 'Contacts', 'Opportunities', 'Open value', 'Created'], rows, 'No accounts yet. Convert a lead to create one.'));
  }

  function renderContacts() {
    var rows = state.contacts.map(function (c) { return [c.id, c.name, c.email, accountName(c.accountId), fmt(c.createdAt)]; });
    var box = $('contacts-table');
    box.textContent = '';
    box.appendChild(table(['ID', 'Name', 'Email', 'Account', 'Created'], rows, 'No contacts yet. Convert a lead to create one.'));
  }

  function renderOpportunities() {
    var rows = state.opportunities.map(function (o) {
      var select = el('select');
      select.setAttribute('aria-label', 'Stage of ' + o.name);
      STAGES.forEach(function (s) {
        var opt = el('option', '', s);
        opt.value = s;
        if (s === o.stage) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', function () {
        setStage(state, o.id, select.value, Date.now());
        persist();
        render();
      });
      return [o.id, o.name, accountName(o.accountId), money(o.amount), select, o.closedAt ? fmt(o.closedAt) : ''];
    });
    var box = $('opportunities-table');
    box.textContent = '';
    box.appendChild(table(['ID', 'Opportunity', 'Account', 'Amount', 'Stage', 'Closed'], rows, 'No opportunities yet.'));
    fillAccountSelect($('o-account'), false);
  }

  function renderCases() {
    var now = Date.now();
    var order = { High: 0, Medium: 1, Low: 2 };
    var rows = state.cases.slice().sort(function (a, b) {
      var ra = a.status === 'Resolved' ? 1 : 0, rb = b.status === 'Resolved' ? 1 : 0;
      if (ra !== rb) return ra - rb;
      if (a.priority !== b.priority) return order[a.priority] - order[b.priority];
      return a.dueAt - b.dueAt;
    }).map(function (c) {
      var due = el('span', '', fmt(c.dueAt));
      if (isOverdue(c, now)) {
        due.appendChild(document.createTextNode(' '));
        due.appendChild(el('span', 'badge overdue', 'Overdue'));
      }
      var btn = el('button', 'small-btn', c.status === 'Open' ? 'Resolve' : 'Reopen');
      btn.type = 'button';
      btn.setAttribute('aria-label', (c.status === 'Open' ? 'Resolve case ' : 'Reopen case ') + c.id);
      btn.addEventListener('click', function () {
        setCaseStatus(state, c.id, c.status === 'Open' ? 'Resolved' : 'Open', Date.now());
        persist();
        render();
      });
      return [c.id, c.subject, c.requester, accountName(c.accountId) || '-', el('span', 'badge prio-' + c.priority.toLowerCase(), c.priority), due, c.status, btn];
    });
    var box = $('cases-table');
    box.textContent = '';
    box.appendChild(table(['ID', 'Subject', 'Requester', 'Account', 'Priority', 'Due', 'Status', ''], rows, 'No cases yet.'));
    fillAccountSelect($('s-account'), true);
  }

  // Refill an account <select>, keeping the current choice if it still exists.
  function fillAccountSelect(select, optional) {
    var prev = select.value;
    select.textContent = '';
    var first = el('option', '', optional ? 'No account' : (state.accounts.length ? 'Choose an account' : 'No accounts yet'));
    first.value = '';
    select.appendChild(first);
    state.accounts.forEach(function (a) {
      var o = el('option', '', a.name);
      o.value = a.id;
      select.appendChild(o);
    });
    if (prev && find(state.accounts, prev)) select.value = prev;
  }

  function render() {
    TABS.forEach(function (t) {
      $('tab-' + t).hidden = ui.tab !== t;
      $('tabbtn-' + t).setAttribute('aria-pressed', String(ui.tab === t));
    });
    $('count-leads').textContent = String(state.leads.filter(function (l) { return l.status === 'New'; }).length);
    $('count-accounts').textContent = String(state.accounts.length);
    $('count-contacts').textContent = String(state.contacts.length);
    $('count-opportunities').textContent = String(state.opportunities.length);
    $('count-cases').textContent = String(state.cases.filter(function (c) { return c.status === 'Open'; }).length);
    renderChart();
    renderLeads();
    renderAccounts();
    renderContacts();
    renderOpportunities();
    renderCases();
  }

  // ---- convert panel

  function openConvert(leadId) {
    var lead = find(state.leads, leadId);
    if (!lead || lead.status !== 'New') return;
    ui.convertId = leadId;
    $('convert-title').textContent = 'Convert ' + lead.name + ' (' + lead.company + ')';
    $('c-opp-name').value = lead.company + ' project';
    $('c-amount').value = '';
    showErrors('convert-errors', {});
    $('convert-result').hidden = true;
    $('convert-panel').hidden = false;
    $('c-amount').focus();
  }

  function closeConvert() {
    ui.convertId = null;
    $('convert-panel').hidden = true;
  }

  function init() {
    state = loadState(root.localStorage, Date.now());

    TABS.forEach(function (t) {
      $('tabbtn-' + t).addEventListener('click', function () { ui.tab = t; render(); });
    });

    $('lead-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var r = addLead(state, { name: $('l-name').value, company: $('l-company').value, email: $('l-email').value, source: $('l-source').value }, Date.now());
      showErrors('lead-errors', r.ok ? {} : r.errors);
      if (!r.ok) return;
      persist();
      $('lead-form').reset();
      render();
    });

    $('convert-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var lead = ui.convertId ? find(state.leads, ui.convertId) : null;
      var r = convertLead(state, ui.convertId, { oppName: $('c-opp-name').value, amount: $('c-amount').value }, Date.now());
      showErrors('convert-errors', r.ok ? {} : r.errors);
      if (!r.ok) return;
      persist();
      var msg = (lead ? lead.name : 'The lead') + ' was converted: ' + (r.reusedAccount ? 'added to the existing account ' : 'new account ') + r.account.name + ', ' +
        (r.reusedContact ? 'existing contact ' : 'new contact ') + r.contact.name + ', new opportunity ' + r.opportunity.name + ' (' + r.opportunity.stage + ').';
      closeConvert();
      $('convert-result').textContent = msg;
      $('convert-result').hidden = false;
      render();
    });

    $('convert-cancel').addEventListener('click', closeConvert);

    $('opp-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var r = addOpportunity(state, { accountId: $('o-account').value, name: $('o-name').value, amount: $('o-amount').value, stage: $('o-stage').value }, Date.now());
      showErrors('opp-errors', r.ok ? {} : r.errors);
      if (!r.ok) return;
      persist();
      $('o-name').value = '';
      $('o-amount').value = '';
      render();
    });

    var dueTouched = false;
    function setDefaultDue() { $('s-due').value = defaultDue($('s-priority').value, Date.now()); }
    $('s-due').addEventListener('input', function () { dueTouched = true; });
    $('s-priority').addEventListener('change', function () { if (!dueTouched) setDefaultDue(); });
    $('case-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var r = addCase(state, { subject: $('s-subject').value, requester: $('s-requester').value, accountId: $('s-account').value, priority: $('s-priority').value, due: $('s-due').value }, Date.now());
      showErrors('case-errors', r.ok ? {} : r.errors);
      if (!r.ok) return;
      persist();
      $('case-form').reset();
      dueTouched = false;
      setDefaultDue();
      render();
    });

    $('reset').addEventListener('click', function () {
      if (!root.confirm('Replace all CRM data with the original demo data?')) return;
      try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      state = loadState(root.localStorage, Date.now());
      closeConvert();
      $('convert-result').hidden = true;
      ui.tab = 'leads';
      render();
    });

    // Records can be added from another tab (the automation rules add leads): reload them.
    root.addEventListener('storage', function (e) {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      state = loadState(root.localStorage, Date.now());
      render();
    });

    setDefaultDue();
    render();
    // Keep the Overdue labels current.
    setInterval(renderCases, 60 * 1000);
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : window);
