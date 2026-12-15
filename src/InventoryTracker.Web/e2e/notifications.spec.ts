/**
 * Notifications and the unread count in a real browser (T-059; US-49, design 16.17 and 13), through the Release build
 * of the API, in Edge and in Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8).
 *
 * **This spec puts an order in production.** AC-49.4's example completes order N as in PRD worked example A, so the
 * order must first be sent. Only one order may be in production at a time (AC-15.10) and every test of the run shares
 * one database, so playwright.config.ts runs it in the `edge-sends-orders` and `chrome-sends-orders` projects, one test
 * at a time across the whole run (`orderSendingSpecs`, decision #324), and `test.afterEach` cancels any order it left
 * in production, whether the test passed or not. That also makes the count exact: notifications come only from sending
 * specs (a completion, a complementary request, a cancellation in production), and none of them runs beside this one.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { cancelOrdersInProduction } from './support/ordersInProduction.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What {@link seedExampleA} adds. */
interface Seeded {
  readonly orderNumber: number;
  /** Completes the order as in example A (1,001 Bag produced, 4 kg of Cheese left), through the API. */
  readonly complete: () => Promise<void>;
}

/**
 * Adds, through the API as the first Manager, PRD AC-20.5's worked example A up to the completion, as
 * e2e/complete-order.spec.ts does: kg and Bag; Cheese with 1,200 kg received; Shredded cheese 1 kg bag with 1 kg of
 * Cheese per Bag; 5 kg of free leftover; order N for 1,000 Bag sent with 995 kg; a complementary order of 20 kg,
 * requested (which notifies the Managers), approved and sent. Names are unique to the run.
 */
async function seedExampleA(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function call(method: 'post' | 'put', path: string, data: object | undefined, status: number) {
    const response = await request[method](path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `${method.toUpperCase()} ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  }
  const kgUnit = await call('post', '/api/v1/units', { name: `kg ${tag}` }, 201);
  const bagUnit = await call('post', '/api/v1/units', { name: `Bag ${tag}` }, 201);
  const cheese = await call('post', '/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const product = await call(
    'post',
    '/api/v1/items',
    { name: `Shredded cheese 1 kg bag ${tag}`, type: 'FinishedProduct', unitId: bagUnit.id },
    201,
  );
  await call('put', `/api/v1/items/${product.id}/recipe`, { lines: [{ itemId: cheese.id, amountPerUnit: 1 }] }, 200);
  const receiptDate = new Date().toISOString().slice(0, 10);
  await call('post', '/api/v1/receipts', { itemId: cheese.id, quantity: 1200, receiptDate }, 201);
  await call(
    'post',
    '/api/v1/adjustments',
    { itemId: cheese.id, location: 'ProductionStorage', quantity: 5, reason: 'End-to-end free leftover' },
    201,
  );
  const order = await call('post', '/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 }, 201);
  await call('post', `/api/v1/production-orders/${order.number}/send`, { lines: [{ itemId: cheese.id, quantity: 995 }] }, 200);
  const extra = await call(
    'post',
    `/api/v1/production-orders/${order.number}/complementary-orders`,
    { reason: 'End-to-end example A', lines: [{ itemId: cheese.id, requestedAmount: 20 }] },
    201,
  );
  await call('post', `/api/v1/complementary-orders/${extra.number}/approve`, undefined, 200);
  await call('post', `/api/v1/complementary-orders/${extra.number}/send`, { lines: [{ itemId: cheese.id, quantity: 20 }] }, 200);
  return {
    orderNumber: order.number,
    // AC-20.5: 1,001 Bag produced, 4 kg of Cheese left, with the reason a leftover needs (AC-43.4).
    complete: async () => {
      await call(
        'post',
        `/api/v1/production-orders/${order.number}/complete`,
        { producedQuantity: 1001, lines: [{ itemId: cheese.id, leftover: 4 }], reason: 'Last bag line jammed' },
        200,
      );
    },
  };
}

test.describe('Notifications (US-49, design 16.17)', () => {
  // Decision #324: no order is left in production for the next spec that sends, whatever happened in the test.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
  });

  // AC-49.4 (AC-20.5): after order N is completed as in worked example A, the Manager's unread count rises by 2 and the
  // list shows one OutputVariance and one LeftoverAtCompletion notification for order N. AC-49.3, AC-49.5: the count
  // in the header and menu, read again when a screen opens. AC-49.1: the list filtered to unread. AC-49.2: Mark read
  // and Mark all read, rows staying in place until Refresh. PRD section 18, F-15: the list passes the accessibility
  // check at the four sizes.
  test('AC-49.4, AC-49.1 to AC-49.3, PRD 18: example A raises the count by 2, then mark read and mark all read', async ({
    page,
    request,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seedExampleA(request, tag);
    const orderText = `order #${seeded.orderNumber}`;
    // A Manager of this test alone: `isRead` is per Manager (AC-23.3), so marking here changes nothing for anyone else.
    await signInAs(page, request, ['Manager']);
    const main = page.getByRole('main');
    const menu = page.getByRole('navigation', { name: 'Main menu' });
    const headerCount = page.getByRole('banner').getByRole('link', { name: /^Notifications/ });
    const menuCount = menu.getByRole('link', { name: /^Notifications/ });

    // Every notification of the run so far is unread for a new Manager, the complementary request of the seed at least
    // (AC-49.3: "Notifications (n)"). Mark all read brings the count to 0, so the rise below can be read exactly.
    await expect(headerCount).toHaveText(/^Notifications \(\d+\)$/);
    await headerCount.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
    await main.getByRole('button', { name: 'Mark all read' }).click();
    await expect(main.locator('.msg--success .msg__body')).toHaveText('All notifications are now Read.');
    await expect(headerCount).toHaveText('Notifications');
    await expect(menuCount).toHaveText('Notifications');
    await expect(main.getByRole('button', { name: 'Mark all read' })).toHaveCount(0);

    // AC-49.4: order N completed as in example A (by someone else, through the API). AC-49.5: opening a screen reads
    // the count again: 0 + 2.
    await seeded.complete();
    await menu.getByRole('link', { name: 'Stock' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible();
    await expect(headerCount).toHaveText('Notifications (2)');
    await expect(menuCount).toHaveText('Notifications (2)');

    // AC-49.1: the list filtered to unread: exactly the two of AC-49.4, both for order N, as links.
    await headerCount.click();
    await main.getByLabel('Show').selectOption('Unread only');
    await main.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/\/notifications\?unreadOnly=true$/);
    const table = main.getByRole('table', { name: 'Notifications, 2 notifications' });
    const dataRows = table.getByRole('row').filter({ has: page.getByRole('cell') });
    await expect(dataRows).toHaveCount(2);
    // One of each, in the API's order (newest first; the two share their time, so the order is the API's to choose).
    const typeCells = dataRows.locator('td:first-child');
    await expect(dataRows.filter({ hasText: 'Output variance' })).toHaveCount(1);
    await expect(dataRows.filter({ hasText: 'Leftover at completion' })).toHaveCount(1);
    const typesShown = await typeCells.allTextContents();
    await expect(dataRows.getByRole('link', { name: orderText, exact: true })).toHaveCount(2);
    const leftoverRow = dataRows.filter({ hasText: 'Leftover at completion' });
    await expect(leftoverRow.getByRole('cell').nth(4)).toHaveText(
      `Order #${seeded.orderNumber} was completed with leftover in production storage: Cheese ${tag} 4 kg ${tag}. Reason: "Last bag line jammed"`,
    );
    await expect(dataRows.getByText('Unread', { exact: true })).toHaveCount(2);
    await expectAccessibleAtEverySize(page, 'Notifications, unread only');

    // AC-49.2: Mark read on the leftover row. The row stays, now Read and without its button; the banner names it;
    // the count goes down to 1.
    const markLeftover = leftoverRow.getByRole('button', { name: /^Mark read: notification \d+$/ });
    const leftoverId = /\d+$/.exec((await markLeftover.textContent()) ?? '')?.[0];
    await markLeftover.click();
    await expect(main.locator('.msg--success .msg__body')).toHaveText(`Notification ${leftoverId} is now Read.`);
    await expect(typeCells).toHaveText(typesShown);
    await expect(leftoverRow.getByText('Read', { exact: true })).toBeVisible();
    await expect(leftoverRow.getByRole('button')).toHaveCount(0);
    await expect(headerCount).toHaveText('Notifications (1)');

    // AC-49.2: Mark all read. Both rows stay, both Read; the count is "Notifications" again.
    await main.getByRole('button', { name: 'Mark all read' }).click();
    await expect(main.locator('.msg--success .msg__body')).toHaveText('All notifications are now Read.');
    await expect(typeCells).toHaveText(typesShown);
    await expect(dataRows.getByText('Read', { exact: true })).toHaveCount(2);
    await expect(headerCount).toHaveText('Notifications');

    // Design 20.6, decision #336 k: with every row read the Mark read cells are empty, and an empty cell takes no
    // 200 px floor, so at 1280 px the empty button column stays narrow and the message beside it gets the width. With
    // the floor on empty cells too, Edge measured Mark read 224 px against Message's 230 px here: the comparison with
    // Message alone still held, so the floor itself is checked as well (the fix measured 24 px against 404 px).
    await page.setViewportSize({ width: 1280, height: 720 });
    const messageBox = await table.getByRole('columnheader', { name: 'Message', exact: true }).boundingBox();
    const markBox = await table.getByRole('columnheader', { name: 'Mark read', exact: true }).boundingBox();
    expect(markBox?.width ?? Infinity).toBeLessThan(messageBox?.width ?? 0);
    expect(markBox?.width ?? Infinity).toBeLessThan(200);

    // F-14: Refresh reads the list again; nothing is unread now.
    await main.getByRole('button', { name: 'Refresh' }).click();
    await expect(main.getByText('No unread notifications.')).toBeVisible();

    // AC-49.1: the order link opens the order (seen from the full list).
    await main.getByLabel('Show').selectOption('All notifications');
    await main.getByRole('button', { name: 'Apply filters' }).click();
    await main.getByRole('link', { name: orderText, exact: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: `Order #${seeded.orderNumber} Completed` })).toBeVisible();
  });
});
