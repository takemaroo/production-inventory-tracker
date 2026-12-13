/**
 * Complete order in a real browser (T-054; US-43, design 16.9), through the Release build of the API, in Edge and in
 * Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console lines, which are named with `expectRefusalLogged` (decision #303).
 *
 * **This spec puts an order in production.** Only one order may be in production at a time (AC-15.10) and every test of
 * the run shares one database, so playwright.config.ts runs it in the `edge-sends-orders` and `chrome-sends-orders`
 * projects, one test at a time across the whole run (`orderSendingSpecs`, decision #324), and `test.afterEach` cancels
 * any order it left in production, whether the test passed or not, so the next spec that sends can.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { cancelOrdersInProduction } from './support/ordersInProduction.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What {@link seedExampleA} adds. */
interface Seeded {
  readonly kg: string;
  readonly bag: string;
  readonly cheese: { readonly id: number; readonly name: string };
  readonly orderNumber: number;
}

/**
 * Adds, through the API as the first Manager, PRD AC-20.5's worked example A up to the completion: the units kg and Bag;
 * Cheese with 1,200 kg received into the Warehouse; Shredded cheese 1 kg bag with a recipe of 1 kg of Cheese per Bag;
 * 5 kg of Cheese in production storage (an adjustment), which is free leftover (AC-15.3); order N for 1,000 Bag, sent
 * with 995 kg (leftover applied 5 kg); and a complementary order of 20 kg, approved and sent. Production storage then
 * holds 1,020 kg of Cheese. Names are unique to the run: every test shares one database.
 */
async function seedExampleA(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function call(method: 'post' | 'put', path: string, data: object | undefined, status: number) {
    const response = await request[method](path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `${method.toUpperCase()} ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  }
  const kg = `kg ${tag}`;
  const bag = `Bag ${tag}`;
  const kgUnit = await call('post', '/api/v1/units', { name: kg }, 201);
  const bagUnit = await call('post', '/api/v1/units', { name: bag }, 201);
  const cheeseName = `Cheese ${tag}`;
  const cheese = await call('post', '/api/v1/items', { name: cheeseName, type: 'RawMaterial', unitId: kgUnit.id }, 201);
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
  // AC-20.5: leftover applied 5 kg, Warehouse send 995 kg (US-15).
  await call('post', `/api/v1/production-orders/${order.number}/send`, { lines: [{ itemId: cheese.id, quantity: 995 }] }, 200);
  // AC-20.5: a complementary order requested, approved and sent, 20 kg (US-16 to US-18).
  const extra = await call(
    'post',
    `/api/v1/production-orders/${order.number}/complementary-orders`,
    { reason: 'End-to-end example A', lines: [{ itemId: cheese.id, requestedAmount: 20 }] },
    201,
  );
  await call('post', `/api/v1/complementary-orders/${extra.number}/approve`, undefined, 200);
  await call('post', `/api/v1/complementary-orders/${extra.number}/send`, { lines: [{ itemId: cheese.id, quantity: 20 }] }, 200);
  return { kg, bag, cheese: { id: cheese.id, name: cheeseName }, orderNumber: order.number };
}

/** Phone and desktop, for the dialog's extra check (as e2e/send-materials.spec.ts checks its dialog). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

test.describe('Complete order (US-43, design 16.9)', () => {
  // Decision #324: no order is left in production for the next spec that sends, whatever happened in the test.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
  });

  // AC-43.1: the form, opened from the order, shows the produced quantity with the product's unit and Cheese's live
  // production storage stock, 1,020 kg (AC-20.5). AC-43.2: empty fields are refused on the screen. AC-43.3: the dialog
  // repeats the produced quantity. AC-43.4: a leftover with no reason is refused under Reason, and a leftover above the
  // stock under the Cheese row, input kept. PRD section 18, F-15: the form with a refusal passes the accessibility check
  // at the four sizes, and the dialog at phone and desktop size. AC-43.3, AC-40.5: completing with 1,001 Bag, 4 kg and
  // a reason opens the detail Completed with example A's variances: actual usage 1,016 kg, +15 kg, +1.50%.
  test('PRD 18, AC-43.1 to AC-43.4: check, refuse, and complete an order with example A', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const { kg, bag, cheese, orderNumber } = await seedExampleA(request, tag);
    const orderName = `Order #${orderNumber}`;
    const completePath = `/api/v1/production-orders/${orderNumber}/complete`;
    await signInAs(page, request, ['Production']);

    // AC-43.1: from the order list to the order, then Complete order.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Production orders' }).click();
    await page.getByLabel('Status').selectOption('InProduction');
    await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).click();
    await page.getByRole('link', { name: orderName, exact: true }).click();
    await page.getByRole('main').locator('.page-head .actions').getByRole('link', { name: 'Complete order' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Complete order #${orderNumber}` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}/complete$`));

    // AC-43.1: Cheese's production storage now (5 + 995 + 20), read live (decision #232); the units beside the inputs.
    const cheeseRow = page
      .getByRole('table', { name: `Materials for order #${orderNumber}` })
      .getByRole('row')
      .filter({ hasText: cheese.name });
    await expect(cheeseRow.getByRole('cell')).toHaveText([cheese.name, `1,020 ${kg}`, kg]);
    const produced = page.getByRole('textbox', { name: 'Produced quantity' });
    const cheeseLeftover = page.getByRole('textbox', { name: `Leftover ${cheese.name}` });
    const reason = page.getByRole('textbox', { name: 'Reason' });
    await expect(page.locator('#producedQuantity-unit')).toHaveText(bag);

    // AC-43.2: empty fields are refused on the screen; nothing is sent.
    const completeButton = page.getByRole('main').getByRole('button', { name: 'Complete order' });
    await completeButton.click();
    const messages = page.getByRole('main').locator('.msg--error');
    await expect(messages).toBeFocused();
    await expect(page.locator('#producedQuantity-error')).toHaveText('Produced quantity is required.');
    await expect(page.locator(`#leftover-${cheese.id}-error`)).toHaveText(`Enter the leftover for ${cheese.name} (0 if none).`);

    // AC-43.3: the dialog repeats the produced quantity and lists the leftover. AC-43.4: 4 kg of leftover with no reason
    // is refused by the API, in the dialog and then under Reason.
    await produced.fill('1001');
    await cheeseLeftover.fill('4');
    await completeButton.click();
    const dialog = page.getByRole('dialog', { name: `Complete order #${orderNumber} with 1,001 ${bag} produced?` });
    await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expect(dialog.getByRole('table', { name: 'Leftover per material' }).getByRole('row').nth(1)).toHaveText(
      `${cheese.name}4 ${kg}`,
    );
    await expectAccessibleAtEverySize(page, 'Complete order, with the dialog open', { sizes: phoneAndDesktop });
    await dialog.getByRole('button', { name: 'Complete order' }).click();
    const needed = 'A reason is required when leftover is recorded.';
    await expect(dialog.locator('.msg--error')).toHaveText(`!Nothing was changed.${needed}`);
    await browserChecks.expectRefusalLogged(completePath, 400);
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(messages).toHaveText(`!Nothing was changed.${needed}`);
    await expect(page.locator('#reason-error')).toHaveText(needed);
    await expect(cheeseLeftover).toHaveValue('4');

    // AC-43.4: 1,021 kg is more than the 1,020 kg in production storage: refused under the Cheese row.
    await reason.fill('Last bag line jammed');
    await cheeseLeftover.fill('1021');
    await completeButton.click();
    await dialog.getByRole('button', { name: 'Complete order' }).click();
    const exceeds = `Leftover for ${cheese.name} cannot exceed the 1,020 ${kg} in production storage.`;
    await expect(dialog.locator('.msg--error')).toHaveText(`!Nothing was changed.${exceeds}`);
    await browserChecks.expectRefusalLogged(completePath, 400);
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(page.locator(`#leftover-${cheese.id}-error`)).toHaveText(exceeds);
    await expect(reason).toHaveValue('Last bag line jammed');
    await expectAccessibleAtEverySize(page, 'Complete order, with a refusal under a row');

    // AC-43.3, AC-20.5: 1,001 Bag produced, 4 kg left, with the reason. The detail replaces the form, Completed.
    await cheeseLeftover.fill('4');
    await completeButton.click();
    await dialog.getByRole('button', { name: 'Complete order' }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(`${orderName} Completed`);
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}$`));
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`${orderName} is now Completed.`);

    // AC-40.5 example A: actual usage 1,016 kg, required 1,001 kg, +15 kg, +1.50%, no "Above tolerance"; output +1 Bag,
    // +0.10%.
    const result = page.locator('.groups > div').filter({ hasText: /^Result/ });
    await expect(result).toHaveText(
      `ResultLeftover entered4 ${kg}Actual usage1,016 ${kg}Required for actual output1,001 ${kg}` +
        `Usage variance+15 ${kg}Usage variance %+1.50%`,
    );
    await expect(page.getByText('Above tolerance')).toHaveCount(0);
    await expect(page.locator('.facts > div').filter({ hasText: /^Output variance/ })).toHaveText(
      `Output variance+1 ${bag}, +0.10%`,
    );
    // Design 12.1: the form's history entry was replaced, so Back goes to the order as it was opened, not to the form.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderNumber}$`));
  });
});
