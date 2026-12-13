/**
 * Request extra material in a real browser (T-055; US-45, design 16.10), through the Release build of the API, in Edge
 * and in Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console lines, which are named with `expectRefusalLogged` (decision #303).
 *
 * **This spec puts an order in production.** A request needs an InProduction order (AC-16.2), only one order may be in
 * production at a time (AC-15.10) and every test of the run shares one database, so playwright.config.ts runs it in the
 * `edge-sends-orders` and `chrome-sends-orders` projects, one test at a time across the whole run (`orderSendingSpecs`,
 * decision #324), and `test.afterEach` cancels any order it left in production, whether the test passed or not, so the
 * next spec that sends can.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { cancelOrdersInProduction } from './support/ordersInProduction.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** A seeded material: its id (the row's input is `#amount-{id}`) and its name, unique to the run. */
interface Material {
  readonly id: number;
  readonly name: string;
}

/** What {@link seed} adds. */
interface Seeded {
  readonly kg: string;
  readonly cheese: Material;
  readonly starch: Material;
  readonly orderNumber: number;
  /** The first Manager's `Authorization` header, for the cancellation that sets up AC-45.3's refusal. */
  readonly authorization: string;
}

/**
 * Adds, through the API as the first Manager, design 16.10's example: the units kg and Bag; Cheese and Potato starch,
 * with 1,200 kg and 500 kg received into the Warehouse; Shredded cheese 1 kg bag with a recipe of 1 kg of Cheese and
 * 0.015 kg of Potato starch per Bag; and order N for 1,000 Bag, sent with exactly the planned 1,000 kg and 15 kg, so it
 * is InProduction (US-15). Names are unique to the run: every test shares one database.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function call(method: 'post' | 'put', path: string, data: object, status: number) {
    const response = await request[method](path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `${method.toUpperCase()} ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  }
  const kg = `kg ${tag}`;
  const kgUnit = await call('post', '/api/v1/units', { name: kg }, 201);
  const bagUnit = await call('post', '/api/v1/units', { name: `Bag ${tag}` }, 201);
  const cheeseName = `Cheese ${tag}`;
  const starchName = `Potato starch ${tag}`;
  const cheese = await call('post', '/api/v1/items', { name: cheeseName, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const starch = await call('post', '/api/v1/items', { name: starchName, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const product = await call(
    'post',
    '/api/v1/items',
    { name: `Shredded cheese 1 kg bag ${tag}`, type: 'FinishedProduct', unitId: bagUnit.id },
    201,
  );
  const recipe = { lines: [{ itemId: cheese.id, amountPerUnit: 1 }, { itemId: starch.id, amountPerUnit: 0.015 }] };
  await call('put', `/api/v1/items/${product.id}/recipe`, recipe, 200);
  const receiptDate = new Date().toISOString().slice(0, 10);
  await call('post', '/api/v1/receipts', { itemId: cheese.id, quantity: 1200, receiptDate }, 201);
  await call('post', '/api/v1/receipts', { itemId: starch.id, quantity: 500, receiptDate }, 201);
  const order = await call('post', '/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 }, 201);
  const lines = [{ itemId: cheese.id, quantity: 1000 }, { itemId: starch.id, quantity: 15 }];
  await call('post', `/api/v1/production-orders/${order.number}/send`, { lines }, 200);
  return {
    kg,
    cheese: { id: cheese.id, name: cheeseName },
    starch: { id: starch.id, name: starchName },
    orderNumber: order.number,
    authorization,
  };
}

test.describe('Request extra material (US-45, design 16.10)', () => {
  // Decision #324: no order is left in production for the next spec that sends, whatever happened in the test.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
  });

  // AC-45.1: the form, opened from the order, has one row per material with its unit and an empty amount. AC-45.2:
  // every row empty is refused on the screen. Design 12.4, 16.10: with Cheese's row empty, a zero for Potato starch is
  // refused by the API as body line 0 and shown under the Potato starch row, not under Cheese. PRD section 18, F-15:
  // the form with that refusal passes the accessibility check at the four sizes. AC-45.1: the request is sent with the
  // filled row only; the detail opens with the banner and the new complementary order PendingApproval. AC-45.3: once
  // the order has been cancelled meanwhile, a request is refused word for word, input kept.
  test('PRD 18, AC-45.1 to AC-45.3: check, refuse, and request extra material for an order', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const { kg, cheese, starch, orderNumber, authorization } = await seed(request, tag);
    const orderName = `Order #${orderNumber}`;
    const requestPath = `/api/v1/production-orders/${orderNumber}/complementary-orders`;
    await signInAs(page, request, ['Production']);

    // AC-45.1: from the order list to the order, then Request extra material.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Production orders' }).click();
    await page.getByLabel('Status').selectOption('InProduction');
    await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).click();
    await page.getByRole('link', { name: orderName, exact: true }).click();
    const openForm = page.getByRole('main').locator('.page-head .actions').getByRole('link', { name: 'Request extra material' });
    await openForm.click();
    await expect(page.getByRole('heading', { level: 1, name: `Request extra material for order #${orderNumber}` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}/request-material$`));

    // AC-45.1: one row per material on the order, with its unit and an empty amount (AC-16.3: only those).
    const table = page.getByRole('table', { name: `Materials for order #${orderNumber}` });
    await expect(table.getByRole('row')).toHaveCount(3);
    await expect(table.getByRole('row').filter({ hasText: cheese.name }).getByRole('cell')).toHaveText([cheese.name, kg, '']);
    const cheeseAmount = page.getByRole('textbox', { name: `Requested amount ${cheese.name}` });
    const starchAmount = page.getByRole('textbox', { name: `Requested amount ${starch.name}` });
    const reason = page.getByRole('textbox', { name: 'Reason' });
    await expect(cheeseAmount).toHaveValue('');

    // AC-45.2: every row empty, and no reason, is refused on the screen; nothing is sent.
    const requestButton = page.getByRole('main').getByRole('button', { name: 'Request material' });
    await requestButton.click();
    const messages = page.getByRole('main').locator('.msg--error');
    await expect(messages).toBeFocused();
    await expect(messages).toHaveText('!Enter an amount for at least one material.Reason is required.');
    await expect(page.locator('#reason-error')).toHaveText('Reason is required.');

    // Design 16.10: Cheese's row is left empty, so the body holds Potato starch alone, at position 0. The API refuses
    // its zero (AC-16.3) as `lines[0].requestedAmount`, which the screen shows under Potato starch.
    await starchAmount.fill('0');
    await reason.fill('Hopper spill at start of run');
    await requestButton.click();
    const zero = 'Requested amount must be greater than 0.';
    await expect(messages).toHaveText(`!Nothing was changed.${zero}`);
    await browserChecks.expectRefusalLogged(requestPath, 400);
    await expect(page.locator(`#amount-${starch.id}-error`)).toHaveText(zero);
    await expect(page.locator(`#amount-${cheese.id}-error`)).toHaveCount(0);
    await expect(starchAmount).toHaveValue('0');
    await expect(reason).toHaveValue('Hopper spill at start of run');
    await expectAccessibleAtEverySize(page, 'Request extra material, with a refusal under a row');

    // AC-45.1: 2.5 kg of Potato starch; the detail replaces the form, with the banner and #C PendingApproval.
    await starchAmount.fill('2.5');
    await requestButton.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${orderName} InProduction`);
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}$`));
    const banner = page.locator('.msg--success .msg__body');
    await expect(banner).toHaveText(/^Complementary order #\d+ is waiting for approval\.$/);
    const complementaryNumber = /#(\d+)/.exec((await banner.textContent()) ?? '')?.[1];
    const linked = page
      .getByRole('table', { name: `Complementary orders of order #${orderNumber}` })
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: `#${complementaryNumber}`, exact: true }) });
    await expect(linked.getByRole('cell').nth(1)).toHaveText('PendingApproval');
    // Design 12.1: the form's history entry was replaced, so Back goes to the order as it was opened, not to the form.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}$`));

    // AC-45.3, AC-16.2: the form is opened again, then a Manager cancels the order through the API; the request is
    // refused with the API's words, and what was typed stays.
    await page.getByRole('main').locator('.page-head .actions').getByRole('link', { name: 'Request extra material' }).click();
    await cheeseAmount.fill('20');
    await reason.fill('More cheese for the last batch');
    const cancelled = await request.post(`/api/v1/production-orders/${orderNumber}/cancel`, {
      headers: { Authorization: authorization },
      data: { reason: 'End-to-end: cancelled while a request was being typed' },
    });
    expect(cancelled.status(), 'cancelling the order').toBe(200);
    await requestButton.click();
    const notInProduction = `Order #${orderNumber} is Cancelled. Complementary orders can be raised only while the order is in production.`;
    await expect(messages).toHaveText(`!Nothing was changed.${notInProduction}`);
    await browserChecks.expectRefusalLogged(requestPath, 409);
    await expect(cheeseAmount).toHaveValue('20');
    await expect(reason).toHaveValue('More cheese for the last batch');
  });
});
