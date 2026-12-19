/**
 * Close-out check 3 (T-066): nothing sensitive stays in the browser after a working session, nor after signing out
 * (AC-34.5 across a session; PRD section 18 "Data in the browser"), through the Release build of the API, in Edge and
 * in Chrome.
 *
 * T-044 checked the browser's storage right after sign-in (e2e/thin-slice.spec.ts). Here a Manager first works for a
 * while, through the screens that take the most sensitive input: a receipt, a customer with notes, a new user with a
 * password, and a new password set for that user; then reads several lists. The token and the three passwords are then
 * looked for in every place a browser keeps data for a site: local storage, session storage, IndexedDB, cookies and
 * cache storage, read from inside the page and from Playwright's view of the profile; and in the address bar, the page
 * and the console. PRD 18 asks for more than "no secrets": "the front end stores nothing in the browser", so every
 * store must also be empty. The same is checked again after Sign out.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts. No order is sent, so the spec runs in the
 * ordinary `edge` and `chrome` projects. Every password is made up for this run.
 */
import { randomBytes } from 'node:crypto';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test, type BrowserChecks } from '../support/fixtures.ts';
import { createUser, expectSignInScreen, signInOnScreen } from '../support/session.ts';
import { expectLoaded, managerApi, screenTitle, today } from './closeOut.ts';

/** Everything the five browser stores hold for the site, read inside the page (this function runs in the browser). */
async function readStores(page: Page) {
  return page.evaluate(async () => {
    const local = Object.entries({ ...window.localStorage });
    const session = Object.entries({ ...window.sessionStorage });
    const indexedDb = (await window.indexedDB.databases()).map((database) => database.name ?? '');
    const cacheNames = await window.caches.keys();
    return { local, session, indexedDb, cookie: document.cookie, cacheNames };
  });
}

/**
 * AC-34.5, PRD 18: every store is empty, inside the page and in the profile, and no secret is in the address, the page
 * or the console. `secrets` are named so a failure says which one leaked, never what it is.
 */
async function expectNothingStored(
  page: Page,
  context: BrowserContext,
  browserChecks: BrowserChecks,
  secrets: Readonly<Record<string, string>>,
  when: string,
): Promise<void> {
  expect(await readStores(page), `${when}: the stores inside the page`).toEqual({
    local: [],
    session: [],
    indexedDb: [],
    cookie: '',
    cacheNames: [],
  });
  // Playwright's own view of the profile: its cookies, and each origin's local storage and IndexedDB.
  const profile = await context.storageState({ indexedDB: true });
  expect(profile.cookies, `${when}: cookies in the profile`).toEqual([]);
  expect(profile.origins, `${when}: local storage and IndexedDB in the profile`).toEqual([]);

  const pageText = await page.content();
  const profileText = JSON.stringify(profile);
  for (const [name, secret] of Object.entries(secrets)) {
    expect(page.url().includes(secret), `${when}: the ${name} is in the address bar`).toBe(false);
    expect(pageText.includes(secret), `${when}: the ${name} is in the page`).toBe(false);
    expect(profileText.includes(secret), `${when}: the ${name} is in the profile`).toBe(false);
    expect(
      browserChecks.consoleTexts.some((text) => text.includes(secret)),
      `${when}: the ${name} is in the console`,
    ).toBe(false);
  }
}

/** Opens a screen from the main menu and waits for its data (design 12.11), keeping the session in memory. */
async function openFromMenu(page: Page, entry: string, title = entry) {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: new RegExp(`^${entry}`) }).click();
  await expect(screenTitle(page)).toHaveText(title);
  await expectLoaded(page);
}

test.describe('Close-out: the browser keeps nothing (AC-34.5)', () => {
  // AC-34.5: "After signing in, the browser's local storage, session storage, IndexedDB, cookies and cache storage for
  // the front end's address hold no token and no API data, and the token never appears in the address bar, on the page
  // or in the browser console." Checked after a working session and again after Sign out (AC-34.4: "Sign out [...]
  // discards the token"). PRD section 18: "the front end stores nothing in the browser".
  test('AC-34.5, PRD 18: after a working session, and after Sign out, no store holds anything, and no secret shows', async ({
    page,
    context,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const unit = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const material = `Salt ${tag}`;
    await api.post('/api/v1/items', { name: material, type: 'RawMaterial', unitId: unit.id });
    const manager = await createUser(request, ['Manager']);

    // Sign in, keeping the token from the sign-in answer so it can be looked for. No check ever prints it.
    await page.goto('/sign-in');
    const signInAnswer = page.waitForResponse(
      (response) => response.url().endsWith('/api/v1/auth/sign-in') && response.request().method() === 'POST',
    );
    await signInOnScreen(page, manager);
    const { accessToken } = (await (await signInAnswer).json()) as { accessToken: string };
    expect(accessToken.length, 'the sign-in answer held a token').toBeGreaterThan(20);
    const main = page.getByRole('main');
    const banner = page.locator('.msg--success .msg__body');

    // A receipt (US-39).
    await openFromMenu(page, 'Record receipt', 'Record a receipt');
    const picker = page.getByRole('combobox', { name: 'Raw material' });
    await expect(picker).toBeEditable();
    await picker.fill(material);
    await picker.press('Enter');
    await page.getByLabel('Quantity').fill('12.5');
    await page.getByLabel('Receipt date').fill(today());
    await page.getByLabel('Note (optional)').fill(`Delivery note ${tag}`);
    await main.getByRole('button', { name: 'Record receipt' }).click();
    await expect(banner).toContainText(material);

    // A customer with notes (US-50).
    await openFromMenu(page, 'Customers');
    await main.getByRole('link', { name: 'Add customer' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill(`Deli Norte ${tag}`);
    await page.getByRole('textbox', { name: 'Notes (optional)' }).fill('Deliveries before 10:00,\nask for the kitchen.');
    await main.getByRole('button', { name: 'Add customer' }).click();
    await expect(banner).toContainText(`Deli Norte ${tag}`);

    // A new user with a password, then a new password for them (US-59).
    const firstPassword = `Pw-${randomBytes(9).toString('base64url')}-Aa1`;
    const secondPassword = `Pw-${randomBytes(9).toString('base64url')}-Bb2`;
    await openFromMenu(page, 'Users');
    await main.getByRole('link', { name: 'Add user' }).click();
    await page.getByLabel('Email').fill(`stored.nothing.${tag}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(firstPassword);
    await page.getByLabel('Password again').fill(firstPassword);
    await page.getByRole('group', { name: 'Roles' }).getByRole('checkbox', { name: 'Seller' }).check();
    await main.getByRole('button', { name: 'Add user' }).click();
    await expect(page).toHaveURL(/\/users\/[0-9a-f-]{36}$/);
    const passwordPanel = page.getByRole('region', { name: 'Password' });
    await passwordPanel.getByLabel('New password', { exact: true }).fill(secondPassword);
    await passwordPanel.getByLabel('New password again').fill(secondPassword);
    await passwordPanel.getByRole('button', { name: 'Set password' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Set password' }).click();
    await expect(banner).toHaveText('Password set. Tell the user to sign in with it and change it.');

    // Reading: lists of every area, API data on screen.
    for (const entry of ['Stock', 'Production orders', 'Complementary orders', 'Returns', 'Sales orders', 'Items', 'Units']) {
      await openFromMenu(page, entry);
    }
    await openFromMenu(page, 'Notifications');

    const secrets = {
      token: accessToken,
      "Manager's password": manager.password,
      "new user's first password": firstPassword,
      "new user's second password": secondPassword,
    };
    await expectNothingStored(page, context, browserChecks, secrets, 'after the working session');

    // Sign out: the sign-in screen, and still nothing kept.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expectSignInScreen(page);
    await expectNothingStored(page, context, browserChecks, secrets, 'after Sign out');
  });
});
