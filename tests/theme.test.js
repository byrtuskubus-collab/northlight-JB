'use strict';
// Tests for the Aurora theme (ui-prompt.md and northlight.css): contrast, no outside resources,
// reduced motion, the shared top bar on every page, and the prompt itself.
// Run: node tests/theme.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'northlight.css'), 'utf8');
const prompt = fs.readFileSync(path.join(ROOT, 'ui-prompt.md'), 'utf8');
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();

// ---------------------------------------------------------------- colours

const vars = {};
css.replace(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g, (_, name, hex) => { vars[name] = hex.toLowerCase(); return ''; });

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(vars[a]), luminance(vars[b])].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('the colour tokens named in ui-prompt.md are the ones in the stylesheet', () => {
  const wanted = [...new Set(prompt.match(/#[0-9a-fA-F]{6}\b/g))].map((h) => h.toLowerCase());
  assert.ok(wanted.length >= 12, 'the prompt lists its colours as hex codes');
  const have = new Set(Object.values(vars));
  wanted.forEach((h) => assert.ok(have.has(h), h + ' is in the prompt but not a colour token in northlight.css'));
});

test('text contrast is at least 4.5 to 1 (WCAG AA) for every text and background pair in use', () => {
  const pairs = [
    ['text', 'bg'], ['text', 'surface'], ['text', 'surface-2'], ['text', 'field'],
    ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-2'], ['muted', 'field'],
    ['aurora', 'bg'], ['aurora', 'surface'], ['aurora', 'surface-2'], ['aurora-hover', 'surface'],
    ['violet', 'surface'], ['violet', 'bg'],
    ['aurora-ink', 'aurora'], ['aurora-ink', 'aurora-hover'],
    ['bad', 'bg'], ['bad', 'surface'], ['ok', 'surface'], ['warn', 'surface'],
    ['on-bad', 'bad'], ['on-warn', 'warn'], ['on-ok', 'ok'], ['on-sun', 'sun'],
    ['placeholder', 'field'], ['sun', 'bg']
  ];
  const low = pairs.filter(([a, b]) => ratio(a, b) < 4.5).map(([a, b]) => a + ' on ' + b + ' = ' + ratio(a, b).toFixed(2));
  assert.deepEqual(low, [], 'pairs below 4.5:1');
});

test('controls, the focus ring and chart bars have at least 3 to 1 against what is behind them', () => {
  const pairs = [['field-line', 'field'], ['field-line', 'surface'], ['sun', 'bg'], ['sun', 'surface'], ['aurora', 'surface'],
    ['stage-lead', 'surface'], ['stage-qualified', 'surface'], ['stage-quote', 'surface'], ['stage-won', 'surface'], ['stage-lost', 'surface']];
  const low = pairs.filter(([a, b]) => ratio(a, b) < 3).map(([a, b]) => a + ' on ' + b + ' = ' + ratio(a, b).toFixed(2));
  assert.deepEqual(low, [], 'pairs below 3:1');
});

test('the contrast check can fail: a grey-on-grey pair is correctly measured as too low', () => {
  vars.__a = '#777777'; vars.__b = '#888888';
  assert.ok(ratio('__a', '__b') < 4.5);
  assert.ok(ratio('text', 'bg') > 12, 'light text on the night background is very readable');
});

// ---------------------------------------------------------------- rules from the prompt

test('the stylesheet loads nothing from outside and uses no downloaded fonts', () => {
  assert.equal(/@import/i.test(css), false);
  assert.equal(/@font-face/i.test(css), false);
  assert.equal(/https?:\/\//i.test(css), false);
  assert.equal(/url\(\s*["']?(?!data:)/i.test(css), false, 'no url() references');
  assert.match(css, /--font-head:[^;]*Georgia/);
  assert.match(css, /--font-body:\s*system-ui/);
});

test('motion: reduced-motion switches every animation and transition off', () => {
  const block = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css);
  assert.ok(block, 'a prefers-reduced-motion block exists');
  assert.match(block[1], /animation:\s*none\s*!important/);
  assert.match(block[1], /transition:\s*none\s*!important/);
  assert.match(css, /@keyframes drift/);
  assert.match(css, /@keyframes rise/);
});

test('the theme is dark, keyboard focus is styled, and !important is used only where it must be', () => {
  assert.match(css, /color-scheme:\s*dark/);
  assert.match(css, /:focus-visible[\s\S]*outline:\s*3px solid var\(--sun\)/);
  const important = (css.match(/[^;{}\n]*!important/g) || []).map((s) => s.trim());
  important.forEach((line) => assert.ok(/display: none|animation: none|transition: none|scroll-behavior: auto/.test(line), 'unexpected !important: ' + line));
});

test('tap targets: buttons and form controls ask for at least 44px', () => {
  assert.match(css, /button, \.button, \.btn \{[^}]*min-height: 44px/);
  assert.match(css, /input, select, textarea \{[^}]*min-height: 44px/);
  assert.match(css, /summary \{[^}]*min-height: 44px/);
  assert.match(css, /\.site-header nav a \{[^}]*min-height: 44px/);
});

// ---------------------------------------------------------------- the pages

test('every page uses the one shared stylesheet, nothing inline, and a strict style policy', () => {
  assert.ok(PAGES.length >= 6);
  for (const file of PAGES) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const links = html.match(/<link[^>]+rel="stylesheet"[^>]*>/gi) || [];
    assert.equal(links.length, 1, file + ' has exactly one stylesheet');
    assert.match(links[0], /href="northlight\.css"/, file);
    assert.equal(/<style[\s>]/i.test(html), false, file + ' has no inline <style>');
    assert.equal(/\sstyle="/i.test(html), false, file + ' has no style attribute');
    const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i.exec(html)[1];
    assert.match(policy, /style-src 'self'(;|$)/, file + ' style-src is only self');
    assert.equal(/unsafe-inline/.test(policy), false, file + ' policy has no unsafe-inline');
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'helpdesk.css')), false, 'the old helpdesk.css is gone');
});

test('every page has the same top bar with the page links, the current page marked, a skip link and a main landmark', () => {
  const links = ['helpdesk.html', 'crm.html', 'automation.html', 'troubleshoot.html', 'staff.html'];
  for (const file of PAGES) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const header = /<header class="site-header">[\s\S]*?<\/header>/.exec(html);
    assert.ok(header, file + ' has the top bar');
    links.forEach((l) => assert.ok(header[0].includes('href="' + l + '"'), file + ' links to ' + l));
    ['services', 'faq', 'contact'].forEach((a) => assert.ok(new RegExp('href="(index\\.html)?#' + a + '"').test(header[0]), file + ' links to #' + a));
    const marked = header[0].match(/aria-current="page"/g) || [];
    assert.equal(marked.length, 1, file + ' marks exactly one current page');
    assert.ok(header[0].includes('href="' + file + '"') && new RegExp('href="' + file.replace('.', '\\.') + '"[^>]*aria-current="page"').test(header[0]), file + ' marks itself');
    assert.match(html, /<a class="skip" href="#main">/, file + ' skip link');
    assert.match(html, /<main[^>]*id="main"/, file + ' main landmark');
    assert.match(html, /<footer>/, file + ' footer');
  }
});

test('every class the pages and scripts use for badges, tabs and tables is styled', () => {
  const used = ['badge', 'tabs', 'tablewrap', 'ticket', 'card', 'cards', 'button', 'small-btn', 'danger', 'secondary', 'errors', 'result', 'panel', 'learning', 'banner', 'denied', 'created', 'joiner', 'code', 'choices', 'chart-bar', 'chart-grid', 'chart-base', 'chart-tick', 'chart-count', 'chart-stage', 'glow', 'hero', 'lead', 'field', 'grid', 'site-header', 'brand', 'sep', 'skip', 't-issue', 't-meta', 't-head', 't-actions', 'overdue', 'prio-high', 'pending'];
  used.forEach((c) => assert.ok(new RegExp('\\.' + c + '\\b').test(css), '.' + c + ' has no rule in northlight.css'));
});

// ---------------------------------------------------------------- the prompt (module 9 slide)

test('ui-prompt.md has at least 150 words and answers all eight questions', () => {
  const words = prompt.match(/\S+/g).length;
  assert.ok(words >= 150, 'only ' + words + ' words');
  const headings = [...prompt.matchAll(/^## (\d)\. (.+)$/gm)].map((m) => m[1] + '. ' + m[2]);
  assert.deepEqual(headings, ['1. Who and what', '2. Mood words', '3. Colours', '4. Fonts', '5. Layout', '6. Pieces', '7. Motion', '8. Rules']);
});
