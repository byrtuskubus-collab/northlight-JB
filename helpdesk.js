(function () {
  'use strict';

  var STORAGE_KEY = 'northlight-helpdesk-tickets-v1';
  var HOUR = 60 * 60 * 1000;
  var LEVELS = { 1: 'Low', 2: 'Medium', 3: 'High' };
  var STATUSES = ['New', 'In progress', 'Resolved'];
  // Response target per priority, in hours.
  var TARGETS = { P1: 1, P2: 4, P3: 24 };

  // ---- Priority rules -------------------------------------------------
  // Impact and urgency are scored 1-3. Sum 5-6 = P1, 3-4 = P2, 2 = P3.
  function priorityFor(impact, urgency) {
    var sum = Number(impact) + Number(urgency);
    if (sum >= 5) return 'P1';
    if (sum >= 3) return 'P2';
    return 'P3';
  }

  function dueAt(ticket) {
    return ticket.createdAt + TARGETS[ticket.priority] * HOUR;
  }

  function isOverdue(ticket, now) {
    return ticket.status !== 'Resolved' && now > dueAt(ticket);
  }

  // ---- Storage --------------------------------------------------------
  function demoTickets() {
    var now = Date.now();
    function ago(hours) { return now - hours * HOUR; }
    var rows = [
      ['Alice Example', 'Studio Wi-Fi drops every few minutes.', 3, 3, 'In progress', ago(2.5)],
      ['Bob Sample', 'Cannot print to the second-floor printer.', 2, 2, 'New', ago(5)],
      ['Carol Test', 'Request a second monitor for my desk.', 1, 1, 'New', ago(3)],
      ['Dan Demo', 'Shared drive is read-only for the Brand team.', 2, 3, 'New', ago(0.25)],
      ['Eve Placeholder', 'Old laptop battery swap, no rush.', 1, 2, 'Resolved', ago(30)]
    ];
    return rows.map(function (r, i) {
      return {
        id: i + 1,
        requester: r[0],
        issue: r[1],
        impact: r[2],
        urgency: r[3],
        priority: priorityFor(r[2], r[3]),
        status: r[4],
        createdAt: r[5]
      };
    });
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) {
        var seed = demoTickets();
        save(seed);
        return seed;
      }
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return demoTickets();
    }
  }

  function save(tickets) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tickets));
    } catch (e) {
      // Storage may be unavailable (private mode); the page still works in memory.
    }
  }

  var tickets = load();

  // ---- Rendering ------------------------------------------------------
  var listEl = document.getElementById('ticket-list');
  var emptyEl = document.getElementById('empty');
  var countEl = document.getElementById('count');
  var previewEl = document.getElementById('preview');
  var formEl = document.getElementById('ticket-form');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function formatDate(ms) {
    return new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  }

  function dueText(ticket, now) {
    if (ticket.status === 'Resolved') return 'Resolved';
    var diff = dueAt(ticket) - now;
    var abs = Math.abs(diff);
    var h = Math.floor(abs / HOUR);
    var m = Math.floor((abs % HOUR) / 60000);
    var span = (h ? h + ' h ' : '') + m + ' min';
    return diff >= 0 ? 'Respond within ' + span : 'Overdue by ' + span;
  }

  function sorted(now) {
    return tickets.slice().sort(function (a, b) {
      // Resolved tickets go last, then P1 -> P3, then oldest first.
      var ra = a.status === 'Resolved' ? 1 : 0;
      var rb = b.status === 'Resolved' ? 1 : 0;
      if (ra !== rb) return ra - rb;
      if (a.priority !== b.priority) return a.priority < b.priority ? -1 : 1;
      return a.createdAt - b.createdAt;
    });
  }

  function render() {
    var now = Date.now();
    var items = sorted(now);
    listEl.textContent = '';
    emptyEl.hidden = items.length > 0;
    countEl.textContent = '(' + items.length + ')';

    items.forEach(function (t) {
      var overdue = isOverdue(t, now);
      var p = t.priority.toLowerCase();
      var li = el('li', 'ticket ' + p + (overdue ? ' overdue' : '') + (t.status === 'Resolved' ? ' resolved' : ''));

      var head = el('div', 't-head');
      head.appendChild(el('span', 'badge ' + p, t.priority));
      head.appendChild(el('span', 't-id', '#' + t.id));
      head.appendChild(el('strong', '', t.requester));
      if (overdue) head.appendChild(el('span', 'badge overdue', 'Overdue'));
      li.appendChild(head);

      li.appendChild(el('p', 't-issue', t.issue));
      li.appendChild(el('p', 't-meta',
        'Impact ' + LEVELS[t.impact] + ' · Urgency ' + LEVELS[t.urgency] +
        ' · Target ' + TARGETS[t.priority] + ' h · Opened ' + formatDate(t.createdAt) +
        ' · ' + dueText(t, now)));

      var actions = el('div', 't-actions');
      var select = el('select');
      select.setAttribute('aria-label', 'Status of ticket ' + t.id);
      STATUSES.forEach(function (s) {
        var opt = el('option', '', s);
        opt.value = s;
        if (s === t.status) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', function () {
        t.status = select.value;
        save(tickets);
        render();
      });
      actions.appendChild(select);

      var del = el('button', 'danger', 'Delete');
      del.type = 'button';
      del.addEventListener('click', function () {
        tickets = tickets.filter(function (x) { return x.id !== t.id; });
        save(tickets);
        render();
      });
      actions.appendChild(del);

      li.appendChild(actions);
      listEl.appendChild(li);
    });
  }

  function updatePreview() {
    var p = priorityFor(formEl.impact.value, formEl.urgency.value);
    previewEl.textContent = 'Priority ' + p + ' · response target ' + TARGETS[p] + ' h';
  }

  // ---- Events ---------------------------------------------------------
  formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    var requester = formEl.requester.value.trim();
    var issue = formEl.issue.value.trim();
    if (!requester || !issue) return;

    var nextId = tickets.reduce(function (max, t) { return Math.max(max, t.id); }, 0) + 1;
    tickets.push({
      id: nextId,
      requester: requester,
      issue: issue,
      impact: Number(formEl.impact.value),
      urgency: Number(formEl.urgency.value),
      priority: priorityFor(formEl.impact.value, formEl.urgency.value),
      status: 'New',
      createdAt: Date.now()
    });
    save(tickets);
    formEl.reset();
    updatePreview();
    render();
  });

  formEl.impact.addEventListener('change', updatePreview);
  formEl.urgency.addEventListener('change', updatePreview);

  document.getElementById('reset').addEventListener('click', function () {
    if (!window.confirm('Replace all tickets with the demo data?')) return;
    tickets = demoTickets();
    save(tickets);
    render();
  });

  // Tickets can be added from another tab (the website form): reload them so they are not overwritten.
  window.addEventListener('storage', function (e) {
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    tickets = load();
    render();
  });

  updatePreview();
  render();
  // Keep the Overdue labels current while the page stays open.
  setInterval(render, 60 * 1000);
})();
