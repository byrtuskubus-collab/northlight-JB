(function (root) {
  'use strict';

  // Contact form for index.html. A sent message becomes a ticket in the help desk's
  // localStorage list. Demo only: nothing is sent over the internet.

  // Must match helpdesk.js (a test checks this).
  var STORAGE_KEY = 'northlight-helpdesk-tickets-v1';
  var TARGETS = { P1: 1, P2: 4, P3: 24 };

  var LIMITS = { name: 60, email: 60, messageMin: 10, messageMax: 180 };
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
    var message = collapse(data && data.message);
    var topic = String((data && data.topic) || '');
    var urgency = String((data && data.urgency) || '');

    if (!name) errors.name = 'Enter your name.';
    else if (name.length > LIMITS.name) errors.name = 'Name must be ' + LIMITS.name + ' characters or fewer (you wrote ' + name.length + ').';

    if (!email) errors.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Enter an email address like name@example.com.';
    else if (email.length > LIMITS.email) errors.email = 'Email must be ' + LIMITS.email + ' characters or fewer (you wrote ' + email.length + ').';

    if (!TOPICS.hasOwnProperty(topic)) errors.topic = 'Choose what your message is about.';

    if (!URGENCY.hasOwnProperty(urgency)) errors.urgency = 'Choose how soon you need a reply.';

    if (!message) errors.message = 'Write a short message.';
    else if (message.length < LIMITS.messageMin) errors.message = 'Message must be at least ' + LIMITS.messageMin + ' characters (you wrote ' + message.length + ').';
    else if (message.length > LIMITS.messageMax) errors.message = 'Message must be ' + LIMITS.messageMax + ' characters or fewer (you wrote ' + message.length + ').';

    return {
      ok: Object.keys(errors).length === 0,
      errors: errors,
      clean: { name: name, email: email, topic: topic, urgency: urgency, message: message }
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

  // Validates, then appends the ticket to the help desk list.
  // Returns { ok:true, ticket } | { ok:false, errors } | { ok:false, storageError:true }.
  function submit(storage, data, now) {
    var v = validate(data);
    if (!v.ok) return { ok: false, errors: v.errors };
    try {
      var tickets = readTickets(storage);
      var maxId = tickets.reduce(function (m, t) { return Math.max(m, Number(t && t.id) || 0); }, 0);
      var ticket = buildTicket(v.clean, maxId + 1, now);
      tickets.push(ticket);
      storage.setItem(STORAGE_KEY, JSON.stringify(tickets));
      return { ok: true, ticket: ticket };
    } catch (e) {
      return { ok: false, storageError: true };
    }
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY, TARGETS: TARGETS, LIMITS: LIMITS, TOPICS: TOPICS, URGENCY: URGENCY,
    priorityFor: priorityFor, validate: validate, buildTicket: buildTicket, submit: submit
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }
  root.Contact = api;

  // ---------------------------------------------------------------- user interface

  var FIELDS = ['name', 'email', 'topic', 'urgency', 'message'];
  var LABELS = { name: 'Name', email: 'Email', topic: 'Topic', urgency: 'Reply speed', message: 'Message' };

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

  function showSuccess(ticket) {
    var box = $('form-status');
    box.textContent = '';
    var p = document.createElement('p');
    var strong = document.createElement('strong');
    strong.textContent = 'Thank you, ' + ticket.requester + '. ';
    p.appendChild(strong);
    p.appendChild(document.createTextNode('Your message was saved as ticket #' + ticket.id + ' (priority ' + ticket.priority + ', response target ' + TARGETS[ticket.priority] + ' hours).'));
    box.appendChild(p);
    var p2 = document.createElement('p');
    p2.className = 'small';
    p2.appendChild(document.createTextNode('Demo: nothing was sent over the internet. The ticket is stored in this browser. '));
    var a = document.createElement('a');
    a.href = 'helpdesk.html';
    a.textContent = 'Open the help desk to see it.';
    p2.appendChild(a);
    box.appendChild(p2);
    box.hidden = false;
    box.focus();
  }

  function init() {
    var form = $('contact-form');
    if (!form) return;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      $('form-status').hidden = true;
      var result = submit(root.localStorage, values(), Date.now());

      if (result.ok) {
        FIELDS.forEach(function (f) { showFieldError(f, ''); });
        showSummary({});
        form.reset();
        updateCount();
        showSuccess(result.ticket);
        return;
      }

      if (result.storageError) {
        FIELDS.forEach(function (f) { showFieldError(f, ''); });
        showSummary({});
        var box = $('form-status');
        box.textContent = 'Your message could not be saved because this browser is blocking storage. Allow site data for this page and try again.';
        box.hidden = false;
        box.focus();
        return;
      }

      FIELDS.forEach(function (f) { showFieldError(f, result.errors[f] || ''); });
      showSummary(result.errors);
      var first = FIELDS.filter(function (f) { return result.errors[f]; })[0];
      if (first) $(first).focus();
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
