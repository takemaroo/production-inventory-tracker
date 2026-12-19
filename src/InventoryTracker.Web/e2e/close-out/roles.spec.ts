/**
 * Close-out check 2 (T-066): screens by role, across every screen (US-36; AC-36.1 whole, AC-36.2; design 12.1, 12.10,
 * 13, 16.33), through the Release build of the API, in Edge and in Chrome.
 *
 * For each role combination AC-36.1 lists, a user with exactly those roles signs in; the test reads the main menu and
 * then opens every address of design 12.1 that none of those roles may open. Each must show 16.33 "Not allowed" and send
 * no request to the API at all: the screen is never drawn, so its data is never asked for (design 12.10).
 *
 * The table of addresses and roles below is written from design 12.1 and PRD 17.2, not imported from the front end's
 * route table (src/app/routes.tsx), so the test checks the product against the design rather than against itself.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts (no CSP violation, console error or request
 * to another origin). No order is sent, so the spec runs in the ordinary `edge` and `chrome` projects.
 */
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { signInAs, type Role } from '../support/session.ts';
import { openInApp, screenTitle } from './closeOut.ts';

const W: Role = 'Warehouse';
const P: Role = 'Production';
const M: Role = 'Manager';
const S: Role = 'Seller';
const all: readonly Role[] = [W, P, M, S];

// A record number and a user id of the right shape (architecture 17: a value of the wrong shape shows "Page not found"
// before any role check). No such records need to exist: a refused address must not even ask.
const userId = '5a7e0000-0000-4000-8000-000000000001';

/** Design 12.1: every screen address, with the roles that may open it (PRD 17.2). */
const screens: ReadonlyArray<readonly [address: string, roles: readonly Role[]]> = [
  ['/change-password', all],
  ['/stock', all],
  ['/receipts/new', [W, M]],
  ['/production-orders', [W, P, M]],
  ['/production-orders/new', [M]],
  ['/production-orders/12', [W, P, M]],
  ['/production-orders/12/send', [W, M]],
  ['/production-orders/12/complete', [P, M]],
  ['/production-orders/12/request-material', [P, M]],
  ['/complementary-orders', [W, P, M]],
  ['/complementary-orders/3', [W, P, M]],
  ['/complementary-orders/3/send', [W, M]],
  ['/returns', [W, P, M]],
  ['/returns/new', [M]],
  ['/returns/5', [W, P, M]],
  ['/notifications', [M]],
  ['/customers', [W, M, S]],
  ['/customers/new', [M, S]],
  ['/customers/4', [W, M, S]],
  ['/customers/4/edit', [M, S]],
  ['/sales-orders', [W, M, S]],
  ['/sales-orders/new', [M, S]],
  ['/sales-orders/2', [W, M, S]],
  ['/units', all],
  ['/units/1', all],
  ['/items', all],
  ['/items/new', [M]],
  ['/items/3', all],
  ['/items/3/edit', [M]],
  ['/items/7/recipe', [M]],
  ['/users', [M]],
  ['/users/new', [M]],
  [`/users/${userId}`, [M]],
];

/** AC-36.1, word for word: each combination and its menu, in the menu's order. */
const combinations: ReadonlyArray<{ readonly roles: readonly Role[]; readonly menu: readonly string[] }> = [
  {
    roles: [W],
    menu: ['Stock', 'Record receipt', 'Production orders', 'Complementary orders', 'Returns', 'Customers', 'Sales orders', 'Items', 'Units'],
  },
  { roles: [P], menu: ['Stock', 'Production orders', 'Complementary orders', 'Returns', 'Items', 'Units'] },
  { roles: [S], menu: ['Stock', 'Customers', 'Sales orders', 'Items', 'Units'] },
  {
    roles: [M],
    menu: [
      'Stock',
      'Record receipt',
      'Production orders',
      'Complementary orders',
      'Returns',
      'Notifications',
      'Customers',
      'Sales orders',
      'Items',
      'Units',
      'Users',
    ],
  },
  {
    roles: [P, S],
    menu: ['Stock', 'Production orders', 'Complementary orders', 'Returns', 'Customers', 'Sales orders', 'Items', 'Units'],
  },
];

/**
 * The main menu's entries, in order. The Manager's Notifications entry carries the unread count, "Notifications (3)"
 * (design 13), which depends on what other tests of the run did, so the count is taken off.
 */
async function menuEntries(page: Page): Promise<string[]> {
  const names = await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link').allInnerTexts();
  return names.map((name) => name.trim().replace(/^Notifications \(\d[\d,]*\)$/, 'Notifications'));
}

test.describe('Close-out: screens by role (AC-36.1, AC-36.2)', () => {
  for (const combination of combinations) {
    const label = combination.roles.join(' and ');
    const refused = screens.filter(([, roles]) => !roles.some((role) => combination.roles.includes(role)));

    // AC-36.1: "The menu shows exactly the screens of the 17.2 table that at least one of the user's roles can open",
    // with this combination's list. AC-36.2: "Opening the address of a screen that none of the user's roles can open
    // shows 'Your roles do not allow this screen.' with a link to Stock, and none of that screen's data." Here: every
    // such address of design 12.1, with no request to the API.
    const refusals = refused.length === 0 ? 'every address allowed' : `Not allowed with no request on ${refused.length} addresses`;
    test(`AC-36.1, AC-36.2: ${label}: the menu, and ${refusals}`, async ({ page, request }) => {
      await signInAs(page, request, combination.roles);
      expect(await menuEntries(page)).toEqual(combination.menu);

      // Every request the page makes from here on, to the API or anywhere else.
      const apiRequests: string[] = [];
      page.on('request', (sent) => {
        if (new URL(sent.url()).pathname.startsWith('/api/')) {
          apiRequests.push(`${sent.method()} ${sent.url()}`);
        }
      });

      for (const [address] of refused) {
        await test.step(address, async () => {
          const before = apiRequests.length;
          await openInApp(page, address);
          await expect(screenTitle(page)).toHaveText('Not allowed');
          await expect(page.getByRole('main').getByText('Your roles do not allow this screen.', { exact: true })).toBeVisible();
          await expect(page.getByRole('main').getByRole('link', { name: 'Go to Stock' })).toBeVisible();
          // Design 16.33: no entry is current on Not allowed.
          await expect(page.getByRole('navigation', { name: 'Main menu' }).locator('[aria-current="page"]')).toHaveCount(0);
          // A request sent as the screen opens would have left by now: the screen draws only after its read is sent.
          // A short extra wait catches one sent a moment later (an effect after drawing).
          await page.waitForTimeout(200);
          expect(apiRequests.slice(before), `requests sent on opening ${address}`).toEqual([]);
        });
      }

      // The menu is the same after all that: the role check changed nothing.
      expect(await menuEntries(page)).toEqual(combination.menu);
    });
  }
});
