# Northlight Studio website

A plain HTML website for Northlight Studio, a 25-person design studio.

There are no frameworks, no dependencies and no build step. The site is plain static files.

## Structure

- `index.html` is the home page: header with links to the other pages, three services, a four-question FAQ (with matching FAQPage JSON-LD) and a contact form. `contact.js` validates the form (name, email, optional company, topic, reply speed, message) and runs the automation rules when it is sent (demo only, nothing is sent anywhere). `images/` holds the SVG logo and service pictures. No outside scripts, fonts or images.
- `helpdesk.html`, `helpdesk.js`, `helpdesk.css` are a demo helpdesk. Tickets have a priority P1 to P3 with a response target, a status and an Overdue label. They are saved in the browser's localStorage and the data is fake.
- `automation.js`, `rules.json`, `automation.html` are a small rules engine. When the website form is sent, the rules in `rules.json` run in order: create a lead in the CRM storage, create a ticket in the help desk storage, and if the message contains the whole word "urgent", set the ticket to P1 and add an alert to an outbox list. Every rule that runs writes a line to the log. `automation.html` shows the outbox, the log and the rules in plain words. **Nothing is really sent**: the outbox is just a list in localStorage. Rules are plain data (a fixed set of conditions and actions, nothing is evaluated as code; a rule can be switched off with `"enabled": false`). If `rules.json` cannot be fetched (for example when the page is opened as a file), a built-in copy is used and the pages say so. Known limit: "not urgent" still counts as urgent, because the rule only looks for the word.
- `crm.html`, `crm.js` are a small CRM demo with fake data: leads, accounts, contacts, opportunities (stages Lead, Qualified, Quote, Won, Lost) and support cases with a priority and a due time (open cases past due get an Overdue label). **Convert** turns a lead into an account, a contact and a Qualified opportunity (an account with the same company name is reused). An opportunities-by-stage bar chart is drawn in plain SVG. Data is saved in localStorage; "Reset demo data" restores the seed (three leads, one case).
- `troubleshoot.html` is a click-through decision tree for "no internet".
- `staff.html`, `staff.js` are a **learning model** of staff sign-in: six fake users in Design, Sales and IT, a password hashed with the browser's Web Crypto API (PBKDF2-SHA-256), then a time-based one-time code (TOTP, RFC 6238). Only IT may open the admin section, where Joiner and Leaver buttons add and disable accounts. A leaver cannot sign in. Everything is stored in localStorage, so it is not real security. The page has a "Demo helper" with the fake passwords and a stand-in authenticator.
- `tests/staff.test.js` tests the staff model (including the RFC 6238 test vectors) with Node.
- `tools/` holds read-only Node.js scripts (see below).
- `.github/workflows/deploy.yml` is the GitHub Actions workflow that deploys the site.

## Local preview

Open `index.html` in a browser. No server is needed.

## Tools

Node.js 18 or newer is needed. The scripts are read-only: they never change a setting. A guard in `tools/lib/run.js` refuses any command that could.

```
node tools/pc-health.js          # OS, free disk space, firewall, last Windows update
node tools/net-doctor.js         # router -> 1.1.1.1 -> website name; names the first failing step
node tools/net-doctor.js github.com   # use another website name
node tools/test.js               # tests, using fake command output
node tests/staff.test.js         # tests for staff.js
node tests/contact.test.js       # tests for the contact form and the SEO checks on index.html
node tests/crm.test.js           # tests for the CRM model, chart geometry and page wiring
node tests/automation.test.js    # tests for the rules engine and rules.json
```

Each check prints PASS or FAIL (SKIP when it cannot be read). The scripts exit with code 1 if anything fails.

## Deployment

Every push to `main` deploys the repository contents to GitHub Pages through the workflow in `.github/workflows/deploy.yml`. You can also run it manually from the Actions tab.

One-time setup: in the repository on GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.

The site is then published at `https://byrtuskubus-collab.github.io/northlight-JB/`.
