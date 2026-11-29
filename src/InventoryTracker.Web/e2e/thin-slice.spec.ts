/**
 * The thin slice in a real browser (T-044): sign in, then Stock, through the Release build of the API, in Edge and in
 * Chrome (the two projects of playwright.config.ts). Each test names the criterion it proves.
 *
 * Every test here, like every end-to-end test, also runs the browser checks of e2e/support/fixtures.ts: it fails on
 * any Content-Security-Policy violation (AC-37.5), console error, or request to another origin (AC-37.8).
 */
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { expectAccessibleAtEverySize, type WindowSize } from './support/accessibility.ts';
import { expect, test, type BrowserChecks } from './support/fixtures.ts';
import { requiredVariable, runVariables } from './support/runSettings.ts';
import { createUser, expectSignInScreen, signInAs, signInOnScreen } from './support/session.ts';
import { addStockItems } from './support/stockData.ts';

/** The Stock screen's h1 (design 16.3). */
function stockHeading(page: Page) {
  return page.getByRole('heading', { level: 1, name: 'Stock' });
}

/**
 * Opens the menu panel when the window is narrower than 1024 px (design 13), for the accessibility check of the panel.
 * Returns false at 1024 px and up, where the menu is a column and there is no panel: the check skips that size.
 */
function openMenuPanel(page: Page) {
  return async (size: WindowSize): Promise<boolean> => {
    if (size.width >= 1024) {
      return false;
    }
    const closeMenu = page.getByRole('button', { name: 'Close menu' });
    if (!(await closeMenu.isVisible())) {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
    }
    await expect(closeMenu).toBeFocused();
    return true;
  };
}

test.describe('thin slice: sign in, then Stock', () => {
  // PRD section 18 (the accessibility checker, no critical or serious problem; every width), F-15 (360 by 640,
  // 768 by 1024, 1280 by 720) and design 19 (200% zoom, 640 by 360); architecture 18; decision #240.
  test('PRD 18 and F-15: the sign-in screen, Stock and the menu panel pass the accessibility check at every size', async ({
    page,
    request,
  }) => {
    const items = await addStockItems(request);
    // A Manager sees every menu entry and the Notifications link (AC-36.1), so the check covers the fullest frame.
    const manager = await createUser(request, ['Manager']);

    // AC-34.1: the front end's address, not signed in, shows the sign-in screen.
    await page.goto('/');
    await expectSignInScreen(page);
    await expectAccessibleAtEverySize(page, 'Sign in');

    // AC-34.2: signing in opens Stock, here with real rows (a raw material and a finished product, whose "-" cells
    // matter at every width: AC-38.1).
    await signInOnScreen(page, manager);
    await expect(page.getByRole('cell', { name: new RegExp(items.rawMaterial) })).toBeVisible();
    await expect(page.getByRole('cell', { name: new RegExp(items.finishedProduct) })).toBeVisible();
    await expectAccessibleAtEverySize(page, 'Stock');

    // Design 13: below 1024 px the menu is a panel over the screen; it must pass too.
    await expectAccessibleAtEverySize(page, 'Stock, with the menu panel open', { prepare: openMenuPanel(page) });
  });

  // AC-34.4: "Sign out shows the sign-in screen and discards the token. Afterwards, the browser's Back control shows the
  // sign-in screen, not the earlier screens or their data." Here with Playwright's usual browser settings, in which the
  // back-forward cache is off; the next group repeats it with the cache on.
  test('AC-34.4: after Sign out, Back shows the sign-in screen, not Stock or its data', async ({ page, request }) => {
    await expectBackAfterSignOutShowsSignIn(page, request);
  });

  // AC-34.5: "After signing in, the browser's local storage, session storage, IndexedDB, cookies and cache storage for
  // the front end's address hold no token and no API data, and the token never appears in the address bar, on the
  // page or in the browser console."
  test('AC-34.5: after sign-in the browser stores nothing, and the token is not in the address, the page or the console', async ({
    page,
    context,
    request,
    browserChecks,
  }) => {
    const items = await addStockItems(request);
    const user = await createUser(request, ['Warehouse']);
    await page.goto('/sign-in');

    // The token, read from the sign-in answer itself, so the checks below can look for it. It is a throwaway token of
    // the throwaway API, and no check prints it: each compares to true or false only.
    const signInAnswer = page.waitForResponse(
      (response) => response.url().endsWith('/api/v1/auth/sign-in') && response.request().method() === 'POST',
    );
    await signInOnScreen(page, user);
    const { accessToken } = (await (await signInAnswer).json()) as { accessToken: string };
    expect(accessToken.length, 'the sign-in answer held a token').toBeGreaterThan(20);
    await expect(page.getByRole('cell', { name: new RegExp(items.rawMaterial) })).toBeVisible();

    // The five kinds of storage, read inside the page (this code runs in the browser).
    const stored = await page.evaluate(async () => ({
      localStorage: window.localStorage.length,
      sessionStorage: window.sessionStorage.length,
      indexedDb: (await window.indexedDB.databases()).map((database) => database.name ?? ''),
      cookie: document.cookie,
      cacheStorage: await window.caches.keys(),
    }));
    expect(stored).toEqual({ localStorage: 0, sessionStorage: 0, indexedDb: [], cookie: '', cacheStorage: [] });

    // The same from outside the page: Playwright's view of the profile's cookies, local storage and IndexedDB.
    const profile = await context.storageState({ indexedDB: true });
    expect(profile.cookies).toEqual([]);
    expect(profile.origins).toEqual([]);

    // The token is nowhere a person (or the next user of a shared computer) could see it.
    expect(page.url().includes(accessToken), 'the token is in the address bar').toBe(false);
    expect((await page.content()).includes(accessToken), 'the token is in the page').toBe(false);
    expect(
      browserChecks.consoleTexts.some((text) => text.includes(accessToken)),
      'the token is in the browser console',
    ).toBe(false);
  });

  // AC-34.5: "Reloading the page, opening the front end in a second tab, or closing and reopening the browser shows the
  // sign-in screen (Q106)." The token lived only in the page's memory, so none of these can find it.
  test('AC-34.5: reloading, a second tab and a restarted browser each show the sign-in screen', async ({
    page,
    context,
    request,
    browserChecks,
  }, testInfo) => {
    const user = await signInAs(page, request, ['Seller']);

    // Reloading: a new document, an empty memory.
    await page.reload();
    await expectSignInScreen(page);
    // AC-34.1: Stock, the screen that was open, is remembered in the address, and opens after signing in again.
    expect(new URL(page.url()).searchParams.get('return')).toBe('/stock');

    // A second tab, in the same browser profile, while the first is signed in again.
    await signInOnScreen(page, user);
    const secondTab = await context.newPage();
    await secondTab.goto('/stock');
    await expectSignInScreen(secondTab);
    await expect(stockHeading(page)).toBeVisible();

    // Closing and reopening the browser. A "persistent" context keeps its profile in a folder, as an installed browser
    // does; closing it and launching again on the same folder is a browser restart. The folder is inside the run's
    // temporary folder, so it is deleted at the end of the run even if this test fails half-way.
    const profileFolder = path.join(requiredVariable(runVariables.runFolder), `browser-profile-${randomBytes(4).toString('hex')}`);
    mkdirSync(profileFolder);
    const launch = async (): Promise<BrowserContext> => {
      const restarted = await chromium.launchPersistentContext(profileFolder, {
        channel: testInfo.project.use.channel,
        baseURL: testInfo.project.use.baseURL,
        viewport: { width: 1280, height: 720 },
      });
      await browserChecks.watch(restarted);
      return restarted;
    };
    try {
      const firstStart = await launch();
      const firstPage = firstStart.pages()[0] ?? (await firstStart.newPage());
      await firstPage.goto('/sign-in');
      await signInOnScreen(firstPage, user);
      await firstStart.close();

      const secondStart = await launch();
      const secondPage = secondStart.pages()[0] ?? (await secondStart.newPage());
      await secondPage.goto('/stock');
      await expectSignInScreen(secondPage);
      await secondStart.close();
    } finally {
      rmSync(profileFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });

  // AC-37.5: "Every response that delivers the front end's pages carries a Content-Security-Policy header that
  // contains at least default-src 'self', script-src 'self', object-src 'none', base-uri 'none', frame-ancestors 'none'
  // and form-action 'self', and connect-src 'self'. No directive contains *, http:, https: or data: as a script source,
  // and script-src contains neither 'unsafe-inline' nor 'unsafe-eval'. [...] During the acceptance tests the browser
  // reports no Content-Security-Policy violation." The last sentence is checked after every test by the fixture.
  test('AC-37.5: every page carries the Content-Security-Policy, the browser enforces it, and nothing violates it', async ({
    page,
    request,
    browserChecks,
  }) => {
    // The page as served for the root, the sign-in screen and a screen address (A-1: each answers index.html).
    for (const address of ['/', '/sign-in', '/stock', '/production-orders/12']) {
      const response = await page.goto(address);
      expect(response?.status(), `GET ${address}`).toBe(200);
      const policy = parsePolicy((await response?.headerValue('content-security-policy')) ?? '');
      expectPolicyMeetsAc375(policy, address);
    }

    // The policy is enforced, not only sent: the browser refuses a style element written into the page (style-src
    // 'self' allows only the stylesheet file, design 17) and reports it twice: as a violation event and as a console
    // error ("Refused to apply inline style..."). Both are taken out of the findings once seen, so the fixture's own
    // check afterwards sees only what the front end did.
    await page.goto('/sign-in');
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = 'body { outline: 1px solid red; }';
      document.head.append(style);
    });
    const planted: string[] = [];
    await expect
      .poll(() => {
        planted.push(...browserChecks.takeFindings().map((finding) => finding.kind));
        return planted;
      })
      .toEqual(expect.arrayContaining(['csp-violation', 'console-error']));

    // The whole slice under the policy: sign-in, Stock with rows, a filter, Refresh. Any refusal fails the test.
    await addStockItems(request);
    const user = await createUser(request, ['Production']);
    await signInOnScreen(page, user);
    await page.getByLabel('Type').selectOption('RawMaterial');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/itemType=RawMaterial/);
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(stockHeading(page)).toBeVisible();
  });

  // AC-37.8: "The front end loads nothing from any other address (no scripts, styles, fonts or images from a CDN) and
  // sends no analytics or error reports anywhere. During the acceptance tests, the browser's network log shows requests
  // to the front end's own address only." Every test's network log is checked by the fixture; this one walks the
  // whole slice and also shows the log really holds the page, its files and the API calls.
  test('AC-37.8: every request the browser makes goes to the front end\'s own address', async ({
    page,
    request,
    baseURL,
    browserChecks,
  }) => {
    await addStockItems(request);
    const user = await createUser(request, ['Warehouse']);
    await page.goto('/');
    await expectSignInScreen(page);
    await signInOnScreen(page, user);
    await page.getByLabel('Type').selectOption('FinishedProduct');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/itemType=FinishedProduct/);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expectSignInScreen(page);

    const requests = browserChecks.requests;
    const own = (pattern: RegExp) => requests.some((line) => pattern.test(line));
    expect(own(/^GET .+\/assets\/[^/]+\.js$/), 'the script was requested').toBe(true);
    expect(own(/^GET .+\/assets\/[^/]+\.css$/), 'the stylesheet was requested').toBe(true);
    expect(own(/^POST .+\/api\/v1\/auth\/sign-in$/), 'the sign-in was sent').toBe(true);
    expect(own(/^GET .+\/api\/v1\/stock\?/), 'Stock was read').toBe(true);
    const elsewhere = requests.filter((line) => !line.split(' ')[1]?.startsWith(`${baseURL}/`));
    expect(elsewhere, 'requests to any other address').toEqual([]);
  });
});

// AC-34.4 with the back-forward cache on (architecture 15, risk 23.2). Playwright normally starts Chromium browsers
// with the switch --disable-back-forward-cache; without it, Edge and Chrome behave as the owner's do. The cache keeps
// a page that was left, its memory included, and shows it again on Back without loading it. Two guards in
// src/session/session.ts cover it: a session end blanks the page before leaving, and a page restored from the cache
// (the browser's `pageshow` event with `persisted` true) is replaced at once by the sign-in screen. Playwright starts
// one browser per worker with fixed options, so these tests start a second browser of their own, without that switch.
test.describe('thin slice with the back-forward cache on', () => {
  test('AC-34.4: after Sign out, Back shows the sign-in screen, also with the back-forward cache on', async ({
    request,
    browserChecks,
  }, testInfo) => {
    await withBackForwardCache(testInfo, browserChecks, async (page) => {
      await expectBackAfterSignOutShowsSignIn(page, request);
    });
  });

  // Risk 23.2, the guard itself: a signed-in Stock page that was left for another page (here /health) really is kept
  // in the cache and shown again by Back, and the guard then replaces it with the sign-in screen, so its data does not
  // stay on screen.
  test('AC-34.4: a Stock page restored by Back from the back-forward cache is replaced by the sign-in screen', async ({
    request,
    browserChecks,
  }, testInfo) => {
    await withBackForwardCache(testInfo, browserChecks, async (page, context) => {
      // Each `pageshow` event of every page, with its path and whether it came from the cache, reported to the test.
      const shows: string[] = [];
      await context.exposeBinding('__inventoryTrackerE2ePageShow', (_source, shownPath: string, persisted: boolean) => {
        shows.push(`${shownPath} ${persisted ? 'restored' : 'loaded'}`);
      });
      await context.addInitScript(() => {
        window.addEventListener('pageshow', (event) => {
          const report = (window as unknown as Record<string, (shownPath: string, persisted: boolean) => void>)
            .__inventoryTrackerE2ePageShow;
          report?.(window.location.pathname, event.persisted);
        });
      });

      const items = await addStockItems(request);
      await signInAs(page, request, ['Warehouse']);
      await expect(page.getByRole('cell', { name: new RegExp(items.rawMaterial) })).toBeVisible();

      await page.goto('/health');
      await page.goBack();

      await expectSignInScreen(page);
      await expect(page.getByText(items.rawMaterial)).toHaveCount(0);
      // Proof that the cache was in play: the Stock page came back from it (persisted), and was then replaced.
      expect(shows).toContain('/stock restored');
    });
  });
});

/**
 * Runs `steps` in a browser of the test's project (Edge or Chrome) started with its back-forward cache on, in a new
 * profile with the run's address, watched by the browser checks like every other page. The browser is closed after.
 */
async function withBackForwardCache(
  testInfo: TestInfo,
  browserChecks: BrowserChecks,
  steps: (page: Page, context: BrowserContext) => Promise<void>,
): Promise<void> {
  const browser = await chromium.launch({
    channel: testInfo.project.use.channel,
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  });
  try {
    const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL, viewport: { width: 1280, height: 720 } });
    await browserChecks.watch(context);
    await steps(await context.newPage(), context);
  } finally {
    await browser.close();
  }
}

/**
 * AC-34.4, the shared steps: sign in on a Stock screen with rows, apply a filter (so there is a history entry inside
 * the app), sign out, then press Back. The sign-in screen must show, without the screen or any of its data.
 */
async function expectBackAfterSignOutShowsSignIn(page: Page, request: Parameters<typeof addStockItems>[0]) {
  const items = await addStockItems(request);
  const user = await createUser(request, ['Warehouse']);

  // AC-34.1: Stock's address, not signed in, shows the sign-in screen, and Stock after signing in.
  await page.goto('/stock');
  await expectSignInScreen(page);
  await signInOnScreen(page, user);
  await expect(page.getByRole('cell', { name: new RegExp(items.rawMaterial) })).toBeVisible();
  await page.getByLabel('Type').selectOption('RawMaterial');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/itemType=RawMaterial/);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expectSignInScreen(page);
  expect(new URL(page.url()).pathname).toBe('/sign-in');

  await page.goBack();
  await expectSignInScreen(page);
  await expect(stockHeading(page)).toHaveCount(0);
  await expect(page.getByText(items.rawMaterial)).toHaveCount(0);
}

/** A Content-Security-Policy header as a map from directive name to its sources, in order. */
type Policy = ReadonlyMap<string, readonly string[]>;

/** Splits a policy header into directives ("script-src 'self'" becomes script-src with ["'self'"]). */
function parsePolicy(header: string): Policy {
  const policy = new Map<string, readonly string[]>();
  for (const part of header.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name !== undefined && name !== '') {
      policy.set(name.toLowerCase(), sources);
    }
  }
  return policy;
}

/** Checks one page's policy against every rule AC-37.5 states (see the test above). */
function expectPolicyMeetsAc375(policy: Policy, address: string): void {
  const required: ReadonlyArray<readonly [string, string]> = [
    ['default-src', "'self'"],
    ['script-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['frame-ancestors', "'none'"],
    ['form-action', "'self'"],
    ['connect-src', "'self'"],
  ];
  for (const [directive, source] of required) {
    expect(policy.get(directive) ?? [], `${address}: ${directive}`).toContain(source);
  }
  // Script sources are script-src, and default-src where script-src would fall back to it.
  for (const directive of ['script-src', 'default-src']) {
    const sources = (policy.get(directive) ?? []).map((source) => source.toLowerCase());
    for (const forbidden of ['*', 'http:', 'https:', 'data:', "'unsafe-inline'", "'unsafe-eval'"]) {
      expect(sources, `${address}: ${directive} must not allow ${forbidden}`).not.toContain(forbidden);
    }
  }
  // style-src may hold 'unsafe-inline' only with a tech-lead decision and security-reviewer's acceptance; there is none
  // (architecture 14), so it must not.
  expect(policy.get('style-src') ?? [], `${address}: style-src`).not.toContain("'unsafe-inline'");
}
