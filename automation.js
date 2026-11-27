(function (root) {
  'use strict';

  // Tiny rules engine for the Northlight demo.
  // Rules live in rules.json. They are plain data: only the conditions and actions listed
  // below exist, and nothing from rules.json is ever run as code.
  // NOTHING IS REALLY SENT: the "outbox" is just a list in localStorage.

  var isNode = typeof module !== 'undefined' && module.exports;

  var OUTBOX_KEY = 'northlight-outbox-v1';
  var LOG_KEY = 'northlight-automation-log-v1';
  var MAX_ITEMS = 200;
  var OUTBOX_STATUS = 'Not sent (demo)';

  var TRIGGERS = ['contact_form_sent'];
  var CONDITION_FIELDS = ['name', 'email', 'company', 'topic', 'topicLabel', 'message'];
  var CONDITION_OPS = ['contains_word', 'contains', 'equals'];
  var PRIORITIES = ['P1', 'P2', 'P3'];
  // Required settings for each action type.
  var ACTION_PARAMS = {
    create_lead: [],
    create_ticket: [],
    set_ticket_priority: ['priority'],
    add_outbox_alert: ['to', 'subject', 'body']
  };

  // A copy of rules.json for when the file cannot be fetched (browsers block fetch on file:// pages).
  // A test checks that it is identical to rules.json.
  var BUILTIN_RULES = {
    version: 1,
    description: 'Automation rules for the Northlight demo. Rules run in order. Nothing is really sent.',
    rules: [
      {
        id: 'R1', name: 'Website enquiry creates a CRM lead', enabled: true, trigger: 'contact_form_sent', conditions: [],
        actions: [{ type: 'create_lead', source: 'Website' }]
      },
      {
        id: 'R2', name: 'Website enquiry creates a help desk ticket', enabled: true, trigger: 'contact_form_sent', conditions: [],
        actions: [{ type: 'create_ticket' }]
      },
      {
        id: 'R3', name: 'Urgent message sets the ticket to P1', enabled: true, trigger: 'contact_form_sent',
        conditions: [{ field: 'message', op: 'contains_word', value: 'urgent' }],
        actions: [{ type: 'set_ticket_priority', priority: 'P1' }]
      },
      {
        id: 'R4', name: 'Urgent message queues an alert', enabled: true, trigger: 'contact_form_sent',
        conditions: [{ field: 'message', op: 'contains_word', value: 'urgent' }],
        actions: [{
          type: 'add_outbox_alert', to: 'oncall@example.com',
          subject: 'URGENT website enquiry from {name}',
          body: '{name} <{email}> wrote: {message} (ticket {ticketId}, priority {priority})'
        }]
      }
    ]
  };

  function getCrm() { return isNode ? require('./crm.js') : root.Crm; }
  function getContact() { return isNode ? require('./contact.js') : root.Contact; }

  // ---------------------------------------------------------------- rules: checking

  // Returns a list of problems. An empty list means the rules are usable.
  function validateRules(data) {
    var problems = [];
    if (!data || typeof data !== 'object') return ['rules.json is not an object.'];
    if (data.version !== 1) problems.push('version must be 1.');
    if (!Array.isArray(data.rules)) return problems.concat(['"rules" must be a list.']);
    var seen = {};
    data.rules.forEach(function (rule, i) {
      var where = 'Rule ' + (i + 1) + (rule && rule.id ? ' (' + rule.id + ')' : '');
      if (!rule || typeof rule !== 'object') { problems.push(where + ' is not an object.'); return; }
      if (typeof rule.id !== 'string' || !rule.id) problems.push(where + ' needs an id.');
      else if (seen[rule.id]) problems.push(where + ': duplicate id.');
      else seen[rule.id] = true;
      if (typeof rule.name !== 'string' || !rule.name) problems.push(where + ' needs a name.');
      if (rule.enabled !== undefined && typeof rule.enabled !== 'boolean') problems.push(where + ': enabled must be true or false.');
      if (TRIGGERS.indexOf(rule.trigger) === -1) problems.push(where + ': unknown trigger "' + rule.trigger + '".');
      (rule.conditions === undefined ? [] : Array.isArray(rule.conditions) ? rule.conditions : (problems.push(where + ': conditions must be a list.'), [])).forEach(function (c) {
        if (!c || CONDITION_FIELDS.indexOf(c.field) === -1) problems.push(where + ': unknown condition field "' + (c && c.field) + '".');
        else if (CONDITION_OPS.indexOf(c.op) === -1) problems.push(where + ': unknown condition operator "' + c.op + '".');
        else if (typeof c.value !== 'string' || !c.value) problems.push(where + ': a condition needs a value.');
      });
      if (!Array.isArray(rule.actions) || !rule.actions.length) { problems.push(where + ' needs at least one action.'); return; }
      rule.actions.forEach(function (a) {
        if (!a || !ACTION_PARAMS.hasOwnProperty(a.type)) { problems.push(where + ': unknown action "' + (a && a.type) + '".'); return; }
        ACTION_PARAMS[a.type].forEach(function (p) {
          if (typeof a[p] !== 'string' || !a[p]) problems.push(where + ': action ' + a.type + ' needs "' + p + '".');
        });
        if (a.type === 'set_ticket_priority' && PRIORITIES.indexOf(a.priority) === -1) problems.push(where + ': priority must be P1, P2 or P3.');
      });
    });
    return problems;
  }

  // Loads rules.json with the given fetch function; falls back to the built-in copy.
  // Returns { rules, source } where source says where the rules came from.
  async function loadRules(fetchFn) {
    var builtin = BUILTIN_RULES.rules;
    if (!fetchFn) return { rules: builtin, source: 'built-in copy (fetch is not available)' };
    try {
      var res = await fetchFn('rules.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      var problems = validateRules(data);
      if (problems.length) return { rules: builtin, source: 'built-in copy (rules.json is not valid: ' + problems[0] + ')' };
      return { rules: data.rules, source: 'rules.json' };
    } catch (e) {
      return { rules: builtin, source: 'built-in copy (rules.json could not be loaded)' };
    }
  }

  // ---------------------------------------------------------------- conditions

  function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function fieldValues(payload) {
    var Contact = getContact();
    return {
      name: payload.name, email: payload.email, company: payload.company || '', topic: payload.topic,
      topicLabel: Contact.TOPICS[payload.topic] || payload.topic, message: payload.message
    };
  }

  // contains_word matches the whole word only ("urgent" matches "URGENT!" but not "urgently").
  function conditionMet(cond, values) {
    var have = String(values[cond.field] == null ? '' : values[cond.field]).toLowerCase();
    var want = String(cond.value).toLowerCase();
    if (cond.op === 'equals') return have === want;
    if (cond.op === 'contains') return have.indexOf(want) !== -1;
    return new RegExp('(^|[^\\p{L}\\p{N}_])' + escapeRegExp(want) + '($|[^\\p{L}\\p{N}_])', 'u').test(have);
  }

  // ---------------------------------------------------------------- storage lists

  function readList(storage, key) {
    try {
      var raw = storage.getItem(key);
      if (raw === null) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  // Newest first. Throws if storage cannot be written.
  function pushItem(storage, key, item) {
    var list = readList(storage, key);
    var n = list.reduce(function (m, x) { return Math.max(m, Number(x && x.n) || 0); }, 0) + 1;
    item.n = n;
    list.unshift(item);
    if (list.length > MAX_ITEMS) list.length = MAX_ITEMS;
    storage.setItem(key, JSON.stringify(list));
    return item;
  }

  function fillTemplate(text, vars) {
    return String(text).replace(/\{(\w+)\}/g, function (m, key) {
      return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : m;
    });
  }

  // ---------------------------------------------------------------- actions

  // Each action returns a short sentence for the log, and throws if it cannot do its job.
  var ACTIONS = {
    create_lead: function (a, ctx) {
      var Crm = getCrm();
      var p = ctx.payload;
      var state = Crm.loadState(ctx.storage, ctx.now);
      // No company given: the lead is filed under the person's own name.
      var r = Crm.addLead(state, { name: p.name, company: p.company || p.name, email: p.email, source: a.source || 'Website' }, ctx.now);
      if (!r.ok) throw new Error(Object.keys(r.errors).map(function (k) { return r.errors[k]; }).join(' '));
      ctx.storage.setItem(Crm.STORAGE_KEY, JSON.stringify(state));
      ctx.lead = r.lead;
      return 'Created CRM lead ' + r.lead.id + ' (' + r.lead.name + ', ' + r.lead.company + ')';
    },

    create_ticket: function (a, ctx) {
      var ticket = getContact().createTicket(ctx.storage, ctx.payload, ctx.now);
      ctx.ticket = ticket;
      return 'Created help desk ticket #' + ticket.id + ' (' + ticket.priority + ')';
    },

    set_ticket_priority: function (a, ctx) {
      if (!ctx.ticket) throw new Error('no ticket was created earlier in this run');
      var r = getContact().setTicketPriority(ctx.storage, ctx.ticket.id, a.priority);
      ctx.ticket = r.ticket;
      return 'Set ticket #' + r.ticket.id + ' to ' + a.priority + ' (was ' + r.before + ')';
    },

    add_outbox_alert: function (a, ctx) {
      var v = fieldValues(ctx.payload);
      var vars = {
        name: v.name, email: v.email, company: v.company, topic: v.topicLabel, message: v.message,
        ticketId: ctx.ticket ? '#' + ctx.ticket.id : '(none)',
        leadId: ctx.lead ? ctx.lead.id : '(none)',
        priority: ctx.ticket ? ctx.ticket.priority : '(none)'
      };
      var item = pushItem(ctx.storage, OUTBOX_KEY, {
        at: ctx.now, to: a.to, subject: fillTemplate(a.subject, vars), body: fillTemplate(a.body, vars),
        status: OUTBOX_STATUS, ruleId: ctx.rule.id, ticketId: ctx.ticket ? ctx.ticket.id : null, leadId: ctx.lead ? ctx.lead.id : null
      });
      ctx.alerts.push(item);
      return 'Queued an alert to ' + a.to + ' (nothing was sent)';
    }
  };

  // ---------------------------------------------------------------- running rules

  // opts: { rules, storage, payload, now, source, trigger }
  // Runs every enabled rule for the trigger whose conditions match, in order.
  // Writes one log line per rule that ran. A failing rule is logged and the next rule still runs.
  function runRules(opts) {
    var trigger = opts.trigger || 'contact_form_sent';
    var ctx = { storage: opts.storage, now: opts.now, payload: opts.payload, lead: null, ticket: null, alerts: [], rule: null };
    var values = fieldValues(opts.payload);
    var logs = [];
    var errors = 0;

    opts.rules.forEach(function (rule) {
      if (rule.enabled === false || rule.trigger !== trigger) return;
      if (!(rule.conditions || []).every(function (c) { return conditionMet(c, values); })) return;

      ctx.rule = rule;
      var details = [];
      var result = 'ok';
      for (var i = 0; i < rule.actions.length; i++) {
        try {
          details.push(ACTIONS[rule.actions[i].type](rule.actions[i], ctx));
        } catch (e) {
          result = 'error';
          errors++;
          details.push('Failed at ' + rule.actions[i].type + ': ' + (e && e.message ? e.message : 'unknown error'));
          break;
        }
      }

      var entry = { at: opts.now, ruleId: rule.id, ruleName: rule.name, trigger: trigger, result: result, detail: details.join('; '), source: opts.source || '' };
      try { pushItem(opts.storage, LOG_KEY, entry); } catch (e) { /* the log itself could not be saved */ }
      logs.push(entry);
    });

    return { lead: ctx.lead, ticket: ctx.ticket, alerts: ctx.alerts, logs: logs, errors: errors };
  }

  // Used by the website form: loads the rules once, then runs them for a validated form.
  var rulesPromise = null;
  function getRules() {
    if (!rulesPromise) rulesPromise = loadRules(typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
    return rulesPromise;
  }

  async function runContactForm(storage, clean, now) {
    var loaded = await getRules();
    return runRules({ rules: loaded.rules, source: loaded.source, storage: storage, payload: clean, now: now, trigger: 'contact_form_sent' });
  }

  // ---------------------------------------------------------------- describing rules (for the page)

  function describeCondition(c) {
    var what = { name: 'the name', email: 'the email', company: 'the company', topic: 'the topic', topicLabel: 'the topic', message: 'the message' }[c.field] || c.field;
    if (c.op === 'equals') return what + ' is "' + c.value + '"';
    if (c.op === 'contains') return what + ' contains "' + c.value + '"';
    return what + ' contains the word "' + c.value + '"';
  }

  function describeAction(a) {
    if (a.type === 'create_lead') return 'Create a CRM lead (source ' + (a.source || 'Website') + ')';
    if (a.type === 'create_ticket') return 'Create a help desk ticket';
    if (a.type === 'set_ticket_priority') return 'Set the ticket to ' + a.priority;
    if (a.type === 'add_outbox_alert') return 'Queue an alert to ' + a.to + ' (nothing is sent)';
    return a.type;
  }

  var api = {
    OUTBOX_KEY: OUTBOX_KEY, LOG_KEY: LOG_KEY, MAX_ITEMS: MAX_ITEMS, OUTBOX_STATUS: OUTBOX_STATUS, BUILTIN_RULES: BUILTIN_RULES,
    validateRules: validateRules, loadRules: loadRules, conditionMet: conditionMet, fieldValues: fieldValues,
    readList: readList, runRules: runRules, runContactForm: runContactForm,
    describeCondition: describeCondition, describeAction: describeAction
  };

  if (isNode) {
    module.exports = api;
    return;
  }
  root.Automation = api;

  // ---------------------------------------------------------------- user interface (automation.html only)

  if (typeof document === 'undefined' || !document.getElementById('outbox-table')) return;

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

  function renderLists() {
    var outbox = readList(root.localStorage, OUTBOX_KEY);
    var log = readList(root.localStorage, LOG_KEY);
    $('outbox-count').textContent = String(outbox.length);
    $('log-count').textContent = String(log.length);

    var ob = $('outbox-table');
    ob.textContent = '';
    ob.appendChild(table(['Queued', 'To', 'Subject', 'Message', 'Status'],
      outbox.map(function (m) { return [fmt(m.at), m.to, m.subject, m.body, el('span', 'badge pending', m.status)]; }),
      'The outbox is empty. Send the website form with the word "urgent" in the message to queue an alert.'));

    var lg = $('log-table');
    lg.textContent = '';
    lg.appendChild(table(['Time', 'Rule', 'Result', 'What happened', 'Rules from'],
      log.map(function (l) { return [fmt(l.at), l.ruleId + ': ' + l.ruleName, el('span', 'badge ' + (l.result === 'ok' ? 'ok' : 'err'), l.result === 'ok' ? 'Ran' : 'Error'), l.detail, l.source || '']; }),
      'The log is empty. It gets a line for every rule that runs.'));
  }

  async function renderRules() {
    var loaded = await loadRules(typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
    $('rules-source').textContent = 'Rules loaded from: ' + loaded.source;
    var rt = $('rules-table');
    rt.textContent = '';
    rt.appendChild(table(['Rule', 'When', 'Only if', 'Then', 'Enabled'], loaded.rules.map(function (r) {
      var conds = (r.conditions || []).map(describeCondition).join(' and ') || 'always';
      var acts = el('ul', 'plain');
      r.actions.forEach(function (a) { acts.appendChild(el('li', '', describeAction(a))); });
      return [r.id + ': ' + r.name, 'the website form is sent', conds, acts, r.enabled === false ? 'No' : 'Yes'];
    }), 'No rules.'));
  }

  function clearList(key, label) {
    if (!root.confirm('Clear the ' + label + '?')) return;
    try { root.localStorage.removeItem(key); } catch (e) { /* ignore */ }
    renderLists();
  }

  $('clear-outbox').addEventListener('click', function () { clearList(OUTBOX_KEY, 'outbox'); });
  $('clear-log').addEventListener('click', function () { clearList(LOG_KEY, 'log'); });
  // Update when the form is sent in another tab.
  root.addEventListener('storage', function (e) { if (e.key === null || e.key === OUTBOX_KEY || e.key === LOG_KEY) renderLists(); });

  renderLists();
  renderRules();
})(typeof globalThis !== 'undefined' ? globalThis : window);
