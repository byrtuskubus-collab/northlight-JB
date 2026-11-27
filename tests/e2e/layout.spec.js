// The "Rules" of the Aurora theme, checked in a real browser on a desktop and a phone-sized window:
// no sideways scrolling, nothing loaded from outside, big enough tap targets, visible keyboard focus,
// the shared top bar, and no animation when the visitor prefers reduced motion.
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..', '..');
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();

for (const file of PAGES) {
  test.describe(file, () => {
    test('no sideways scrolling, nothing from outside, and the shared top bar is there', async ({ page, baseURL }) => {
      const origin = new URL(baseURL).origin;
      const outside = [];
      page.on('request', (r) => {
        const u = new URL(r.url());
        if (u.protocol !== 'data:' && u.protocol !== 'blob:' && u.origin !== origin) outside.push(r.url());
      });

      await page.goto(file);
      await page.waitForLoadState('networkidle');
      // clientWidth, not innerWidth: on a phone innerWidth grows to fit wide content and would hide the problem
      const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, visible: document.documentElement.clientWidth }));
      expect(overflow.scroll, 'page is not wider than the screen').toBeLessThanOrEqual(overflow.visible);
      expect(outside, 'requests to other websites').toEqual([]);

      const nav = page.getByRole('navigation', { name: 'Main' });
      await expect(nav.getByRole('link')).toHaveCount(8);
      for (const name of ['Helpdesk', 'CRM', 'Automation', 'Troubleshooting', 'Staff sign-in']) {
        await expect(nav.getByRole('link', { name })).toHaveCount(1);
      }
      const current = file === 'index.html' ? page.locator('a.brand[aria-current="page"]') : nav.locator('a[aria-current="page"]');
      await expect(current).toHaveCount(1);
    });

    test('tap targets are at least 44px high', async ({ page }) => {
      await page.goto(file);
      await page.waitForLoadState('networkidle');
      const small = await page.evaluate(() => {
        const selector = 'header.site-header a, button, summary, input, select, textarea, footer a, a.button';
        return [...document.querySelectorAll(selector)]
          .filter((el) => el.getClientRects().length > 0 && !el.closest('.skip'))
          .map((el) => ({ what: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24) + '"', height: el.getBoundingClientRect().height }))
          .filter((x) => x.height < 43.5)
          .map((x) => x.what + ' is ' + Math.round(x.height) + 'px');
      });
      expect(small, 'controls shorter than 44px').toEqual([]);
    });

    test('keyboard focus shows a clear ring', async ({ page }) => {
      await page.goto(file);
      let checked = 0;
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Tab');
        const ring = await page.evaluate(() => {
          const el = document.activeElement;
          const s = getComputedStyle(el);
          return { onPage: el !== document.body, style: s.outlineStyle, width: parseFloat(s.outlineWidth), tag: el.tagName };
        });
        if (!ring.onPage) continue;   // focus left the page (for example when it started on the last control)
        checked++;
        expect(ring.style, 'outline on ' + ring.tag + ' (Tab ' + (i + 1) + ')').not.toBe('none');
        expect(ring.width).toBeGreaterThanOrEqual(3);
      }
      expect(checked, 'at least one control received keyboard focus').toBeGreaterThan(0);
    });
  });
}

test('the aurora glow drifts, and stops when the visitor prefers reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('index.html');
  expect(await page.evaluate(() => getComputedStyle(document.body, '::before').animationName)).toBe('drift');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('main .hero')).animationName)).toBe('rise');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(() => getComputedStyle(document.body, '::before').animationName)).toBe('none');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('main .hero')).animationName)).toBe('none');
  const transition = await page.evaluate(() => getComputedStyle(document.querySelector('.button, button')).transitionDuration);
  expect(transition.split(',').every((d) => parseFloat(d) === 0), 'no transitions: ' + transition).toBe(true);
});

test('home page: the heading highlight, three service cards and the contact form are laid out as designed', async ({ page, isMobile }) => {
  await page.goto('index.html');
  await expect(page.locator('h1 .glow')).toHaveText('clear and considered');
  const cards = page.locator('.cards .card');
  await expect(cards).toHaveCount(3);
  const boxes = await cards.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; }));
  if (isMobile) {
    expect(new Set(boxes.map((b) => b.x)).size, 'one column on a phone').toBe(1);
  } else {
    expect(new Set(boxes.map((b) => b.y)).size, 'three cards in one row on a desktop').toBe(1);
  }
  // the first form row has two columns on desktop and one on a phone
  const name = await page.locator('#name').boundingBox();
  const email = await page.locator('#email').boundingBox();
  if (isMobile) expect(Math.abs(name.x - email.x)).toBeLessThan(2);
  else expect(email.x).toBeGreaterThan(name.x + name.width - 2);
});

test('the CRM chart is readable: its bars use the stage colours from the theme', async ({ page }) => {
  await page.goto('crm.html');
  const fills = await page.locator('#chart rect[data-stage]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-stage'), getComputedStyle(e).fill]));
  expect(fills.map((f) => f[0])).toEqual(['Lead', 'Qualified', 'Quote', 'Won', 'Lost']);
  expect(new Set(fills.map((f) => f[1])).size, 'five different colours').toBe(5);
  fills.forEach(([stage, fill]) => expect(fill, stage + ' has a real colour').toMatch(/^rgb/));
});
