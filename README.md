# Northlight Studio website

A plain HTML website for Northlight Studio, a 25-person design studio.

There are no frameworks, no dependencies and no build step. The site is plain static files.

## Structure

- `index.html` is the home page: header with links to the other pages, three services, a four-question FAQ (with matching FAQPage JSON-LD) and a contact form. `contact.js` validates the form and, when it is sent, adds a ticket to the help desk's localStorage list (demo only, nothing is sent anywhere). `images/` holds the SVG logo and service pictures. No outside scripts, fonts or images.
- `helpdesk.html`, `helpdesk.js`, `helpdesk.css` are a demo helpdesk. Tickets have a priority P1 to P3 with a response target, a status and an Overdue label. They are saved in the browser's localStorage and the data is fake.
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
```

Each check prints PASS or FAIL (SKIP when it cannot be read). The scripts exit with code 1 if anything fails.

## Deployment

Every push to `main` deploys the repository contents to GitHub Pages through the workflow in `.github/workflows/deploy.yml`. You can also run it manually from the Actions tab.

One-time setup: in the repository on GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.

The site is then published at `https://byrtuskubus-collab.github.io/northlight-JB/`.
