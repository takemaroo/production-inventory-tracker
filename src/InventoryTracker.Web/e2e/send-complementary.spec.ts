/**
 * Send a complementary order in a real browser (T-057; US-47, design 16.13), through the Release build of the API, in
 * Edge and in Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusal the path shows on purpose
 * brings the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **This spec puts an order in production.** A complementary order can only be requested for an InProduction order
 * (AC-16.2), only one order may be in production at a time (AC-15.10) and every test of the run shares one database, so
 * playwright.config.ts runs it in the `edge-sends-orders` and `chrome-sends-orders` projects, one test at a time across
 * the whole run (`orderSendingSpecs`, decision #324), and `test.afterEach` cancels any order it left in production,
 * whether the test passed or not, so the next spec that sends can. Kept to one test (decision #311: two workers for the
 * whole run).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { cancelOrdersInProduction } from './support/ordersInProduction.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What {@link seed} adds. */
interface Seeded {
  readonly kg: string;
  readonly cheese: { readonly id: number; readonly name: string };
  readonly starch: { readonly name: string };
  readonly orderNumber: number;
  /** The Approved complementary order. */
  readonly complementaryNumber: number;
}

/**
 * Adds, through the API as the first Manager, design 16.13's example: the units kg and Bag; Cheese and Potato starch,
 * with 1,200 kg and 500 kg received into the Warehouse; Shredded cheese 1 kg bag with a recipe of 1 kg of Cheese and
 * 0.015 kg of Potato starch per Bag; order N for 1,000 Bag, sent with the planned 1,000 kg and 15 kg, so it is
 * InProduction (US-15) and the Warehouse keeps 200 kg and 485 kg; then a complementary order for 20 kg of Cheese and
 * 2.5 kg of Potato starch (US-16; a Manager may raise one, decision #14), approved (US-17). Names are unique to the
 * run: every test shares one database.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function call(path: string, data: object | undefined, status: number, method: 'post' | 'put' = 'post') {
    const response = await request[method](path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `${method.toUpperCase()} ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  }
  const kg = `kg ${tag}`;
  const kgUnit = await call('/api/v1/units', { name: kg }, 201);
  const bagUnit = await call('/api/v1/units', { name: `Bag ${tag}` }, 201);
  const cheeseName = `Cheese ${tag}`;
  const starchName = `Potato starch ${tag}`;
  const cheese = await call('/api/v1/items', { name: cheeseName, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const starch = await call('/api/v1/items', { name: starchName, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const product = await call(
    '/api/v1/items',
    { name: `Shredded cheese 1 kg bag ${tag}`, type: 'FinishedProduct', unitId: bagUnit.id },
    201,
  );
  const recipe = { lines: [{ itemId: cheese.id, amountPerUnit: 1 }, { itemId: starch.id, amountPerUnit: 0.015 }] };
  await call(`/api/v1/items/${product.id}/recipe`, recipe, 200, 'put');
  const receiptDate = new Date().toISOString().slice(0, 10);
  await call('/api/v1/receipts', { itemId: cheese.id, quantity: 1200, receiptDate }, 201);
  await call('/api/v1/receipts', { itemId: starch.id, quantity: 500, receiptDate }, 201);
  const order = await call('/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 }, 201);
  const sendLines = [{ itemId: cheese.id, quantity: 1000 }, { itemId: starch.id, quantity: 15 }];
  await call(`/api/v1/production-orders/${order.number}/send`, { lines: sendLines }, 200);
  const complementary = await call(
    `/api/v1/production-orders/${order.number}/complementary-orders`,
    {
      reason: 'Hopper spill at start of run',
      lines: [{ itemId: cheese.id, requestedAmount: 20 }, { itemId: starch.id, requestedAmount: 2.5 }],
    },
    201,
  );
  await call(`/api/v1/complementary-orders/${complementary.number}/approve`, undefined, 200);
  return {
    kg,
    cheese: { id: cheese.id, name: cheeseName },
    starch: { name: starchName },
    orderNumber: order.number,
    complementaryNumber: complementary.number,
  };
}

/** A row of the line table, found by its material's name. */
function lineRow(page: Page, material: string) {
  return page
    .getByRole('table', { name: /^Materials for complementary order #\d+$/ })
    .getByRole('row')
    .filter({ hasText: material });
}

/** Phone and desktop, for the dialog's extra check (as e2e/send-materials.spec.ts checks its dialog). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

test.describe('Send complementary order (US-47, design 16.13)', () => {
  // Decision #324: no order is left in production for the next spec that sends, whatever happened in the test.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
  });

  // AC-47.1: a Warehouse user finds the Approved request in the list (design 3.7's work queue), opens it and Send
  // material; the form shows each line's unit, requested amount, accepted range and live Warehouse stock, and refuses
  // empty rows on the screen. AC-47.2: 20.401 kg is refused by the API with its range message, in the dialog and then
  // at the top and under the Cheese row, input kept. PRD section 18, F-15: the form with that refusal passes the
  // accessibility check at the four sizes, and the dialog at phone and desktop size. AC-47.2, AC-47.1: 20.4 kg is
  // confirmed and sent; the record replaces the form, Sent, with the banner, and the parent order's complementary sends
  // include the 20.4 kg.
  test('PRD 18, AC-47.1, AC-47.2: check, refuse 20.401 kg, send 20.4 kg', async ({ page, request, browserChecks }) => {
    const tag = randomBytes(4).toString('hex');
    const { kg, cheese, starch, orderNumber, complementaryNumber } = await seed(request, tag);
    await signInAs(page, request, ['Warehouse']);

    // Design 3.7, 16.11: the list filtered to this order's Approved requests, then the record, then Send material.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Complementary orders' }).click();
    await page.getByLabel('Status').selectOption('Approved');
    await page.getByLabel('Order number').fill(String(orderNumber));
    await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).click();
    await page.getByRole('link', { name: `#${complementaryNumber}`, exact: true }).click();
    await page.getByRole('main').locator('.page-head .actions').getByRole('link', { name: 'Send material' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Send complementary order #${complementaryNumber}` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/complementary-orders/${complementaryNumber}/send$`));
    await expect(page.locator('.page-head .sub')).toHaveText(`For order #${orderNumber}`);

    // AC-47.1: each line's figures, with the Warehouse stock read live (decision #232): 1,200 - 1,000 and 500 - 15.
    await expect(lineRow(page, cheese.name).getByRole('cell')).toHaveText([
      cheese.name,
      kg,
      `20 ${kg}`,
      `19.6 to 20.4 ${kg}`,
      `200 ${kg}`,
      '',
    ]);
    await expect(lineRow(page, starch.name).getByRole('cell').nth(4)).toHaveText(`485 ${kg}`);
    const cheeseQuantity = page.getByRole('textbox', { name: `Quantity to send ${cheese.name}` });
    const starchQuantity = page.getByRole('textbox', { name: `Quantity to send ${starch.name}` });
    await expect(cheeseQuantity).toHaveValue('');

    // AC-47.1: every row must be filled; nothing is sent.
    const sendButton = page.getByRole('main').getByRole('button', { name: 'Send material' });
    await sendButton.click();
    const messages = page.getByRole('main').locator('.msg--error');
    await expect(messages).toBeFocused();
    await expect(page.locator(`#quantity-${cheese.id}-error`)).toHaveText(`Enter a quantity for ${cheese.name}.`);

    // AC-47.2: 20.401 kg is outside 19.6 to 20.4 kg. The dialog lists what will be sent; the API refuses it.
    await cheeseQuantity.fill('20.401');
    await starchQuantity.fill('2.5');
    await sendButton.click();
    const dialog = page.getByRole('dialog', { name: `Send material for complementary order #${complementaryNumber}?` });
    await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expect(dialog.getByRole('table', { name: 'Quantities to send' }).getByRole('row').nth(1)).toHaveText(
      `${cheese.name}20.401 ${kg}`,
    );
    await expectAccessibleAtEverySize(page, 'Send complementary order, with the dialog open', { sizes: phoneAndDesktop });
    await dialog.getByRole('button', { name: 'Send material' }).click();
    const range = `${cheese.name}: send must be between 19.6 and 20.4 ${kg} (requested 20 ${kg}).`;
    await expect(dialog.locator('.msg--error')).toHaveText(`!Nothing was changed.${range}`);
    await browserChecks.expectRefusalLogged(`/api/v1/complementary-orders/${complementaryNumber}/send`, 400);
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(messages).toHaveText(`!Nothing was changed.${range}`);
    await expect(page.locator(`#quantity-${cheese.id}-error`)).toHaveText(range);
    await expect(cheeseQuantity).toHaveValue('20.401');
    await expectAccessibleAtEverySize(page, 'Send complementary order, with a refusal under a row');

    // AC-47.2: 20.4 kg, the upper limit, is accepted. AC-47.1: the record replaces the form, Sent, with the banner.
    await cheeseQuantity.fill('20.4');
    await sendButton.click();
    await dialog.getByRole('button', { name: 'Send material' }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(`Complementary order #${complementaryNumber} Sent`);
    await expect(page).toHaveURL(new RegExp(`/complementary-orders/${complementaryNumber}$`));
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`Complementary order #${complementaryNumber} is now Sent.`);
    const materials = page.getByRole('table', { name: `Materials requested on complementary order #${complementaryNumber}` });
    await expect(materials.getByRole('row').nth(1).getByRole('cell')).toHaveText([cheese.name, kg, `20 ${kg}`, '-none', `20.4 ${kg}`]);
    // Design 12.1: the form's history entry was replaced, so Back goes to the record as it was opened, not to the form.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/complementary-orders/${complementaryNumber}$`));

    // AC-47.1: the parent order's complementary sends include the 20.4 kg (the order detail's Sent group, design 16.7).
    await page.locator('.page-head .sub').getByRole('link', { name: `order #${orderNumber}` }).click();
    await expect(title).toHaveText(`Order #${orderNumber} InProduction`);
    const cheeseSent = page.locator('.groups > div').filter({ hasText: /^Sent/ }).first();
    await expect(cheeseSent).toContainText(`Complementary sends20.4 ${kg}`);
  });
});
