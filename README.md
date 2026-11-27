# Northlight Studio website

A plain HTML website for Northlight Studio, a 25-person design studio.

There are no frameworks, no dependencies and no build step. The site is plain static files.

## Structure

- `index.html` is the home page: header with links to the other pages, three services, a four-question FAQ (with matching FAQPage JSON-LD) and a contact form. `contact.js` validates the form (name, email, optional company, topic, reply speed, message) and runs the automation rules when it is sent (demo only, nothing is sent anywhere). `images/` holds the SVG logo and service pictures. No outside scripts, fonts or images.
- `ui-prompt.md` is the design brief for the look of the site: it answers the eight questions of a strong UI prompt (who and what, mood words, colours, fonts, layout, pieces, motion, rules). The theme is called **Aurora**.
- `northlight.css` is the one stylesheet of every page, built from that brief: a night-sky background with a slowly drifting aurora glow, glass-like cards, pill buttons, a shared top bar on every page, and tables that become cards on phones. It uses system fonts only, no outside resources and no inline styles, and it switches all animation off for visitors who prefer reduced motion. Colours are tokens at the top of the file; a test checks their contrast.
- `helpdesk.html`, `helpdesk.js` are a demo helpdesk. Tickets have a priority P1 to P3 with a response target, a status and an Overdue label. They are saved in the browser's localStorage and the data is fake.
- `health.json` holds the site's name, version and build date. The deploy workflow stamps today's date into the published copy (nothing is committed); bump `version` by hand for a release. The home page footer shows it.
- `config.js` holds the settings (app id, health file, export settings). No secrets belong there.
- `export.js` powers the **Export all data** button in the home page footer: it downloads every localStorage record of the site as one JSON file (`export` metadata plus `data`, each value as `json` or `text`). The file includes the fake staff accounts' password hashes and one-time-code secrets, so treat it like a password file. Nothing is uploaded.
- `northlight.cloud.json` describes planned Azure-style resources (a resource group, a web app and a storage account) with names and the tags `owner`, `env` and `cost-center`. It only describes them; nothing is created. `tools/check-cloud.js` checks it (see below).
- `automation.js`, `rules.json`, `automation.html` are a small rules engine. When the website form is sent, the rules in `rules.json` run in order: create a lead in the CRM storage, create a ticket in the help desk storage, and if the message contains the whole word "urgent", set the ticket to P1 and add an alert to an outbox list. Every rule that runs writes a line to the log. `automation.html` shows the outbox, the log and the rules in plain words. **Nothing is really sent**: the outbox is just a list in localStorage. Rules are plain data (a fixed set of conditions and actions, nothing is evaluated as code; a rule can be switched off with `"enabled": false`). If `rules.json` cannot be fetched (for example when the page is opened as a file), a built-in copy is used and the pages say so. Known limit: "not urgent" still counts as urgent, because the rule only looks for the word.
- `crm.html`, `crm.js` are a small CRM demo with fake data: leads, accounts, contacts, opportunities (stages Lead, Qualified, Quote, Won, Lost) and support cases with a priority and a due time (open cases past due get an Overdue label). **Convert** turns a lead into an account, a contact and a Qualified opportunity (an account with the same company name is reused). An opportunities-by-stage bar chart is drawn in plain SVG. Data is saved in localStorage; "Reset demo data" restores the seed (three leads, one case).
- `troubleshoot.html`, `troubleshoot.js` are a click-through decision tree for "no internet".
- Every page has a Content-Security-Policy meta tag (`default-src 'none'`, `script-src 'self'`, `style-src 'self'`, nothing loaded from outside). That is why there is no inline JavaScript or CSS in the pages.
- `package.json` exists only to install Playwright for the browser tests. The site itself has no dependencies and no build step.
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
node tools/check-cloud.js        # checks northlight.cloud.json: exit 1 on a bad name or a missing tag
node tools/test.js               # tests, using fake command output
node tests/staff.test.js         # tests for staff.js
node tests/contact.test.js       # tests for the contact form and the SEO checks on index.html
node tests/crm.test.js           # tests for the CRM model, chart geometry and page wiring
node tests/automation.test.js    # tests for the rules engine and rules.json
node tests/export.test.js        # tests for export.js, config.js and the footer
node tests/theme.test.js         # tests for the Aurora theme: contrast of the colours, no outside resources, the shared top bar, ui-prompt.md
node tests/cloud.test.js         # tests for the cloud checker, the build-date stamp and the workflow
```

Each check prints PASS or FAIL (SKIP when it cannot be read). The scripts exit with code 1 if anything fails.

## Browser tests (Playwright)

Tests are in `tests/e2e/`. They check that:

- text that looks like HTML or script, typed into the website form, the help desk form or the CRM form, is shown as plain text and never runs;
- a Sales (or any non-IT) user cannot see the admin section of `staff.html`, while an IT user can;
- empty forms show a clear message and create nothing;
- every page has a Content-Security-Policy meta tag, loads under it without violations, and the policy blocks an injected inline script;
- the Aurora theme keeps its rules on every page: no sideways scrolling on a phone, no requests to other websites, tap targets at least 44px high, a visible keyboard focus ring, and no animation for visitors who prefer reduced motion (`tests/e2e/layout.spec.js`);
- the repository contains no password or key (files, new files and every line ever added in the history are scanned; findings are redacted). The only allowed values are the fake demo credentials in `staff.js`, matched by hash in `tests/e2e/helpers/secret-scan.js`, so any other value fails the test.

```
npm ci                              # once: installs Playwright
npx playwright install chromium     # once: downloads the test browser
npx playwright test                 # runs everything on a desktop and a phone-sized browser
```

The site address comes from the `SITE_URL` environment variable. If it is not set, the tests start a local static server (`tests/static-server.js`) on http://127.0.0.1:4173.

```
SITE_URL=https://byrtuskubus-collab.github.io/northlight-JB/ npx playwright test      # macOS / Linux
$env:SITE_URL = 'https://byrtuskubus-collab.github.io/northlight-JB/'; npx playwright test   # PowerShell
```

Set `PW_CHANNEL=msedge` (or `chrome`) to use an installed browser instead of downloading Chromium. `npm run test:unit` runs the Node tests described below.

## Deployment

Every push to `main` deploys the repository contents to GitHub Pages through the workflow in `.github/workflows/deploy.yml`. You can also run it manually from the Actions tab.

The workflow has three jobs. `check` runs `node tools/check-cloud.js`; if it fails (a bad resource name or a missing tag in `northlight.cloud.json`) the `deploy` job does not start. `e2e` runs the Playwright tests against a local copy of the site; if a test fails, `deploy` does not start either (the report is kept as a build artifact). `deploy` stamps the build date into `health.json` and publishes the site.

Naming and tag rules checked in `northlight.cloud.json`:

| Resource | Name | Example |
|---|---|---|
| Resource group | `rg-<workload>-<env>-<region>` | `rg-northlight-prod-weu` |
| Web app | `app-<workload>-<env>-<region>` | `app-northlight-prod-weu` |
| Storage account | `st<workload><env><region>`, 3 to 24 lowercase letters and digits | `stnorthlightprodweu` |

`env` is `dev`, `test` or `prod`. Every resource needs the tags `owner` (an email address), `env` (must match the env in its name and resource group) and `cost-center` (like `CC-1001`).

One-time setup: in the repository on GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.

The site is then published at `https://byrtuskubus-collab.github.io/northlight-JB/`.
