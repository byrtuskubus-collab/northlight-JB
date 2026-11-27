// Every page must carry a Content-Security-Policy meta tag, the policy must be strict about scripts,
// the pages must still work under it, and it must really block injected inline script.
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..', '..');
// Every .html file in the repository root is a page, so a new page is checked automatically.
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();

function policyOf(source) {
  const metas = [...source.matchAll(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/gi)];
  return metas.map((m) => m[1]);
}

function directives(policy) {
  const map = new Map();
  policy.split(';').map((s) => s.trim()).filter(Boolean).forEach((d) => {
    const [name, ...sources] = d.split(/\s+/);
    map.set(name.toLowerCase(), sources);
  });
  return map;
}

test('there are pages to check', () => {
  expect(PAGES.length).toBeGreaterThanOrEqual(6);
  expect(PAGES).toContain('index.html');
});

for (const file of PAGES) {
  test.describe(file, () => {
    test('has exactly one Content-Security-Policy meta tag, in the head before any script or style', () => {
      const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      const found = policyOf(src);
      expect(found, file + ' needs a <meta http-equiv="Content-Security-Policy" ...> tag').toHaveLength(1);
      const at = src.search(/<meta\s+http-equiv="Content-Security-Policy"/i);
      expect(at, 'the tag is inside <head>').toBeLessThan(src.indexOf('</head>'));
      // a meta policy only protects what comes after it
      ['<script', '<style', '<link'].forEach((tag) => {
        const i = src.indexOf(tag);
        if (i !== -1) expect(at, 'the policy comes before ' + tag).toBeLessThan(i);
      });
    });

    test('the policy is strict about scripts and loads nothing from outside', () => {
      const [policy] = policyOf(fs.readFileSync(path.join(ROOT, file), 'utf8'));
      const d = directives(policy);
      expect(d.get('default-src'), 'default-src').toEqual(["'none'"]);
      expect(d.get('script-src'), 'script-src').toEqual(["'self'"]);
      expect(d.get('base-uri'), 'base-uri').toEqual(["'none'"]);
      expect(d.get('style-src'), 'style-src: styles only from the site, nothing inline').toEqual(["'self'"]);
      expect(d.get('form-action'), 'form-action').toEqual(["'self'"]);
      expect(policy, 'no wildcard sources').not.toMatch(/\*/);
      expect(policy, 'no web addresses').not.toMatch(/https?:/i);
      expect(policy, 'no unsafe-eval').not.toMatch(/unsafe-eval/);
      expect((d.get('script-src') || []).join(' '), 'no inline script allowed').not.toMatch(/unsafe-inline|data:|blob:/);
    });

    test('has no inline script, no inline event handler and no javascript: link (so the policy can stay strict)', () => {
      const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      for (const tag of src.match(/<script\b[^>]*>/gi) || []) {
        expect(tag, 'script tag: ' + tag).toMatch(/\bsrc="[^"]+"|type="application\/ld\+json"/);
      }
      expect(src.match(/<[a-z][^>]*\son[a-z]+\s*=/gi) || [], 'inline event handlers').toEqual([]);
      expect(src, 'javascript: URLs').not.toMatch(/javascript:/i);
    });

    test('loads and works under its policy with no violations, and the policy blocks an injected inline script', async ({ page }) => {
      const consoleErrors = [];
      page.on('console', (m) => { if (m.type() === 'error' && /content security policy|refused to/i.test(m.text())) consoleErrors.push(m.text()); });
      page.on('pageerror', (e) => consoleErrors.push('page error: ' + e.message));
      await page.addInitScript(() => {
        window.__violations = [];
        document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline')));
      });

      await page.goto(file);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('meta[http-equiv="Content-Security-Policy" i]')).toHaveCount(1);
      expect(await page.evaluate(() => window.__violations), 'policy violations while loading').toEqual([]);
      expect(consoleErrors, 'console errors while loading').toEqual([]);

      // try to run an inline script, as an injection would
      const ran = await page.evaluate(() => {
        const s = document.createElement('script');
        s.textContent = 'window.__injected = 1';
        document.body.appendChild(s);
        return window.__injected === 1;
      });
      expect(ran, 'an injected inline script must not run').toBe(false);
      await expect.poll(() => page.evaluate(() => window.__violations.join('|'))).toContain('script-src');
    });
  });
}

test('Export all data still downloads under the policy', async ({ page }) => {
  await page.goto('helpdesk.html');          // puts data in localStorage
  await page.goto('index.html');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export all data' }).click()
  ]);
  expect(download.suggestedFilename()).toMatch(/^northlight-export-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  expect(file.export.recordCount).toBeGreaterThan(0);
});

test('the site still works under the policy: the contact form runs the rules and loads rules.json', async ({ page }) => {
  const violations = [];
  await page.addInitScript(() => {
    window.__violations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline')));
  });
  await page.goto('index.html');
  await page.locator('#name').fill('Test Person');
  await page.locator('#email').fill('test.person@example.com');
  await page.locator('#topic').selectOption('brand');
  await page.locator('#urgency').selectOption('1');
  await page.locator('#message').fill('We would like a new logo for our fake bakery.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('#form-status')).toContainText('saved as ticket #');
  await page.goto('automation.html');
  await expect(page.locator('#rules-source')).toHaveText('Rules loaded from: rules.json');
  violations.push(...(await page.evaluate(() => window.__violations)));
  expect(violations).toEqual([]);
});
