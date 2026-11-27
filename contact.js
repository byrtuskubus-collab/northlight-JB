(function (root) {
  'use strict';

  // Contact form for index.html. Sending the form runs the automation rules
  // (automation.js + rules.json): they create a CRM lead and a help desk ticket.
  // Demo only: nothing is sent over the internet.

  // Must match helpdesk.js (a test checks this).
  var STORAGE_KEY = 'northlight-helpdesk-tickets-v1';
  var TARGETS = { P1: 1, P2: 4, P3: 24 };

  var LIMITS = { name: 60, email: 60, company: 60, messageMin: 10, messageMax: 180 };
  var TOPICS = {
    brand: 'Brand identity',
    digital: 'Digital design',
    print: 'Print and packaging',
    other: 'Something else'
  };
  // Reply speed -> urgency score used by the help desk (1 low, 2 medium, 3 high).
  var URGENCY = { '1': 'No rush', '2': 'This week', '3': 'Urgent' };
  // A contact enquiry affects one person, so its impact is always Low (1).
  var CONTACT_IMPACT = 1;
  // Impact and urgency that give each priority under the help desk rule.
  var PRIORITY_SCORES = { P1: [3, 3], P2: [2, 2], P3: [1, 1] };

  // Same rule as helpdesk.js: sum 5-6 = P1, 3-4 = P2, 2 = P3.
  function priorityFor(impact, urgency) {
    var sum = Number(impact) + Number(urgency);
    if (sum >= 5) return 'P1';
    if (sum >= 3) return 'P2';
    return 'P3';
  }

  function collapse(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  // Returns { ok, errors: {field: message}, clean }. Messages are written for the person filling in the form.
  function validate(data) {
    var errors = {};
    var name = collapse(data && data.name);
    var email = collapse(data && data.email);
    var company = collapse(data && data.company);
    var message = collapse(data && data.message);
    var topic = String((data && data.topic) || '');
    var urgency = String((data && data.urgency) || '');

    if (!name) errors.name = 'Enter your name.';
    else if (name.length > LIMITS.name) errors.name = 'Name must be ' + LIMITS.name + ' characters or fewer (you wrote ' + name.length + ').';

    if (!email) errors.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Enter an email address like name@example.com.';
    else if (email.length > LIMITS.email) errors.email = 'Email must be ' + LIMITS.email + ' characters or fewer (you wrote ' + email.length + ').';

    if (company.length > LIMITS.company) errors.company = 'Company must be ' + LIMITS.company + ' characters or fewer (you wrote ' + company.length + ').';

    if (!TOPICS.hasOwnProperty(topic)) errors.topic = 'Choose what your message is about.';

    if (!URGENCY.hasOwnProperty(urgency)) errors.urgency = 'Choose how soon you need a reply.';

    if (!message) errors.message = 'Write a short message.';
    else if (message.length < LIMITS.messageMin) errors.message = 'Message must be at least ' + LIMITS.messageMin + ' characters (you wrote ' + message.length + ').';
    else if (message.length > LIMITS.messageMax) errors.message = 'Message must be ' + LIMITS.messageMax + ' characters or fewer (you wrote ' + message.length + ').';

    return {
      ok: Object.keys(errors).length === 0,
      errors: errors,
      clean: { name: name, email: email, company: company, topic: topic, urgency: urgency, message: message }
    };
  }

  // Builds a ticket in the exact shape helpdesk.js uses.
  function buildTicket(clean, id, now) {
    var urgency = Number(clean.urgency);
    return {
      id: id,
      requester: clean.name,
      issue: 'Contact form (' + TOPICS[clean.topic] + '): ' + clean.message + ' - reply to ' + clean.email,
      impact: CONTACT_IMPACT,
      urgency: urgency,
      priority: priorityFor(CONTACT_IMPACT, urgency),
      status: 'New',
      createdAt: now
    };
  }

  function readTickets(storage) {
    var raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  // Appends a ticket to the help desk list. Throws if storage cannot be written.
  function createTicket(storage, clean, now) {
    var tickets = readTickets(storage);
    var maxId = tickets.reduce(function (m, t) { return Math.max(m, Number(t && t.id) || 0); }, 0);
    var ticket = buildTicket(clean, maxId + 1, now);
    tickets.push(ticket);
    storage.setItem(STORAGE_KEY, JSON.stringify(tickets));
    return ticket;
  }

  // Changes a ticket's priority. Impact and urgency are set to match, so the help desk's
  // own rule (impact + urgency -> priority) still agrees with what is stored.
  function setTicketPriority(storage, ticketId, priority) {
    var scores = PRIORITY_SCORES[priority];
    if (!scores) throw new Error('Unknown priority ' + priority + '.');
    var tickets = readTickets(storage);
    var ticket = null;
    for (var i = 0; i < tickets.length; i++) if (tickets[i] && tickets[i].id === ticketId) { ticket = tickets[i]; break; }
    if (!ticket) throw new Error('Ticket #' + ticketId + ' was not found in the help desk.');
    var before = ticket.priority;
    ticket.impact = scores[0];
    ticket.urgency = scores[1];
    ticket.priority = priority;
    storage.setItem(STORAGE_KEY, JSON.stringify(tickets));
    return { ticket: ticket, before: before };
  }

  // Validates, then appends the ticket to the help desk list (no automation).
  // Returns { ok:true, ticket } | { ok:false, errors } | { ok:false, storageError:true }.
  function submit(storage, data, now) {
    var v = validate(data);
    if (!v.ok) return { ok: false, errors: v.errors };
    try {
      return { ok: true, ticket: createTicket(storage, v.clean, now) };
    } catch (e) {
      return { ok: false, storageError: true };
    }
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY, TARGETS: TARGETS, LIMITS: LIMITS, TOPICS: TOPICS, URGENCY: URGENCY, PRIORITY_SCORES: PRIORITY_SCORES,
    priorityFor: priorityFor, validate: validate, buildTicket: buildTicket, readTickets: readTickets,
    createTicket: createTicket, setTicketPriority: setTicketPriority, submit: submit
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }
  root.Contact = api;

  // ---------------------------------------------------------------- user interface

  var FIELDS = ['name', 'email', 'company', 'topic', 'urgency', 'message'];
  var LABELS = { name: 'Name', email: 'Email', company: 'Company', topic: 'Topic', urgency: 'Reply speed', message: 'Message' };

  function $(id) { return document.getElementById(id); }

  function values() {
    var out = {};
    FIELDS.forEach(function (f) { out[f] = $(f).value; });
    return out;
  }

  function showFieldError(field, message) {
    var input = $(field), err = $('err-' + field);
    if (message) {
      err.textContent = 'Error: ' + message;
      err.hidden = false;
      input.setAttribute('aria-invalid', 'true');
    } else {
      err.textContent = '';
      err.hidden = true;
      input.removeAttribute('aria-invalid');
    }
  }

  function showSummary(errors) {
    var box = $('error-summary');
    var list = $('error-list');
    list.textContent = '';
    var fields = FIELDS.filter(function (f) { return errors[f]; });
    if (!fields.length) { box.hidden = true; return; }
    $('error-title').textContent = fields.length === 1 ? 'There is 1 problem with your message:' : 'There are ' + fields.length + ' problems with your message:';
    fields.forEach(function (f) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = '#' + f;
      a.textContent = LABELS[f] + ': ' + errors[f];
      a.addEventListener('click', function (e) { e.preventDefault(); $(f).focus(); });
      li.appendChild(a);
      list.appendChild(li);
    });
    box.hidden = false;
  }

  function updateCount() {
    var n = collapse($('message').value).length;
    $('message-count').textContent = n + ' / ' + LIMITS.messageMax + ' characters';
  }

  function showMessage(text) {
    var box = $('form-status');
    box.textContent = text;
    box.hidden = false;
    box.focus();
  }

  function addLink(parent, href, text) {
    var a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    parent.appendChild(a);
  }

  // run = result of Automation.runContactForm
  function showSuccess(run, clean) {
    var ticket = run.ticket;
    var box = $('form-status');
    box.textContent = '';
    var p = document.createElement('p');
    var strong = document.createElement('strong');
    strong.textContent = 'Thank you, ' + clean.name + '. ';
    p.appendChild(strong);
    var text = ticket
      ? 'Your message was saved as ticket #' + ticket.id + ' (priority ' + ticket.priority + ', response target ' + TARGETS[ticket.priority] + (TARGETS[ticket.priority] === 1 ? ' hour' : ' hours') + ').'
      : 'Your message was received.';
    if (run.lead) text += ' It was also added to our CRM as a lead.';
    if (run.alerts.length) text += ' An alert for the on-call team was queued.';
    if (run.errors) text += ' Some automatic steps did not work; see the automation log.';
    p.appendChild(document.createTextNode(text));
    box.appendChild(p);

    var p2 = document.createElement('p');
    p2.className = 'small';
    p2.appendChild(document.createTextNode('Demo: nothing was sent over the internet. Everything is stored in this browser. '));
    addLink(p2, 'helpdesk.html', 'Open the help desk');
    p2.appendChild(document.createTextNode(' or '));
    addLink(p2, 'automation.html', 'see what the automation did');
    p2.appendChild(document.createTextNode('.'));
    box.appendChild(p2);
    box.hidden = false;
    box.focus();
  }

  function init() {
    var form = $('contact-form');
    if (!form) return;
    var sendButton = form.querySelector('button[type="submit"]');

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      $('form-status').hidden = true;
      var v = validate(values());

      if (!v.ok) {
        FIELDS.forEach(function (f) { showFieldError(f, v.errors[f] || ''); });
        showSummary(v.errors);
        var first = FIELDS.filter(function (f) { return v.errors[f]; })[0];
        if (first) $(first).focus();
        return;
      }

      FIELDS.forEach(function (f) { showFieldError(f, ''); });
      showSummary({});
      if (!root.Automation) {
        showMessage('The automation script did not load, so your message could not be processed. Reload the page and try again.');
        return;
      }

      sendButton.disabled = true;
      var run = null;
      try {
        run = await root.Automation.runContactForm(root.localStorage, v.clean, Date.now());
      } catch (err) {
        run = null;
      }
      sendButton.disabled = false;

      if (!run || (!run.ticket && !run.lead)) {
        showMessage('Your message could not be saved because this browser is blocking storage. Allow site data for this page and try again.');
        return;
      }
      form.reset();
      updateCount();
      showSuccess(run, v.clean);
    });

    // Re-check one field when the person leaves it, and again while typing once it shows an error.
    FIELDS.forEach(function (f) {
      var input = $(f);
      function recheck() { showFieldError(f, validate(values()).errors[f] || ''); }
      input.addEventListener('blur', function () { if (input.value !== '' || input.getAttribute('aria-invalid')) recheck(); });
      input.addEventListener('input', function () { if (input.getAttribute('aria-invalid')) recheck(); });
      input.addEventListener('change', function () { if (input.getAttribute('aria-invalid')) recheck(); });
    });
    $('message').addEventListener('input', updateCount);
    updateCount();
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : window);
