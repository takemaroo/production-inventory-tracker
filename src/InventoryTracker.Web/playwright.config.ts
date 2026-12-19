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
 * **Projects.** A project is one pass over a set of tests with its own settings. There are two browsers: Edge (the
 * browser PRD section 18 names first) and Chrome, and each test runs once in each. The specs that send an order have a
 * pair of projects of their own, so no two of them ever run at the same time (decision #324, `orderSendingSpecs`).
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

/**
 * The specs that put an order in production (decision #324). Only one production order may be InProduction at a time
 * (AC-15.10), and every test of a run shares one database, so two of these running at the same moment would refuse each
 * other's send ("Order #N is in production. ..."). They are therefore kept out of the `edge` and `chrome` projects and
 * run in two projects of their own, below, each with one worker, Chrome's starting only after Edge's has finished: at
 * most one of them runs at any moment in the whole run. Each such spec also ends with no order in production, sent or
 * not, through `cancelOrdersInProduction` (e2e/support/ordersInProduction.ts), so the next one can send.
 *
 * To add a spec that sends (T-054's complete-order.spec.ts, say): add its file name here, and call
 * `cancelOrdersInProduction` in its `test.afterEach`, as e2e/send-materials.spec.ts does. Nothing else changes.
 */
const orderSendingSpecs = [
  '**/send-materials.spec.ts',
  '**/complete-order.spec.ts',
  '**/request-material.spec.ts',
  '**/complementary-orders.spec.ts',
  '**/send-complementary.spec.ts',
  '**/notifications.spec.ts',
  '**/close-out/*.sends-orders.spec.ts',
];

/** Edge and Chrome as the two browsers of every run (decisions #247, #277). */
const edge = { browserName: 'chromium', channel: 'msedge' } as const;
const chrome = { browserName: 'chromium', channel: 'chrome' } as const;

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

  // Every test runs in Edge and in Chrome. The specs that send an order run in the last two projects, one test at a
  // time across the whole run (see orderSendingSpecs above): `workers: 1` keeps each of those projects to one test at
  // a time, and `dependencies` starts Chrome's only once Edge's has finished. The other projects run beside them as
  // before, within the two workers; none of their tests sends an order. If an Edge send spec fails, Playwright skips
  // Chrome's ("did not run"), and the run fails on the Edge failure.
  // Running one browser with `npx playwright test --project=edge` (or `--project=chrome`) on its own therefore skips the
  // order-sending specs. Add `--project=edge-sends-orders` (or `--project=chrome-sends-orders`, which also runs Edge's
  // first, its dependency) to include them; `npm run e2e` runs every project.
  projects: [
    { name: 'edge', testIgnore: orderSendingSpecs, use: edge },
    { name: 'chrome', testIgnore: orderSendingSpecs, use: chrome },
    { name: 'edge-sends-orders', testMatch: orderSendingSpecs, workers: 1, use: edge },
    {
      name: 'chrome-sends-orders',
      testMatch: orderSendingSpecs,
      workers: 1,
      dependencies: ['edge-sends-orders'],
      use: chrome,
    },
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
