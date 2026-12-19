/**
 * Close-out check 5, the screens that need an order in production (T-066): a production order InProduction and
 * Completed (16.7), Complete order (16.9), Request extra material (16.10), a complementary order (16.12) and Send
 * complementary order (16.13), at the four sizes of F-15 and design 19, in Edge and in Chrome, with axe, with no
 * Content-Security-Policy violation, and reachable at 200% zoom (PRD section 18; AC-37.5). every-screen.spec.ts has
 * the other screens and explains the check.
 *
 * **This spec puts an order in production**, so its name ends in ".sends-orders.spec.ts", which playwright.config.ts
 * runs in the `edge-sends-orders` and `chrome-sends-orders` projects, one test at a time across the run (AC-15.10,
 * decision #324). `test.afterEach` cancels any order it left in production, whether the test passed or not.
 */
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { cancelOrdersInProduction } from '../support/ordersInProduction.ts';
import { signInAs } from '../support/session.ts';
import { checkScreen, expectLoaded, managerApi, openInApp, screenTitle, today } from './closeOut.ts';

/** Opens an address in the app and waits for its title and its data (design 12.11). */
async function open(page: Page, address: string, title: string): Promise<void> {
  await openInApp(page, address);
  await expect(screenTitle(page)).toHaveText(title);
  await expectLoaded(page);
}

test.describe('Close-out: every screen at every size, an order in production (PRD 18, F-15)', () => {
  // Decision #324: no order is left in production for the next spec that sends, whatever happened in the test.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
  });

  // PRD 18, F-15, design 19: the order InProduction, Complete order, Request extra material, the complementary order
  // (Approved) and its send; then, completed through the API, the order Completed with every figure.
  test('PRD 18, F-15: an order in production, its forms, a complementary order and its send, the order completed', async ({
    page,
    request,
  }) => {
    test.setTimeout(240_000);
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const kg = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const bag = await api.post('/api/v1/units', { name: `Bag ${tag}` });
    const cheese = await api.post('/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: kg.id });
    const starch = await api.post('/api/v1/items', { name: `Potato starch ${tag}`, type: 'RawMaterial', unitId: kg.id });
    const product = await api.post('/api/v1/items', { name: `Shredded cheese 1 kg bag ${tag}`, type: 'FinishedProduct', unitId: bag.id });
    await api.put(`/api/v1/items/${product.id}/recipe`, {
      lines: [
        { itemId: cheese.id, amountPerUnit: 1 },
        { itemId: starch.id, amountPerUnit: 0.015 },
      ],
    });
    await api.post('/api/v1/receipts', { itemId: cheese.id, quantity: 1200, receiptDate: today() });
    await api.post('/api/v1/receipts', { itemId: starch.id, quantity: 50, receiptDate: today() });
    // Design 5.7's example order: 1,000 Bag, sent with 1,000 kg of Cheese and 15 kg of Potato starch.
    const order = await api.post('/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 });
    await api.post(
      `/api/v1/production-orders/${order.number}/send`,
      {
        lines: [
          { itemId: cheese.id, quantity: 1000 },
          { itemId: starch.id, quantity: 15 },
        ],
      },
      200,
    );
    const extra = await api.post(`/api/v1/production-orders/${order.number}/complementary-orders`, {
      reason: 'Hopper spill at start of run',
      lines: [{ itemId: cheese.id, requestedAmount: 20 }],
    });
    await api.post(`/api/v1/complementary-orders/${extra.number}/approve`, undefined, 200);

    await signInAs(page, request, ['Manager']);
    await open(page, `/production-orders/${order.number}`, `Order #${order.number} InProduction`);
    await checkScreen(page, 'Production order, InProduction');
    await open(page, `/production-orders/${order.number}/complete`, `Complete order #${order.number}`);
    await checkScreen(page, 'Complete order');
    await open(page, `/production-orders/${order.number}/request-material`, `Request extra material for order #${order.number}`);
    await checkScreen(page, 'Request extra material');
    await open(page, `/complementary-orders/${extra.number}`, `Complementary order #${extra.number} Approved`);
    await checkScreen(page, 'Complementary order, Approved');
    await open(page, `/complementary-orders/${extra.number}/send`, `Send complementary order #${extra.number}`);
    await checkScreen(page, 'Send complementary order');

    // Completed with leftover and a reason, so every figure and the reason are on the detail (design 16.7).
    await api.post(
      `/api/v1/production-orders/${order.number}/complete`,
      {
        producedQuantity: 1001,
        lines: [
          { itemId: cheese.id, leftover: 4 },
          { itemId: starch.id, leftover: 0 },
        ],
        reason: 'Last bag line jammed',
      },
      200,
    );
    await open(page, `/production-orders/${order.number}`, `Order #${order.number} Completed`);
    await checkScreen(page, 'Production order, Completed');
  });
});
