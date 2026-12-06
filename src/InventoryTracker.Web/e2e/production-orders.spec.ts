/**
 * Production orders in a real browser (T-051; US-40, US-44, design 16.5 and 16.7), through the Release build of the
 * API, in Edge and in Chrome (the two projects of playwright.config.ts). The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). Kept to one test, with one accessibility
 * pass at the four sizes, because the run has two workers for every spec (decision #311).
 *
 * The orders here stay Created and are then cancelled; none is sent. Only one order may be in production at a time
 * (AC-15.10), and the Edge and Chrome runs share one database at the same moment, so a send here could refuse the
 * other browser's send. The figures of orders in production and completed (AC-40.4, AC-40.5) are proven by the
 * component tests (src/screens/production-orders/ProductionOrderScreen.test.tsx).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What {@link seedOrder} adds: the names it used, and the new order's number. */
interface Seeded {
  readonly kg: string;
  readonly productName: string;
  readonly bag: string;
  readonly orderNumber: number;
}

/**
 * Adds, through the API as the first Manager, design 5.7's example in small: the units kg and Bag, the raw material
 * Cheese, the finished product Shredded cheese 1 kg bag with a recipe of 1 kg of Cheese per Bag, and an order for
 * 1,000 Bag, which is Created (AC-13.1). Names are unique to the run: the Edge and Chrome runs share one database.
 */
async function seedOrder(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function send(method: 'post' | 'put', path: string, data: object, status: number): Promise<{ id: number; number: number }> {
    const response = await request[method](path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `${method.toUpperCase()} ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  }
  const kg = `kg ${tag}`;
  const bag = `Bag ${tag}`;
  const productName = `Shredded cheese 1 kg bag ${tag}`;
  const kgUnit = await send('post', '/api/v1/units', { name: kg }, 201);
  const bagUnit = await send('post', '/api/v1/units', { name: bag }, 201);
  const cheese = await send('post', '/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const product = await send('post', '/api/v1/items', { name: productName, type: 'FinishedProduct', unitId: bagUnit.id }, 201);
  await send('put', `/api/v1/items/${product.id}/recipe`, { lines: [{ itemId: cheese.id, amountPerUnit: 1 }] }, 200);
  const order = await send('post', '/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 }, 201);
  return { kg, productName, bag, orderNumber: order.number };
}

test.describe('Production orders (US-40, US-44, design 16.5 and 16.7)', () => {
  // AC-40.1: the list, filtered by status with Apply filters (the filter in the address), shows the order as a link.
  // AC-40.2, AC-40.3: its detail shows the facts, "-" for what is not known yet, and the line's "Estimate (recalculated
  // each time the order is opened)" with the accepted range (no free leftover: 980 to 1,020 kg, AC-15.2). AC-40.6: a
  // Manager is offered Send materials and Cancel order. PRD section 18, F-15: the detail passes the accessibility
  // check at the four sizes. AC-44.1: Cancel order opens the dialog, a blank reason is refused in it with nothing sent,
  // and a reason cancels the order: the detail shows Cancelled with the reason and the banner, and offers no action.
  test('PRD 18, AC-40.1 to AC-40.3, AC-40.6, AC-44.1: filter, open, and cancel an order', async ({ page, request }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seedOrder(request, tag);
    const orderName = `Order #${seeded.orderNumber}`;
    await signInAs(page, request, ['Manager']);

    // AC-40.1: the list, then the Created filter applied into the address.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Production orders' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Production orders' })).toBeVisible();
    await page.getByLabel('Status').selectOption('Created');
    await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/\/production-orders\?status=Created$/);
    const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: orderName, exact: true }) });
    await expect(row).toContainText(seeded.productName);
    await expect(row).toContainText(`1,000 ${seeded.bag}`);
    await expect(row).toContainText('Created');

    // AC-40.2, AC-40.3: the detail.
    await row.getByRole('link', { name: orderName, exact: true }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toContainText(orderName);
    await expect(title).toContainText('Created');
    await expect(page).toHaveTitle(`${orderName} ${String.fromCodePoint(0x2013)} Production & Inventory Tracker`);
    const facts = page.locator('.facts');
    await expect(facts).toContainText(`Ordered quantity1,000 ${seeded.bag}`);
    await expect(facts).toContainText('Produced quantity-');
    const estimate = page.locator('.groups > div').filter({ hasText: 'Estimate (recalculated each time the order is opened)' });
    await expect(estimate).toContainText(`Accepted send range980 to 1,020 ${seeded.kg}`);
    await expect(estimate).toContainText(`Nominal send1,000 ${seeded.kg}`);
    await expect(page.getByText('No complementary orders for this order.')).toBeVisible();

    // AC-40.6: a Manager's actions on a Created order.
    const actions = page.getByRole('main').locator('.page-head .actions');
    await expect(actions.getByRole('link', { name: 'Send materials' })).toHaveClass('btn btn--primary');
    await expect(actions.getByRole('button', { name: 'Cancel order' })).toHaveClass('btn btn--secondary');

    await expectAccessibleAtEverySize(page, 'Production order, Created, with its estimate');

    // AC-44.1: a blank reason is refused in the dialog, and nothing is sent.
    await actions.getByRole('button', { name: 'Cancel order' }).click();
    const dialog = page.getByRole('dialog', { name: `Cancel order #${seeded.orderNumber} for 1,000 ${seeded.bag} of ${seeded.productName}?` });
    await expect(dialog.getByLabel('Reason')).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancel order' }).click();
    await expect(dialog.locator('#reason-error')).toHaveText('Reason is required.');

    // AC-44.1: with a reason the order is cancelled.
    await dialog.getByLabel('Reason').fill('Customer order withdrawn');
    await dialog.getByRole('button', { name: 'Cancel order' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`${orderName} is now Cancelled.`);
    await expect(title).toContainText('Cancelled');
    await expect(facts).toContainText('Cancellation reasonCustomer order withdrawn');
    await expect(actions.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
    await expect(actions.getByRole('link', { name: 'Send materials' })).toHaveCount(0);
  });
});
