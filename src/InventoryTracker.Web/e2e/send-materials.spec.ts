/**
 * Send materials in a real browser (T-053; US-42, design 16.8), through the Release build of the API, in Edge and in
 * Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusal the path shows on purpose
 * brings the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **This spec puts an order in production.** Only one order may be in production at a time (AC-15.10) and every test of
 * the run shares one database, so playwright.config.ts runs it in the `edge-sends-orders` and `chrome-sends-orders`
 * projects, one test at a time across the whole run (`orderSendingSpecs`, decision #324), and `test.afterEach` cancels
 * the order it sent, whether the test passed or not, so the next spec that sends can.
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
}

/**
 * Adds, through the API as the first Manager, design 16.8's example: the units kg and Bag; Cheese and Potato starch,
 * with 1,200 kg and 500 kg received into the Warehouse; Shredded cheese 1 kg bag with a recipe of 1 kg of Cheese and
 * 0.015 kg of Potato starch per Bag; 5 kg of Cheese in production storage (an adjustment), which is free leftover
 * (AC-15.3); and order N for 1,000 Bag. Names are unique to the run: every test shares one database.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function send(method: 'post' | 'put', path: string, data: object, status: number) {
    const response = await request[method](path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `${method.toUpperCase()} ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  }
  const kg = `kg ${tag}`;
  const kgUnit = await send('post', '/api/v1/units', { name: kg }, 201);
  const bagUnit = await send('post', '/api/v1/units', { name: `Bag ${tag}` }, 201);
  const cheeseName = `Cheese ${tag}`;
  const starchName = `Potato starch ${tag}`;
  const cheese = await send('post', '/api/v1/items', { name: cheeseName, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const starch = await send('post', '/api/v1/items', { name: starchName, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const product = await send(
    'post',
    '/api/v1/items',
    { name: `Shredded cheese 1 kg bag ${tag}`, type: 'FinishedProduct', unitId: bagUnit.id },
    201,
  );
  const recipe = { lines: [{ itemId: cheese.id, amountPerUnit: 1 }, { itemId: starch.id, amountPerUnit: 0.015 }] };
  await send('put', `/api/v1/items/${product.id}/recipe`, recipe, 200);
  const receiptDate = new Date().toISOString().slice(0, 10);
  await send('post', '/api/v1/receipts', { itemId: cheese.id, quantity: 1200, receiptDate }, 201);
  await send('post', '/api/v1/receipts', { itemId: starch.id, quantity: 500, receiptDate }, 201);
  await send(
    'post',
    '/api/v1/adjustments',
    { itemId: cheese.id, location: 'ProductionStorage', quantity: 5, reason: 'End-to-end free leftover' },
    201,
  );
  const order = await send('post', '/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 }, 201);
  return { kg, cheese: { id: cheese.id, name: cheeseName }, starch: { name: starchName }, orderNumber: order.number };
}

/** A row of the line table, found by its material's name. */
function lineRow(page: Page, material: string) {
  return page.getByRole('table', { name: /^Materials for order #\d+$/ }).getByRole('row').filter({ hasText: material });
}

/** Phone and desktop, for the dialog's extra check (as e2e/recipes.spec.ts checks its delete dialog). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

test.describe('Send materials (US-42, design 16.8)', () => {
  // Decision #324: no order is left in production for the next spec that sends, whatever happened in the test.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
  });

  // AC-42.1: the form, opened from the order, shows each line's plan, estimate (5 kg of free leftover: 975 to 1,015 kg)
  // and the live Warehouse stock, and refuses empty rows on the screen. AC-42.3: 1,015.001 kg is refused by the API,
  // in the dialog and then at the top and under the Cheese row, input kept. PRD section 18, F-15: the form with that
  // refusal passes the accessibility check at the four sizes, and the dialog at phone and desktop size. AC-42.2: 995 kg
  // is confirmed and sent; the detail replaces the form, InProduction, with the send figures and the banner. AC-42.3:
  // the Stock screen then shows 1,000 kg of Cheese in production storage.
  test('PRD 18, AC-42.1 to AC-42.3: check, refuse, and send materials for an order', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seed(request, tag);
    const { kg, cheese, starch, orderNumber } = seeded;
    const orderName = `Order #${orderNumber}`;
    await signInAs(page, request, ['Warehouse']);

    // AC-42.1: from the order list to the order, then Send materials.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Production orders' }).click();
    await page.getByLabel('Status').selectOption('Created');
    await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).click();
    await page.getByRole('link', { name: orderName, exact: true }).click();
    await page.getByRole('main').locator('.page-head .actions').getByRole('link', { name: 'Send materials' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Send materials for order #${orderNumber}` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}/send$`));

    // AC-42.1: each line's figures, with the Warehouse stock read live (decision #232).
    await expect(lineRow(page, cheese.name).getByRole('cell')).toHaveText([
      cheese.name,
      `1,000 ${kg}`,
      `5 ${kg}`,
      `995 ${kg}`,
      `975 to 1,015 ${kg}`,
      `1,200 ${kg}`,
      kg,
    ]);
    await expect(lineRow(page, starch.name).getByRole('cell').nth(5)).toHaveText(`500 ${kg}`);
    const cheeseQuantity = page.getByRole('textbox', { name: `Quantity to send ${cheese.name}` });
    const starchQuantity = page.getByRole('textbox', { name: `Quantity to send ${starch.name}` });
    await expect(cheeseQuantity).toHaveValue('');

    // AC-42.1: empty rows are refused on the screen; nothing is sent.
    const sendButton = page.getByRole('main').getByRole('button', { name: 'Send materials' });
    await sendButton.click();
    const messages = page.getByRole('main').locator('.msg--error');
    await expect(messages).toBeFocused();
    await expect(page.locator(`#quantity-${cheese.id}-error`)).toHaveText(
      `Enter a quantity for ${cheese.name} (0 if none is sent).`,
    );

    // AC-42.3: 1,015.001 kg is outside 975 to 1,015 kg. The dialog lists what will be sent; the API refuses it.
    await cheeseQuantity.fill('1015.001');
    await starchQuantity.fill('15');
    await sendButton.click();
    const dialog = page.getByRole('dialog', { name: `Send materials for order #${orderNumber}?` });
    await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expect(dialog.getByRole('table', { name: 'Quantities to send' }).getByRole('row').nth(1)).toHaveText(
      `${cheese.name}1,015.001 ${kg}`,
    );
    await expectAccessibleAtEverySize(page, 'Send materials, with the dialog open', { sizes: phoneAndDesktop });
    await dialog.getByRole('button', { name: 'Send materials' }).click();
    const range = `${cheese.name}: send must be between 975 and 1,015 ${kg} (planned 1,000 ${kg}, leftover applied 5 ${kg}).`;
    await expect(dialog.locator('.msg--error')).toHaveText(`!Nothing was changed.${range}`);
    await browserChecks.expectRefusalLogged(`/api/v1/production-orders/${orderNumber}/send`, 400);
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(messages).toHaveText(`!Nothing was changed.${range}`);
    await expect(page.locator(`#quantity-${cheese.id}-error`)).toHaveText(range);
    await expect(cheeseQuantity).toHaveValue('1015.001');
    await expectAccessibleAtEverySize(page, 'Send materials, with a refusal under a row');

    // AC-42.2: 995 kg is confirmed and sent; the detail replaces the form, InProduction, with the banner.
    await cheeseQuantity.fill('995');
    await sendButton.click();
    await dialog.getByRole('button', { name: 'Send materials' }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(`${orderName} InProduction`);
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}$`));
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`${orderName} is now InProduction.`);
    const sent = page.locator('.groups > div').filter({ hasText: /^Sent/ }).first();
    await expect(sent).toHaveText(
      `SentLeftover applied5 ${kg}Warehouse send995 ${kg}Complementary sends0 ${kg}Carried leftover0 ${kg}`,
    );
    // Design 12.1: the form's history entry was replaced, so Back goes to the order as it was opened, not to the form.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}$`));
    await expect(title).toHaveText(`${orderName} InProduction`);

    // AC-42.3: the Stock screen shows 1,000 kg of Cheese in production storage (the 5 kg leftover and the 995 kg sent).
    // The list is newest first (design 5.5), so this test's raw materials are on page 1 of the raw materials.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Stock' }).click();
    await page.getByLabel('Type').selectOption('RawMaterial');
    await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).click();
    const stockRow = page.getByRole('row').filter({ hasText: `${cheese.name} (#${cheese.id})` });
    await expect(stockRow.locator('[data-label="Production storage"]')).toHaveText(`1,000 ${kg}`);
    await expect(stockRow.locator('[data-label="Warehouse"]')).toHaveText(`205 ${kg}`);
  });
});
