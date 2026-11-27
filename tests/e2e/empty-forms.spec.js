// Submitting an empty form must say clearly what is missing, and must not create anything.
const { test, expect } = require('@playwright/test');

test.describe('empty forms', () => {
  test('website contact form: summary, a message under every required field, focus, nothing saved', async ({ page }) => {
    await page.goto('index.html');
    await page.getByRole('button', { name: 'Send message' }).click();

    await expect(page.locator('#error-summary')).toBeVisible();
    await expect(page.locator('#error-title')).toHaveText('There are 5 problems with your message:');
    await expect(page.locator('#err-name')).toHaveText('Error: Enter your name.');
    await expect(page.locator('#err-email')).toHaveText('Error: Enter your email address.');
    await expect(page.locator('#err-topic')).toHaveText('Error: Choose what your message is about.');
    await expect(page.locator('#err-urgency')).toHaveText('Error: Choose how soon you need a reply.');
    await expect(page.locator('#err-message')).toHaveText('Error: Write a short message.');
    await expect(page.locator('#err-company'), 'company is optional').toBeHidden();
    await expect(page.locator('#name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#name')).toBeFocused();
    await expect(page.locator('#form-status')).toBeHidden();
    expect(await page.evaluate(() => localStorage.length), 'nothing was saved').toBe(0);

    // fixing a field clears its message
    await page.locator('#name').fill('Test Person');
    await expect(page.locator('#err-name')).toBeHidden();
    await expect(page.locator('#name')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('CRM: empty lead form lists what is missing and adds no lead', async ({ page }) => {
    await page.goto('crm.html');
    await expect(page.locator('#leads-table tbody tr')).toHaveCount(3);
    await page.locator('#tab-leads details.add summary').click();
    await page.locator('#lead-form button[type=submit]').click();
    const errors = page.locator('#lead-errors');
    await expect(errors).toBeVisible();
    await expect(errors.locator('li')).toHaveText([
      "Enter the lead's name.",
      'Enter the company name.',
      'Enter an email address.',
      'Choose where the lead came from.'
    ]);
    await expect(page.locator('#leads-table tbody tr')).toHaveCount(3);
  });

  test('CRM: converting without an amount says what to enter and converts nothing', async ({ page }) => {
    await page.goto('crm.html');
    await page.getByRole('button', { name: 'Convert lead Ivana Fiala' }).click();
    await page.locator('#convert-form button[type=submit]').click();
    await expect(page.locator('#convert-errors')).toContainText('Enter an amount (use 0 if it is not known yet).');
    await expect(page.locator('#count-leads')).toHaveText('3');
    await expect(page.locator('#count-accounts')).toHaveText('0');
  });

  test('CRM: empty opportunity form and empty case form', async ({ page }) => {
    await page.goto('crm.html');

    await page.locator('#tabbtn-opportunities').click();
    await page.locator('#tab-opportunities details.add summary').click();
    await page.locator('#opp-form button[type=submit]').click();
    await expect(page.locator('#opp-errors')).toContainText('There is no account yet. Convert a lead first.');
    await expect(page.locator('#opp-errors')).toContainText('Enter a name for the opportunity.');
    await expect(page.locator('#opp-errors')).toContainText('Enter an amount (use 0 if it is not known yet).');

    await page.locator('#tabbtn-cases').click();
    await page.locator('#tab-cases details.add summary').click();
    await page.locator('#s-due').fill('');
    await page.locator('#case-form button[type=submit]').click();
    await expect(page.locator('#case-errors')).toContainText('Describe the problem in a few words.');
    await expect(page.locator('#case-errors')).toContainText('Enter who reported the problem.');
    await expect(page.locator('#case-errors')).toContainText('Choose a due date and time.');
    await expect(page.locator('#cases-table tbody tr')).toHaveCount(1);
  });

  test('help desk: the browser stops an empty ticket with a validation message', async ({ page }) => {
    await page.goto('helpdesk.html');
    await expect(page.locator('#ticket-list li.ticket')).toHaveCount(5);
    await page.getByRole('button', { name: 'Create ticket' }).click();
    await expect(page.locator('#requester:invalid')).toHaveCount(1);
    await expect(page.locator('#requester')).toBeFocused();
    const info = await page.locator('#requester').evaluate((el) => ({ missing: el.validity.valueMissing, message: el.validationMessage }));
    expect(info.missing).toBe(true);
    expect(info.message.length, 'the browser has a message to show').toBeGreaterThan(0);
    await expect(page.locator('#ticket-list li.ticket'), 'no ticket was created').toHaveCount(5);
  });

  test('staff sign-in: the browser stops an empty form and the code step does not open', async ({ page }) => {
    await page.goto('staff.html');
    await page.getByRole('button', { name: 'Next: one-time code' }).click();
    await expect(page.locator('#username:invalid')).toHaveCount(1);
    await expect(page.locator('#username')).toBeFocused();
    const message = await page.locator('#username').evaluate((el) => el.validationMessage);
    expect(message.length).toBeGreaterThan(0);
    await expect(page.locator('#totp-form')).toBeHidden();
    await expect(page.locator('#session-section')).toBeHidden();
  });
});
