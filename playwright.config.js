// Playwright settings for the Northlight tests.
//
// Site address: set SITE_URL to test any address (for example the published site or a staging copy):
//   SITE_URL=https://byrtuskubus-collab.github.io/northlight-JB/ npx playwright test
// If SITE_URL is not set, a local static server (tests/static-server.js) is started on port 4173.
//
// Browser: by default Playwright's own Chromium. Set PW_CHANNEL=msedge (or chrome) to use an installed browser instead.

const { defineConfig, devices } = require('@playwright/test');

const LOCAL_URL = 'http://127.0.0.1:4173';
// Must end with "/" so that page names like "staff.html" resolve inside a project site such as .../northlight-JB/
const SITE_URL = (process.env.SITE_URL || LOCAL_URL).replace(/\/?$/, '/');
const channel = process.env.PW_CHANNEL || undefined;

module.exports = defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.js',
  timeout: 30000,
  expect: { timeout: 7000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],

  use: {
    baseURL: SITE_URL,
    channel,
    trace: 'retain-on-failure'
  },

  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'phone', use: { ...devices['Pixel 5'], channel } }
  ],

  // Only start the local server when no SITE_URL was given.
  webServer: process.env.SITE_URL ? undefined : {
    command: 'node tests/static-server.js',
    url: LOCAL_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 15000
  }
});
