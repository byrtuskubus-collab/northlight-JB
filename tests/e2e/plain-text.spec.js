// Text that looks like HTML or script, typed into a form, must be shown as plain text and never run.
const { test, expect } = require('@playwright/test');

// If any of this were treated as HTML, an <img>, <b>, <i> or <script> element would appear,
// the onerror handler would set window.__pwned, and an alert could open.
const IMG = '<img src=x onerror="window.__pwned=1">';
const SCRIPT = '<script>window.__pwned=1</script>';
const INJECTED = 'img, script, b, i, iframe, object, embed';

// Watches a page for anything that means injected code ran.
function watch(page) {
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  return {
    async expectNothingRan() {
      expect(dialogs, 'no alert or confirm dialog opened').toEqual([]);
      expect(await page.evaluate(() => window.__pwned), 'injected code did not run').toBeUndefined();
    }
  };
}

async function expectPlain(page, container, text) {
  await expect(page.locator(container)).toContainText(text);
  await expect(page.locator(container).locator(INJECTED), 'no element was created from the typed text in ' + container).toHaveCount(0);
}

test.describe('typed HTML is shown as plain text', () => {
  test('website form -> success message, help desk, CRM and automation pages', async ({ page }) => {
    const w = watch(page);
    const NAME = '<i>Test</i> Person';
    const COMPANY = '<b>Evil</b> Corp';
    const MESSAGE = 'urgent ' + IMG + ' <b>bold</b> ' + SCRIPT;

    await page.goto('index.html');
    await page.locator('#name').fill(NAME);
    await page.locator('#email').fill('test.person@example.com');
    await page.locator('#company').fill(COMPANY);
    await page.locator('#topic').selectOption('brand');
    await page.locator('#urgency').selectOption('2');
    await page.locator('#message').fill(MESSAGE);
    await page.getByRole('button', { name: 'Send message' }).click();

    // the thank-you message repeats the name
    await expectPlain(page, '#form-status', 'Thank you, ' + NAME);
    await w.expectNothingRan();

    // help desk: requester and issue
    await page.goto('helpdesk.html');
    const ticket = page.locator('#ticket-list li.ticket', { hasText: 'Test' }).first();
    await expect(ticket.locator('.t-head strong')).toHaveText(NAME);
    await expect(ticket.locator('.t-issue')).toContainText(IMG);
    await expect(ticket.locator('.t-issue')).toContainText(SCRIPT);
    await expect(ticket.locator('.t-issue')).toContainText('<b>bold</b>');
    await expectPlain(page, '#ticket-list', IMG);
    await w.expectNothingRan();

    // CRM: lead name and company
    await page.goto('crm.html');
    await expectPlain(page, '#leads-table', NAME);
    await expectPlain(page, '#leads-table', COMPANY);
    await w.expectNothingRan();

    // automation: the alert subject and body, and the log
    await page.goto('automation.html');
    await expectPlain(page, '#outbox-table', 'URGENT website enquiry from ' + NAME);
    await expectPlain(page, '#outbox-table', IMG);
    await expectPlain(page, '#log-table', 'Created CRM lead');
    await w.expectNothingRan();
  });

  test('help desk form -> ticket list, also after a reload', async ({ page }) => {
    const w = watch(page);
    await page.goto('helpdesk.html');
    await page.locator('#requester').fill(IMG);
    await page.locator('#issue').fill(SCRIPT + '<b>bold</b>');
    await page.getByRole('button', { name: 'Create ticket' }).click();

    const ticket = page.locator('#ticket-list li.ticket', { hasText: 'onerror' });
    await expect(ticket).toHaveCount(1);
    await expect(ticket.locator('.t-head strong')).toHaveText(IMG);
    await expect(ticket.locator('.t-issue')).toHaveText(SCRIPT + '<b>bold</b>');
    await expect(page.locator('#ticket-list').locator(INJECTED)).toHaveCount(0);
    await w.expectNothingRan();

    await page.reload();    // drawn again from localStorage
    await expect(page.locator('#ticket-list li.ticket', { hasText: 'onerror' })).toHaveCount(1);
    await expect(page.locator('#ticket-list').locator(INJECTED)).toHaveCount(0);
    await w.expectNothingRan();
  });

  test('CRM form -> lead, convert message, accounts, contacts and account choices', async ({ page }) => {
    const w = watch(page);
    const NAME = '<b>Bold Lead</b>';
    await page.goto('crm.html');
    await page.locator('#tab-leads details.add summary').click();
    await page.locator('#l-name').fill(NAME);
    await page.locator('#l-company').fill(IMG);
    await page.locator('#l-email').fill('bold.lead@example.com');
    await page.locator('#l-source').selectOption('Website');
    await page.locator('#lead-form button[type=submit]').click();
    await expectPlain(page, '#leads-table', NAME);

    await page.getByRole('button', { name: 'Convert lead ' + NAME }).click();
    await page.locator('#c-amount').fill('100');
    await page.locator('#convert-form button[type=submit]').click();
    await expectPlain(page, '#convert-result', NAME);
    await expectPlain(page, '#convert-result', IMG);

    await page.locator('#tabbtn-accounts').click();
    await expectPlain(page, '#accounts-table', IMG);
    await page.locator('#tabbtn-contacts').click();
    await expectPlain(page, '#contacts-table', NAME);
    await page.locator('#tabbtn-opportunities').click();
    await expectPlain(page, '#opportunities-table', IMG);
    await expect(page.locator('#o-account option', { hasText: 'onerror' })).toHaveCount(1);
    await w.expectNothingRan();
  });
});
