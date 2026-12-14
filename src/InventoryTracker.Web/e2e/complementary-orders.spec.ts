/**
 * Complementary orders, list and detail, approve and reject, in a real browser (T-056; US-46, design 16.11 and 16.12),
 * through the Release build of the API, in Edge and in Chrome. The test names the criteria it proves.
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
import type { APIRequestContext } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { cancelOrdersInProduction } from './support/ordersInProduction.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What {@link seed} adds. */
interface Seeded {
  readonly kg: string;
  readonly cheese: string;
  readonly starch: string;
  readonly productName: string;
  readonly orderNumber: number;
  /** The three complementary orders requested for the order, oldest first. */
  readonly requests: readonly [number, number, number];
  /** The first Manager's `Authorization` header, for the rejection that sets up AC-46.3's refusal. */
  readonly authorization: string;
}

/**
 * Adds, through the API as the first Manager, design 16.12's example: the units kg and Bag; Cheese and Potato starch
 * received into the Warehouse; Shredded cheese 1 kg bag with a recipe of 1 kg of Cheese and 0.015 kg of Potato starch
 * per Bag; order N for 1,000 Bag, sent with the planned 1,000 kg and 15 kg, so it is InProduction (US-15); then three
 * requests for extra material (US-16; a Manager may raise one, decision #14): 20 kg of Cheese and 2.5 kg of Potato
 * starch, then 5 kg and 7 kg of Cheese. Names are unique to the run: every test shares one database.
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
  const cheese = `Cheese ${tag}`;
  const starch = `Potato starch ${tag}`;
  const productName = `Shredded cheese 1 kg bag ${tag}`;
  const cheeseItem = await call('post', '/api/v1/items', { name: cheese, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const starchItem = await call('post', '/api/v1/items', { name: starch, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const product = await call('post', '/api/v1/items', { name: productName, type: 'FinishedProduct', unitId: bagUnit.id }, 201);
  const recipe = { lines: [{ itemId: cheeseItem.id, amountPerUnit: 1 }, { itemId: starchItem.id, amountPerUnit: 0.015 }] };
  await call('put', `/api/v1/items/${product.id}/recipe`, recipe, 200);
  const receiptDate = new Date().toISOString().slice(0, 10);
  await call('post', '/api/v1/receipts', { itemId: cheeseItem.id, quantity: 1200, receiptDate }, 201);
  await call('post', '/api/v1/receipts', { itemId: starchItem.id, quantity: 500, receiptDate }, 201);
  const order = await call('post', '/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 }, 201);
  const sendLines = [{ itemId: cheeseItem.id, quantity: 1000 }, { itemId: starchItem.id, quantity: 15 }];
  await call('post', `/api/v1/production-orders/${order.number}/send`, { lines: sendLines }, 200);
  const requestPath = `/api/v1/production-orders/${order.number}/complementary-orders`;
  const reason = 'Hopper spill at start of run';
  const first = await call(
    'post',
    requestPath,
    { reason, lines: [{ itemId: cheeseItem.id, requestedAmount: 20 }, { itemId: starchItem.id, requestedAmount: 2.5 }] },
    201,
  );
  const second = await call('post', requestPath, { reason, lines: [{ itemId: cheeseItem.id, requestedAmount: 5 }] }, 201);
  const third = await call('post', requestPath, { reason, lines: [{ itemId: cheeseItem.id, requestedAmount: 7 }] }, 201);
  return {
    kg,
    cheese,
    starch,
    productName,
    orderNumber: order.number,
    requests: [first.number, second.number, third.number],
    authorization,
  };
}

test.describe('Complementary orders (US-46, design 16.11 and 16.12)', () => {
  // Decision #324: no order is left in production for the next spec that sends, whatever happened in the test.
  test.afterEach(async ({ request }) => {
    await cancelOrdersInProduction(request);
  });

  // Decision #207: an order number that is not a whole number is refused on the screen and nothing is requested; PRD
  // section 18, F-15: the list with that message passes the accessibility check at the four sizes. AC-46.1: the list
  // filtered by status and parent order number (in the address) shows the three requests with their materials, the
  // parent order as a link; the detail shows the sub-line with the product, the reason, the accepted ranges and the
  // history, and passes the accessibility check. AC-46.2: a Manager approves one (Approved, banner, Send material
  // offered) and rejects another with a note (Rejected with the note). AC-46.3: a record rejected by someone else while
  // the approve dialog is open is refused word for word in the dialog, and the message stays once it is closed.
  test('PRD 18, AC-46.1 to AC-46.3: filter, open, approve, reject, and a decision made meanwhile', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const { kg, cheese, starch, productName, orderNumber, requests, authorization } = await seed(request, tag);
    const [first, second, third] = requests;
    await signInAs(page, request, ['Manager']);

    /**
     * Back to the list (unfiltered, newest first, so this run's records are on page 1) and into record `number`, the
     * way a user goes: a full page load would end the session, which lives in the page's memory only (AC-34.5).
     */
    async function openFromList(number: number) {
      await page.getByRole('link', { name: 'Back to complementary orders' }).click();
      await page.getByRole('link', { name: `#${number}`, exact: true }).click();
    }

    // Design 16.11: from the menu to the list.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Complementary orders' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Complementary orders' })).toBeVisible();

    // Decision #207: "12a" is refused on the screen; the address does not change.
    const orderField = page.getByLabel('Order number');
    const apply = page.getByRole('main').getByRole('button', { name: 'Apply filters' });
    await orderField.fill(`${orderNumber}a`);
    await apply.click();
    const messages = page.getByRole('main').locator('.msg--error');
    await expect(messages).toBeFocused();
    await expect(messages).toHaveText('!Enter an order number such as 12.');
    await expect(page.locator('#orderNumber-error')).toHaveText('Enter an order number such as 12.');
    await expect(page).toHaveURL(/\/complementary-orders$/);
    await expectAccessibleAtEverySize(page, 'Complementary orders, with the order number message');

    // AC-46.1: filtered by status and parent order, into the address, page 1.
    await orderField.fill(String(orderNumber));
    await page.getByLabel('Status').selectOption('PendingApproval');
    await apply.click();
    await expect(page).toHaveURL(new RegExp(`/complementary-orders\\?status=PendingApproval&orderNumber=${orderNumber}$`));
    await expect(messages).toHaveCount(0);
    await expect(page.locator('.list-meta')).toHaveText('3 complementary orders');
    const firstRow = page.getByRole('row').filter({ has: page.getByRole('link', { name: `#${first}`, exact: true }) });
    await expect(firstRow.getByRole('cell')).toHaveText([
      `#${first}`,
      `order #${orderNumber}`,
      'PendingApproval',
      firstManager().email,
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
      `${cheese} 20 ${kg}${starch} 2.5 ${kg}`,
    ]);
    await expect(firstRow.getByRole('link', { name: `order #${orderNumber}` })).toHaveAttribute('href', `/production-orders/${orderNumber}`);

    // AC-46.1: the detail of the first request.
    await firstRow.getByRole('link', { name: `#${first}`, exact: true }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(`Complementary order #${first} PendingApproval`);
    await expect(page.locator('.page-head .sub')).toHaveText(`Extra material for order #${orderNumber}, ${productName}`);
    await expect(page.locator('.facts')).toContainText('ReasonHopper spill at start of run');
    const materials = page.getByRole('table', { name: `Materials requested on complementary order #${first}` });
    await expect(materials.getByRole('row').nth(1).getByRole('cell')).toHaveText([cheese, kg, `20 ${kg}`, `19.6 to 20.4 ${kg}`, '-none']);
    const actions = page.getByRole('main').locator('.page-head .actions');
    await expect(actions.getByRole('button', { name: 'Approve' })).toHaveClass('btn btn--primary');
    await expect(actions.getByRole('button', { name: 'Reject' })).toHaveClass('btn btn--secondary');
    await expectAccessibleAtEverySize(page, 'Complementary order, PendingApproval, Manager');

    // AC-46.2, decision #198: Approve asks first, then the record shows Approved with the banner.
    await actions.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = page.getByRole('dialog', { name: `Approve complementary order #${first} for order #${orderNumber}?` });
    await expect(approveDialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expect(approveDialog.locator('.dialog__body > p')).toHaveText(
      `The Warehouse can then send ${cheese} 20 ${kg}, ${starch} 2.5 ${kg}. This cannot be undone.`,
    );
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(approveDialog).toHaveCount(0);
    const banner = page.locator('.msg--success .msg__body');
    await expect(banner).toHaveText(`Complementary order #${first} is now Approved.`);
    await expect(title).toHaveText(`Complementary order #${first} Approved`);
    await expect(actions.getByRole('link', { name: 'Send material' })).toHaveAttribute('href', `/complementary-orders/${first}/send`);
    await expect(actions.getByRole('button', { name: 'Approve' })).toHaveCount(0);

    // AC-46.2: Reject the second with a note.
    await openFromList(second);
    await expect(title).toHaveText(`Complementary order #${second} PendingApproval`);
    await actions.getByRole('button', { name: 'Reject' }).click();
    const rejectDialog = page.getByRole('dialog', { name: `Reject complementary order #${second} for order #${orderNumber}?` });
    await expect(rejectDialog.getByLabel('Note (optional)')).toBeFocused();
    await rejectDialog.getByLabel('Note (optional)').fill('Use the spare from the last order');
    await rejectDialog.getByRole('button', { name: 'Reject' }).click();
    await expect(rejectDialog).toHaveCount(0);
    await expect(banner).toHaveText(`Complementary order #${second} is now Rejected.`);
    await expect(title).toHaveText(`Complementary order #${second} Rejected`);
    await expect(page.locator('.facts')).toContainText('Rejection noteUse the spare from the last order');
    await expect(actions.getByRole('button')).toHaveText(['Refresh']);

    // AC-46.3: the third is rejected through the API while the approve dialog is open; the approve is refused.
    await openFromList(third);
    await expect(title).toHaveText(`Complementary order #${third} PendingApproval`);
    await actions.getByRole('button', { name: 'Approve' }).click();
    const lateDialog = page.getByRole('dialog', { name: `Approve complementary order #${third} for order #${orderNumber}?` });
    const rejected = await request.post(`/api/v1/complementary-orders/${third}/reject`, {
      headers: { Authorization: authorization },
      data: {},
    });
    expect(rejected.status(), 'rejecting through the API').toBe(200);
    await lateDialog.getByRole('button', { name: 'Approve' }).click();
    const notPending = `Complementary order #${third} is Rejected. Only a PendingApproval complementary order can be approved or rejected.`;
    await expect(lateDialog.locator('.msg--error')).toHaveText(`!Nothing was changed.${notPending}`);
    await browserChecks.expectRefusalLogged(`/api/v1/complementary-orders/${third}/approve`, 409);
    await lateDialog.getByRole('button', { name: 'Go back' }).click();
    await expect(lateDialog).toHaveCount(0);
    await expect(messages).toHaveText(`!Nothing was changed.${notPending}`);
    // Design 12.5: the record is not reloaded by itself; Refresh shows it Rejected.
    await expect(title).toHaveText(`Complementary order #${third} PendingApproval`);
    await actions.getByRole('button', { name: 'Refresh' }).click();
    await expect(title).toHaveText(`Complementary order #${third} Rejected`);
  });
});
