/**
 * Settings for the end-to-end and accessibility tests (T-044; architecture 18 and 19; decisions #240, #247).
 * `npm run e2e` reads this file.
 *
 * **Playwright** is Microsoft's tool for testing a web page in a real browser. A test script opens the page, types,
 * clicks and reads it as a person would, through the browser's own remote-control interface. Unlike the Vitest tests,
 * which draw components in a simulated page (jsdom) with the API stubbed, these tests run the built front end in
 * Microsoft Edge and Google Chrome against the real API, so they can see what only a browser has: the real layout at
 * each window size, the Content-Security-Policy being enforced, the back-forward cache and the browser's storage.
 *
 * **No browser download.** Playwright can download its own builds of the browsers, but here it never does:
 * `channel: 'msedge'` and `channel: 'chrome'` tell it to drive the Edge and Chrome already installed on the machine
 * (Windows 11 has Edge; GitHub's Windows runners have both). Installing the npm packages downloads no browser either:
 * the packages have no install script, and browsers come only from the separate `playwright install` command, which
 * nothing here runs.
 *
 * **Projects.** A project is one complete pass over every test with its own settings. There are two: `edge` (the
 * browser PRD section 18 names first) and `chrome`. Each test runs once in each.
 *
 * **webServer.** Before the first test, Playwright runs a command that starts a server, waits until a check address
 * answers, and stops the server after the last test. Here that server is the Release build of the API, serving the
 * built front end, on a free local port and a throwaway database (e2e/support/start-api.ts explains how it can never
 * touch the owner's data, and e2e/support/testRun.ts how the temporary folder is made and deleted).
 */
import { defineConfig } from '@playwright/test';
import { prepareTestRun } from './e2e/support/testRun.ts';

// Chooses the port and makes the temporary folder in the runner; in a worker, reads what the runner chose. `await` at
// the top of a module is allowed in an ES module, which this project's files are ("type": "module" in package.json).
const run = await prepareTestRun();

// GitHub Actions sets CI=true on its runners.
const onCi = process.env.CI === 'true';

export default defineConfig({
  testDir: './e2e',
  // Tests and helpers are TypeScript; only *.spec.ts files are tests (e2e/support/ holds the helpers).
  testMatch: '**/*.spec.ts',
  // On CI a test left marked `test.only` would silently skip all the others, so it fails the run instead.
  forbidOnly: onCi,
  // No automatic retries: a test that fails once is reported, never hidden behind a second, lucky attempt.
  retries: 0,
  // Two tests at a time, everywhere (T-046 review, decision #311). Playwright's default is half the processor cores: 8
  // on the owner's 16-core machine. At 8, scripts\test.ps1 failed 4 of 58 tests, each an accessibility check at four
  // window sizes that ran past the 60-second limit, or a screen still loading, because 8 browsers and the one API
  // starved each other. At 4 all passed (slowest accessibility test 32 s); at 2 all passed in 1.7 minutes (slowest
  // 16 s). So the cause was contention, not a limit that is too short. GitHub's runners already get 2 by the default.
  workers: 2,
  // A whole test, a sign-in plus four window sizes of the accessibility check, takes a few seconds; this limit only
  // stops one that hangs.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // "list" prints one line per test as it finishes. No HTML report: it would open a browser window by itself.
  reporter: [['list']],
  // Screenshots and traces of failed tests go here (git-ignored; Playwright empties it at the start of each run).
  outputDir: './test-results',

  use: {
    baseURL: run.baseURL,
    // The desktop size of F-15; the accessibility check (e2e/support/accessibility.ts) also tries the other three.
    viewport: { width: 1280, height: 720 },
    // AC-37.5: the page's Content-Security-Policy is enforced as the owner's browser would enforce it. Playwright can
    // switch that off; it must not.
    bypassCSP: false,
    // English, the product's only language (Q103), so the browser's own words are the same on every machine.
    locale: 'en-US',
    // When a test fails, keep what helps to see why: a screenshot, and a trace (every step with the page at that
    // moment), viewable with "npx playwright show-trace". Both stay in test-results/ and hold only throwaway data.
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },

  projects: [
    { name: 'edge', use: { browserName: 'chromium', channel: 'msedge' } },
    { name: 'chrome', use: { browserName: 'chromium', channel: 'chrome' } },
  ],

  webServer: {
    command: 'node e2e/support/start-api.ts',
    // Playwright waits for this address to answer 200 before the first test. /health needs no token (decision #28).
    url: `${run.baseURL}/health`,
    // If something already answers on the chosen port, stop rather than test it: it would not be our API.
    reuseExistingServer: false,
    // The API's first start creates and migrates the database, which takes a few seconds.
    timeout: 120_000,
    // The API's normal log lines go to stdout and are hidden; its warnings and errors go to stderr and are shown.
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
