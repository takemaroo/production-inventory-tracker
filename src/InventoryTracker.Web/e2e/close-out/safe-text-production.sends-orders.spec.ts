/**
 * Close-out check 1, production half (T-066): AC-37.1's item and completion reason through every stock, item, recipe,
 * production order, complementary order, return and notification screen where they appear, through the Release build
 * of the API, in Edge and in Chrome (US-37, AC-37.1, AC-37.8; design 12.8). close-out/safeText.ts explains the test
 * data and the checks; safe-text-sales.spec.ts is the customer and sales order half.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: no Content-Security-Policy violation, no
 * console error, and no request to another origin (AC-37.8).
 *
 * **This spec puts orders in production.** The completion reason exists only on a completed order, and Complete order,
 * Request extra material and Send complementary order only open for an order in production. Only one order may be in
 * production at a time (AC-15.10), so the file's name ends in ".sends-orders.spec.ts", which playwright.config.ts
 * runs in the `edge-sends-orders` and `chrome-sends-orders` projects, one test at a time across the run (decision
 * #324). `test.afterEach` cancels any order left in production and any return of the item left Pending (a Pending
 * return of a material blocks every send of it, AC-15.11), whether the test passed or not.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { cancelOrdersInProduction } from '../support/ordersInProduction.ts';
import { signInAs } from '../support/session.ts';
import { expectLoaded, managerApi, openInApp, screenTitle, today, type ManagerApi } from './closeOut.ts';
import {
  expectNoPayloadRequests,
  expectPickerOffers,
  expectShownAsText,
  findOrCreate,
  pageHolding,
  payloads,
  watchForDialogs,
} from './safeText.ts';

/** The parts of a production order the test reads (design 5.7). */
interface Order {
  readonly number: number;
  readonly lines: readonly { readonly itemId: number; readonly estimate: { readonly nominalSend: number } | null }[];
}

/** Sends an order with each line's nominal send from its estimate, which is always inside the accepted range (AC-15.2). */
async function sendNominal(api: ManagerApi, order: Order): Promise<void> {
  await api.post(
    `/api/v1/production-orders/${order.number}/send`,
    { lines: order.lines.map((line) => ({ itemId: line.itemId, quantity: line.estimate?.nominalSend ?? 0 })) },
    200,
  );
}

/** Cancels every Pending return of the item, as the first Manager (AC-22.5), so no later send of it is blocked. */
async function cancelPendingReturns(request: APIRequestContext, itemId: number): Promise<void> {
  const api = await managerApi(request);
  const pending = await api.get<{ items: { number: number }[] }>(`/api/v1/returns?status=Pending&itemId=${itemId}&pageSize=100`);
  for (const pendingReturn of pending.items) {
    await api.post(`/api/v1/returns/${pendingReturn.number}/cancel`, undefined, 200);
  }
}

// The item's id, kept for the clean-up after the test.
let itemId = 0;

test.describe('Close-out: safe text on the production screens (AC-37.1)', () => {
  // Decision #324 and AC-15.11: nothing left in production, and no Pending return of the item, whatever happened.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
    if (itemId !== 0) {
      await cancelPendingReturns(request, itemId);
    }
  });

  // AC-37.1: "Every text from the API is shown as plain text [...] Test data: an item named <img src=x onerror=alert(1)>
  // [...] and a completion reason <a href="https://example.com">click</a>. On every screen where they appear, the
  // characters show exactly as typed, no dialog opens, nothing is bold, nothing is a link, and the browser makes no
  // request to any other address." Here: Stock, Items, both items, Edit item, Edit recipe with its banner, the three
  // pickers that offer them, Production orders, a Completed order with the reason, an order in production with Complete
  // order and Request extra material, a Created order with Send materials and its cancel dialog, Complementary orders,
  // the complementary order and its send, Returns, the return, New return, and the Notifications that quote them.
  // AC-37.8: requests to the front end's own address only.
  test('AC-37.1, AC-37.8: the item and the completion reason are text on every production screen', async ({
    page,
    request,
    browserChecks,
  }) => {
    test.setTimeout(180_000);
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const unit = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const bag = await api.post('/api/v1/units', { name: `Bag ${tag}` });
    itemId = await findOrCreate(request, '/api/v1/items', '/api/v1/items?type=RawMaterial', {
      name: payloads.item,
      type: 'RawMaterial',
      unitId: unit.id,
    });
    const productId = await findOrCreate(request, '/api/v1/items', '/api/v1/items?type=FinishedProduct', {
      name: payloads.product,
      type: 'FinishedProduct',
      unitId: bag.id,
    });
    await api.put(`/api/v1/items/${productId}/recipe`, { lines: [{ itemId, amountPerUnit: 1 }] });
    await api.post('/api/v1/receipts', { itemId, quantity: 100, receiptDate: today() });

    // Order A: sent and completed with 2 left over and AC-37.1's reason (AC-19.1: a leftover needs a reason). Its
    // LeftoverAtCompletion notification quotes the item and the reason (design 7.3).
    const orderA = await api.post<Order>('/api/v1/production-orders', { finishedProductId: productId, orderedQuantity: 10 });
    await sendNominal(api, orderA);
    await api.post(
      `/api/v1/production-orders/${orderA.number}/complete`,
      { producedQuantity: 10, lines: [{ itemId, leftover: 2 }], reason: payloads.reason },
      200,
    );
    // A return of 1 of the leftover, Pending while its screens are checked, then received below.
    const pendingReturn = await api.post('/api/v1/returns', {
      itemId,
      quantity: 1,
      reason: `Close-out ${tag}`,
      orderNumber: orderA.number,
    });

    const dialogs = watchForDialogs(page);
    await signInAs(page, request, ['Manager']);
    const main = page.getByRole('main');
    const actions = main.locator('.page-head .actions');
    const banner = page.locator('.msg--success .msg__body');
    const itemLabel = `${payloads.item} (#${itemId})`;
    const productLabel = `${payloads.product} (#${productId})`;

    // Returns, the return, and New return's picker, while the return is Pending.
    await openInApp(page, '/returns');
    await expect(screenTitle(page)).toHaveText('Returns');
    await expectLoaded(page);
    await expectShownAsText(page, 'Returns', [payloads.item], dialogs);
    await openInApp(page, `/returns/${pendingReturn.number}`);
    await expect(screenTitle(page)).toContainText(`Return #${pendingReturn.number}`);
    await expectLoaded(page);
    await expectShownAsText(page, 'Return', [payloads.item], dialogs);
    await openInApp(page, '/returns/new');
    await expect(screenTitle(page)).toHaveText('New return');
    await expectPickerOffers(page, 'Raw material', 'onerror', [itemLabel]);
    await expectShownAsText(page, 'New return', [], dialogs);
    await api.post(`/api/v1/returns/${pendingReturn.number}/receive`, undefined, 200);

    // Order B: in production, with a complementary order requested and approved. Order C: Created.
    const orderB = await api.post<Order>('/api/v1/production-orders', { finishedProductId: productId, orderedQuantity: 5 });
    await sendNominal(api, orderB);
    const extra = await api.post(`/api/v1/production-orders/${orderB.number}/complementary-orders`, {
      reason: `Close-out ${tag}`,
      lines: [{ itemId, requestedAmount: 1 }],
    });
    await api.post(`/api/v1/complementary-orders/${extra.number}/approve`, undefined, 200);
    const orderC = await api.post<Order>('/api/v1/production-orders', { finishedProductId: productId, orderedQuantity: 3 });

    // Stock and Items, on the page that holds each item (the shared database grows during the run; F-6).
    for (const [listPath, address, title] of [
      ['/api/v1/stock', '/stock', 'Stock'],
      ['/api/v1/items', '/items', 'Items'],
    ] as const) {
      for (const [id, label] of [
        [itemId, itemLabel],
        [productId, productLabel],
      ] as const) {
        const page50 = await pageHolding<{ id?: number; itemId?: number }>(api, listPath, (row) => (row.itemId ?? row.id) === id);
        await openInApp(page, `${address}?page=${page50}`);
        await expect(screenTitle(page)).toHaveText(title);
        await expectLoaded(page);
        await expectShownAsText(page, `${title}, page ${page50}`, [label], dialogs);
      }
    }

    // The raw material: its detail (title and document title), Edit item with the stored name, the delete dialog.
    await openInApp(page, `/items/${itemId}`);
    await expect(screenTitle(page)).toContainText(itemLabel);
    await expectShownAsText(page, 'Item (raw material)', [itemLabel], dialogs);
    expect(await page.title(), 'the document title (design 12.8)').toContain(itemLabel);
    await actions.getByRole('button', { name: 'Delete item' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toContainText(itemLabel);
    await expectShownAsText(page, 'Item, the delete dialog', [itemLabel], dialogs);
    await page.getByRole('dialog').getByRole('button', { name: 'Go back' }).click();
    await actions.getByRole('link', { name: 'Edit item' }).click();
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(payloads.item);
    await expectShownAsText(page, 'Edit item', [itemLabel], dialogs);

    // The finished product: its recipe panel names the material; Edit recipe holds it; saving names the product.
    await openInApp(page, `/items/${productId}`);
    await expect(screenTitle(page)).toContainText(productLabel);
    await expectShownAsText(page, 'Item (finished product) with its recipe', [productLabel, itemLabel], dialogs);
    await main.getByRole('link', { name: 'Edit recipe' }).click();
    await expect(page.getByRole('combobox', { name: 'Raw material Line 1' })).toHaveValue(payloads.item);
    await expectShownAsText(page, 'Edit recipe', [productLabel], dialogs);
    await main.getByRole('button', { name: 'Save recipe' }).click();
    await expect(banner).toHaveText(`Saved the recipe of ${productLabel}.`);
    await expectShownAsText(page, 'Item, after saving the recipe', [productLabel, itemLabel], dialogs);

    // The pickers of Record a receipt and New production order.
    await openInApp(page, '/receipts/new');
    await expect(screenTitle(page)).toHaveText('Record a receipt');
    await expectPickerOffers(page, 'Raw material', 'onerror', [itemLabel]);
    await expectShownAsText(page, 'Record a receipt', [], dialogs);
    await openInApp(page, '/production-orders/new');
    await expect(screenTitle(page)).toHaveText('New production order');
    await expectPickerOffers(page, 'Finished product', 'onerror', [productLabel]);
    await expectShownAsText(page, 'New production order', [], dialogs);

    // Production orders, on the page that holds order C (made a moment ago).
    const ordersPage = await pageHolding<{ number: number }>(api, '/api/v1/production-orders', (row) => row.number === orderC.number);
    await openInApp(page, `/production-orders?page=${ordersPage}`);
    await expect(screenTitle(page)).toHaveText('Production orders');
    await expectLoaded(page);
    await expectShownAsText(page, 'Production orders', [payloads.product], dialogs);

    // Order A, Completed: the product, the material, and the reason in the facts and the history.
    await openInApp(page, `/production-orders/${orderA.number}`);
    await expect(screenTitle(page)).toContainText(`Order #${orderA.number}`);
    await expectLoaded(page);
    await expectShownAsText(page, 'Production order, Completed', [payloads.product, payloads.item, payloads.reason], dialogs);

    // Order B, in production, and the two forms it opens.
    for (const [address, title] of [
      [`/production-orders/${orderB.number}`, `Order #${orderB.number}`],
      [`/production-orders/${orderB.number}/complete`, `Complete order #${orderB.number}`],
      [`/production-orders/${orderB.number}/request-material`, `Request extra material for order #${orderB.number}`],
    ] as const) {
      await openInApp(page, address);
      await expect(screenTitle(page)).toContainText(title);
      await expectLoaded(page);
      await expectShownAsText(page, title, [payloads.item], dialogs);
    }

    // Order C, Created: Send materials, and the cancel dialog that names the product (design 16.7).
    await openInApp(page, `/production-orders/${orderC.number}/send`);
    await expect(screenTitle(page)).toHaveText(`Send materials for order #${orderC.number}`);
    await expectLoaded(page);
    await expectShownAsText(page, 'Send materials', [payloads.item], dialogs);
    await openInApp(page, `/production-orders/${orderC.number}`);
    await expect(screenTitle(page)).toContainText(`Order #${orderC.number}`);
    await expectLoaded(page);
    await actions.getByRole('button', { name: 'Cancel order' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toContainText(payloads.product);
    await expectShownAsText(page, 'Production order, the cancel dialog', [payloads.product], dialogs);
    await page.getByRole('dialog').getByRole('button', { name: 'Go back' }).click();

    // Complementary orders, the one requested for order B, and its send form.
    await openInApp(page, '/complementary-orders');
    await expect(screenTitle(page)).toHaveText('Complementary orders');
    await expectLoaded(page);
    await expectShownAsText(page, 'Complementary orders', [], dialogs);
    for (const [address, title] of [
      [`/complementary-orders/${extra.number}`, `Complementary order #${extra.number}`],
      [`/complementary-orders/${extra.number}/send`, `Send complementary order #${extra.number}`],
    ] as const) {
      await openInApp(page, address);
      await expect(screenTitle(page)).toContainText(title);
      await expectLoaded(page);
      await expectShownAsText(page, title, [payloads.item], dialogs);
    }

    // Notifications: order A's LeftoverAtCompletion quotes the item and the reason (design 7.3); the complementary
    // request names the item. Both are recent, so on page 1 (newest first).
    await openInApp(page, '/notifications');
    await expect(screenTitle(page)).toHaveText('Notifications');
    await expectLoaded(page);
    await expectShownAsText(
      page,
      'Notifications',
      // The unit is left out: whichever test made the item first chose its unit's name.
      [
        `Order #${orderA.number} was completed with leftover in production storage: ${payloads.item} 2 `,
        `Reason: "${payloads.reason}"`,
        // ComplementaryAwaitingApproval (design 7.3): "... is waiting for approval. <email> requested <item> <quantity> <unit>."
        `Complementary order #${extra.number} for order #${orderB.number} is waiting for approval.`,
        ` requested ${payloads.item} `,
      ],
      dialogs,
    );

    expectNoPayloadRequests(browserChecks);
  });
});
