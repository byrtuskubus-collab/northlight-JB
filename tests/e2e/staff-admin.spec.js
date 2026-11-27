// Only active IT staff may open the admin section of staff.html.
// Users sign in through the real page: password, then a one-time code. The demo credentials are read from the
// page's own demo data (window.Staff.DEMO), so no password is written in this file.
const { test, expect } = require('@playwright/test');

// On the first visit the page prepares the demo accounts with PBKDF2 (deliberately slow hashing). On a busy
// machine or a slow connection that can take several seconds, so wait for it instead of racing it.
const SETUP = { timeout: 30000 };

async function signIn(page, username) {
  await page.goto('staff.html');
  await expect(page.locator('#demo-accounts table'), 'demo accounts are ready').toHaveCount(1, SETUP);
  const demo = await page.evaluate((u) => {
    const d = window.Staff.DEMO.find((x) => x.username === u);
    return { password: d.password, secret: d.secret, group: d.group };
  }, username);

  await page.locator('#username').fill(username);
  await page.locator('#password').fill(demo.password);
  await page.getByRole('button', { name: 'Next: one-time code' }).click();
  await expect(page.locator('#totp-form')).toBeVisible(SETUP);

  const code = await page.evaluate((s) => window.Staff.totpAt(s, Date.now(), 6), demo.secret);
  await page.locator('#code').fill(code);
  await page.locator('#totp-form button[type=submit]').click();
  await expect(page.locator('#session-section')).toBeVisible(SETUP);
  return demo.group;
}

const NON_IT = ['alice.example', 'bob.sample', 'carol.test', 'dan.demo'];

test.describe('admin section on staff.html', () => {
  for (const user of NON_IT) {
    test(`${user} (not IT) cannot see the admin section`, async ({ page }) => {
      const group = await signIn(page, user);
      expect(['Design', 'Sales']).toContain(group);
      await expect(page.locator('#welcome')).toContainText(group);

      await page.getByRole('button', { name: 'Admin (IT only)' }).click();
      const admin = page.locator('#admin-view');
      await expect(admin).toBeVisible();
      await expect(admin).toContainText('Access denied');
      await expect(admin).toContainText('only for active members of the IT group');

      // nothing from the real admin section is on the page, not even hidden
      await expect(admin.locator('button')).toHaveCount(0);
      await expect(admin.locator('form')).toHaveCount(0);
      await expect(admin.locator('table')).toHaveCount(0);
      await expect(admin).not.toContainText('Joiner');
      await expect(admin).not.toContainText('Leaver');
      await expect(admin).not.toContainText('Audit log');
      await expect(admin).not.toContainText('eve.placeholder');
      await expect(page.locator('#home-view')).toBeHidden();
    });
  }

  test('carol.test (Sales) sees no admin controls anywhere on the page', async ({ page }) => {
    await signIn(page, 'carol.test');
    await page.getByRole('button', { name: 'Admin (IT only)' }).click();
    await expect(page.getByRole('button', { name: /as leaver/i })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Audit log' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Joiner' })).toHaveCount(0);
  });

  test('eve.placeholder (IT) can open it, so the checks above are meaningful', async ({ page }) => {
    const group = await signIn(page, 'eve.placeholder');
    expect(group).toBe('IT');
    await page.getByRole('button', { name: 'Admin (IT only)' }).click();
    const admin = page.locator('#admin-view');
    await expect(admin).toContainText('Accounts');
    await expect(admin).toContainText('Joiner');
    await expect(admin).toContainText('Audit log');
    await expect(admin.locator('form.joiner')).toHaveCount(1);
    await expect(admin.getByRole('button', { name: /as leaver/i }).first()).toBeVisible();
    await expect(admin).not.toContainText('Access denied');
  });

  test('after signing out, the signed-in area is gone again', async ({ page }) => {
    await signIn(page, 'carol.test');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.locator('#session-section')).toBeHidden();
    await expect(page.locator('#pw-form')).toBeVisible();
  });
});
