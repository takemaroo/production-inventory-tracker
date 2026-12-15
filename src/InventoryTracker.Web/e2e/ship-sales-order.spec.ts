/**
 * Ship a sales order in a real browser (T-063; US-53, US-55's busy state; design 16.23), through the Release build of
 * the API, in Edge and in Chrome. The tests name the criteria they prove.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusal the first test shows on
 * purpose brings the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **No production order is sent**, so the spec runs in the ordinary `edge` and `chrome` projects, beside the other
 * specs, and is not one of playwright.config.ts's `orderSendingSpecs` (decision #324). Each shipment takes Warehouse
 * stock of its own items only. Names carry a random part: every test of a run shares one database.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize, waitForStillPage, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** Posts as the first Manager and checks the status; returns the answer's `id` and `number`. */
type Post = (path: string, data: object, status?: number) => Promise<{ id: number; number: number }>;

/** Signs in through the API as the first Manager and returns a {@link Post} that sends with that token. */
async function managerPost(request: APIRequestContext): Promise<Post> {
  const authorization = await apiSignIn(request, firstManager());
  return async (path, data, status = 201) => {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  };
}

/** Today in UTC, "2026-12-15": a receipt date may not be later than today (UTC). */
const today = () => new Date().toISOString().slice(0, 10);

/** Opens a screen from the main menu, in the app, so the session in memory is kept (AC-34.5). */
async function openFromMenu(page: Page, entry: string) {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: entry }).click();
  await expect(page.getByRole('heading', { level: 1, name: entry })).toBeVisible();
}

/** Opens sales order `number` from the list, newest first, where a sales order made a moment ago is on page 1. */
async function openSalesOrder(page: Page, number: number) {
  await openFromMenu(page, 'Sales orders');
  await page.getByRole('link', { name: `Sales order #${number}`, exact: true }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(`Sales order #${number} Created`);
}

/** Writes a line to the test run's output (the list reporter prints it under the test), for the times measured. */
function report(line: string) {
  test.info().annotations.push({ type: 'measured', description: line });
  process.stdout.write(`${line}\n`);
}

test.describe('Ship a sales order (US-53, US-55, design 16.23)', () => {
  // AC-53.1: a Warehouse user opens a Created sales order and presses Ship: the dialog lists each line with its quantity
  // and the item's Warehouse stock now, with the optional note focused; it passes the accessibility check at the four
  // sizes. AC-53.2: with 401 Bag of 500 in the Warehouse the shipment is refused word for word in the dialog, the note
  // kept, copied to the detail on Go back, and the order stays Created. Once the stock is there, shipping with a note
  // shows the order Shipped, by whom, when and with the note, and the banner.
  test('PRD 18, AC-53.1, AC-53.2: dialog with lines and stock, the stock refusal, then shipped with a note', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const post = await managerPost(request);
    const bag = await post('/api/v1/units', { name: `Bag ${tag}` });
    const kg = await post('/api/v1/units', { name: `kg ${tag}` });
    const product = `Shredded cheese 1 kg bag ${tag}`;
    const cheese = `Cheese ${tag}`;
    const productItem = await post('/api/v1/items', { name: product, type: 'FinishedProduct', unitId: bag.id });
    const cheeseItem = await post('/api/v1/items', { name: cheese, type: 'RawMaterial', unitId: kg.id });
    // Design 16.23's example: 401 Bag in the Warehouse (a Manager's adjustment: receipts are for raw materials only).
    const adjust = (quantity: number) =>
      post('/api/v1/adjustments', { itemId: productItem.id, location: 'Warehouse', quantity, reason: `End-to-end ${tag}` });
    await adjust(401);
    await post('/api/v1/receipts', { itemId: cheeseItem.id, quantity: 10, receiptDate: today() });
    const customerName = `Cafe Sur ${tag}`;
    const customer = await post('/api/v1/customers', { name: customerName });
    const order = await post('/api/v1/sales-orders', {
      customerId: customer.id,
      lines: [
        { itemId: productItem.id, quantity: 500 },
        { itemId: cheeseItem.id, quantity: 2.5 },
      ],
    });
    const user = await signInAs(page, request, ['Warehouse']);
    await openSalesOrder(page, order.number);

    const main = page.getByRole('main');
    const shipButton = main.locator('.page-head .actions').getByRole('button', { name: 'Ship' });
    const dialog = page.getByRole('dialog', { name: `Ship sales order #${order.number} for ${customerName} (#${customer.id})?` });
    const note = dialog.getByRole('textbox', { name: 'Shipment note (optional)' });
    const lines = dialog.getByRole('table', { name: `Lines to ship on sales order #${order.number}` }).getByRole('row');

    // AC-53.1: the lines, the stock as it is (no comparison, row 70), the note focused (design 12.5).
    await shipButton.click();
    await expect(dialog).toBeVisible();
    await expect(note).toBeFocused();
    await expect(lines.nth(1)).toHaveText(`${product}500 Bag ${tag}401 Bag ${tag}`);
    await expect(lines.nth(2)).toHaveText(`${cheese}2.5 kg ${tag}10 kg ${tag}`);
    await expectAccessibleAtEverySize(page, 'Sales order, the ship dialog');

    // AC-53.2: refused word for word in the dialog; the note stays; copied to the detail on Go back; still Created.
    await note.fill(`Delivery note ${tag}`);
    await dialog.getByRole('button', { name: 'Ship sales order' }).click();
    const refusal =
      `!Nothing was changed.Not enough stock: ${product} in Warehouse has 401 Bag ${tag}; ` +
      `sales order #${order.number} needs 500 Bag ${tag}.`;
    await expect(dialog.locator('.msg--error')).toHaveText(refusal);
    await browserChecks.expectRefusalLogged(`/api/v1/sales-orders/${order.number}/ship`, 409);
    await expect(note).toHaveValue(`Delivery note ${tag}`);
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(main.locator('.msg--error')).toHaveText(refusal);
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(`Sales order #${order.number} Created`);

    // AC-53.1: the missing 99 Bag arrive; the dialog opens afresh (empty note, the new stock) and ships the order.
    await adjust(99);
    await shipButton.click();
    await expect(note).toHaveValue('');
    await expect(lines.nth(1)).toHaveText(`${product}500 Bag ${tag}500 Bag ${tag}`);
    await note.fill(`Delivery note ${tag}`);
    await dialog.getByRole('button', { name: 'Ship sales order' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`Sales order #${order.number} is now Shipped.`);
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(`Sales order #${order.number} Shipped`);
    const fact = (label: string) => page.locator('.facts > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
    await expect(fact('Shipped')).toContainText(`by ${user.email}`);
    await expect(fact('Shipment note')).toHaveText(`Delivery note ${tag}`);
    await expect(main.locator('.page-head .actions').getByRole('button')).toHaveText(['Refresh']);
  });

  // T-063's criteria, US-55, decision #232: a 500-line sales order (AC-24.5's maximum). Its dialog shows every line's
  // stock read in pages of `GET /stock`, each page once, never one request per line (the number and the time are
  // reported; "at most 5" is proven by ShipDialog.test.tsx, see below); at 1280, 768 and 360 px the table scrolls inside
  // the dialog body while Go back and Ship sales order stay fully in view; the dialog passes the accessibility check at
  // phone and desktop size; the shipment is answered and the order shows Shipped (the time from the press to the
  // answer, and to Shipped on screen, is reported).
  test('US-55, AC-53.1: a 500-line sales order: paged stock, scrolling dialog, shipped', async ({
    page,
    request,
  }) => {
    // Seeding 500 items with their stock takes about 1,000 requests; the limit only stops a test that hangs.
    test.setTimeout(240_000);
    const tag = randomBytes(4).toString('hex');
    const seedStarted = Date.now();
    const post = await managerPost(request);
    const box = await post('/api/v1/units', { name: `Box ${tag}` });
    // 500 raw materials, each with 20 Box received, made 10 at a time: the API writes one at a time (SQLite), so more at
    // once would only queue. Names end with the line number, so the last line is easy to find.
    const itemIds: number[] = [];
    for (let start = 0; start < 500; start += 10) {
      const made = await Promise.all(
        Array.from({ length: 10 }, async (_, offset) => {
          const item = await post('/api/v1/items', { name: `Part ${tag} ${start + offset + 1}`, type: 'RawMaterial', unitId: box.id });
          await post('/api/v1/receipts', { itemId: item.id, quantity: 20, receiptDate: today() });
          return item.id;
        }),
      );
      itemIds.push(...made);
    }
    const customer = await post('/api/v1/customers', { name: `Deli Norte ${tag}` });
    const order = await post('/api/v1/sales-orders', {
      customerId: customer.id,
      lines: itemIds.map((itemId) => ({ itemId, quantity: 10 })),
    });
    report(`T-063: seeding 500 items, their receipts and the sales order took ${Date.now() - seedStarted} ms.`);
    await signInAs(page, request, ['Warehouse']);
    await openSalesOrder(page, order.number);

    // Decision #232: the stock requests the dialog makes, counted from the press of Ship.
    const stockRequests: string[] = [];
    page.on('request', (sent) => {
      if (new URL(sent.url()).pathname.startsWith('/api/v1/stock')) {
        stockRequests.push(sent.url());
      }
    });
    const dialog = page.getByRole('dialog', { name: `Ship sales order #${order.number} for Deli Norte ${tag} (#${customer.id})?` });
    const rows = dialog.getByRole('table', { name: `Lines to ship on sales order #${order.number}` }).getByRole('row');
    const openedAt = Date.now();
    await page.getByRole('main').locator('.page-head .actions').getByRole('button', { name: 'Ship' }).click();
    await expect(rows).toHaveCount(501);
    await expect(rows.nth(500)).toHaveText(`Part ${tag} 50010 Box ${tag}20 Box ${tag}`);
    const openedMs = Date.now() - openedAt;
    // Decision #232: pages 1, 2, 3 ... of the stock list, each once, until every line's item was found. How many pages
    // that takes depends on where the order's items sit in the list, newest item first (design 2.5). Alone, this
    // order's 500 items are the newest 500, so it takes 5 pages (measured: pages 1 to 5). In a full run the other
    // browser's copy of this test makes its 500 items at the same moment, the two sets interleave, and it takes about
    // 10, so the count is reported rather than held to 5 here; the component test proves at most 5 for a 500-item list.
    const pages = stockRequests.map((address) => new URL(address));
    expect(pages.map((address) => address.pathname + address.search)).toEqual(
      pages.map((_, index) => `/api/v1/stock?page=${index + 1}&pageSize=100`),
    );
    report(`T-063: 500-line ship dialog: ${stockRequests.length} stock requests; every line's stock shown ${openedMs} ms after Ship.`);

    // Design 16.23, 20.5: "The table scrolls inside the dialog body for long orders; the buttons stay visible."
    const body = dialog.locator('.dialog__body');
    const goBack = dialog.getByRole('button', { name: 'Go back' });
    const confirm = dialog.getByRole('button', { name: 'Ship sales order' });
    for (const size of [
      { width: 1280, height: 720 },
      { width: 768, height: 1024 },
      { width: 360, height: 640 },
    ]) {
      await page.setViewportSize(size);
      await waitForStillPage(page);
      expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight), `body scrolls at ${size.width} px`).toBe(true);
      await body.evaluate((element) => element.scrollTo({ top: 0 }));
      await expect(rows.nth(1)).toBeInViewport();
      await expect(goBack).toBeInViewport({ ratio: 1 });
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await body.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
      await expect(rows.nth(500)).toBeInViewport();
      await expect(confirm).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await expectAccessibleAtEverySize(page, 'Sales order, the ship dialog of a 500-line order', {
      sizes: windowSizes.filter((size) => size.width === 360 || size.width === 1280),
    });

    // US-55: the shipment is answered and the order shows Shipped. The time is from the press to the API's answer, and
    // to Shipped on screen (AC-55.1's 1-second target is the API's, measured at the PRD volume by SalesPerformanceTests;
    // this run shares its throwaway API with the other specs, so its time is reported, not asserted).
    const answered = page.waitForResponse((response) => response.url().endsWith(`/api/v1/sales-orders/${order.number}/ship`));
    const shippedAt = Date.now();
    await confirm.click();
    const response = await answered;
    const answeredMs = Date.now() - shippedAt;
    expect(response.status()).toBe(200);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(`Sales order #${order.number} Shipped`);
    const shownMs = Date.now() - shippedAt;
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`Sales order #${order.number} is now Shipped.`);
    await expect(page.getByRole('table', { name: `Lines of sales order #${order.number}` }).getByRole('row')).toHaveCount(501);
    report(`T-063: 500-line shipment: answered 200 in ${answeredMs} ms; shown Shipped ${shownMs} ms after the press.`);
  });
});
