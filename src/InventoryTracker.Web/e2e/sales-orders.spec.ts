/**
 * Sales orders, list, detail and cancel, in a real browser (T-061; US-51, US-54; design 16.21, 16.23), through the
 * Release build of the API, in Edge and in Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusal the path shows on purpose
 * brings the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **No production order is sent**, so the spec runs in the ordinary `edge` and `chrome` projects, beside the other
 * specs, and is not one of playwright.config.ts's `orderSendingSpecs` (decision #324). The one shipment it makes,
 * through the API, takes Warehouse stock of its own item only. Names carry a random part: every test of a run shares
 * one database. Kept to one test (decision #311: two workers for the whole run).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, createUser, firstManager, signInAs, signInOnScreen } from './support/session.ts';

/** What {@link seed} adds. */
interface Seeded {
  /** The first Manager's `Authorization` header, to ship order C while the Seller has it open (AC-54.2). */
  readonly authorization: string;
  readonly deliNorte: { readonly id: number; readonly name: string };
  readonly cafeSur: { readonly id: number; readonly name: string };
  readonly cheese: string;
  readonly product: string;
  /** A: Deli Norte, two lines, a reference; cancelled on screen (AC-54.1). */
  readonly orderA: number;
  /** B: Cafe Sur, deactivated after the order was made (AC-29.4); stays Created. */
  readonly orderB: number;
  /** C: Deli Norte, 5 kg of Cheese; shipped through the API while open on screen (AC-54.2). */
  readonly orderC: number;
}

/**
 * Adds, through the API as the first Manager: the units kg and Bag, Cheese (raw material, 10 kg received into the
 * Warehouse, so order C can ship) and Shredded cheese 1 kg bag (finished product); the customers Deli Norte and, with a
 * long name (design 12.8: names wrap, the id stays whole), Cafe Sur; sales orders A, B and C; then Cafe Sur is
 * deactivated, which leaves B Created (AC-29.4).
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function post(path: string, data: object, status = 201): Promise<{ id: number; number: number }> {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(status);
    return (await response.json()) as { id: number; number: number };
  }
  const kg = await post('/api/v1/units', { name: `kg ${tag}` });
  const bag = await post('/api/v1/units', { name: `Bag ${tag}` });
  const cheese = `Cheese ${tag}`;
  const product = `Shredded cheese 1 kg bag ${tag}`;
  const cheeseItem = await post('/api/v1/items', { name: cheese, type: 'RawMaterial', unitId: kg.id });
  const productItem = await post('/api/v1/items', { name: product, type: 'FinishedProduct', unitId: bag.id });
  await post('/api/v1/receipts', { itemId: cheeseItem.id, quantity: 10, receiptDate: new Date().toISOString().slice(0, 10) });
  const deliName = `Deli Norte ${tag}`;
  const cafeName = `Cafe Sur Distribuidora Gastronomica del Centro Historico ${tag}`;
  const deli = await post('/api/v1/customers', { name: deliName });
  const cafe = await post('/api/v1/customers', { name: cafeName });
  const orderA = await post('/api/v1/sales-orders', {
    customerId: deli.id,
    customerReference: `PO-${tag}`,
    lines: [
      { itemId: productItem.id, quantity: 500 },
      { itemId: cheeseItem.id, quantity: 2.5 },
    ],
  });
  const orderB = await post('/api/v1/sales-orders', { customerId: cafe.id, lines: [{ itemId: cheeseItem.id, quantity: 1 }] });
  const orderC = await post('/api/v1/sales-orders', { customerId: deli.id, lines: [{ itemId: cheeseItem.id, quantity: 5 }] });
  await post(`/api/v1/customers/${cafe.id}/deactivate`, {}, 200);
  return {
    authorization,
    deliNorte: { id: deli.id, name: deliName },
    cafeSur: { id: cafe.id, name: cafeName },
    cheese,
    product,
    orderA: orderA.number,
    orderB: orderB.number,
    orderC: orderC.number,
  };
}

/** Opens a screen from the main menu, in the app, so the session in memory is kept (AC-34.5). */
async function openFromMenu(page: Page, entry: string) {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: entry }).click();
  await expect(page.getByRole('heading', { level: 1, name: entry })).toBeVisible();
}

/** Chooses a record in a filter picker by typing its name and pressing Enter (F-13). */
async function choose(page: Page, label: string, name: string) {
  const picker = page.getByRole('combobox', { name: label });
  await expect(picker).toBeEditable();
  await picker.fill(name);
  await picker.press('Enter');
  await expect(picker).toHaveValue(name);
}

/** Two boxes overlap when they share any area. */
function overlap(a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Design 12.9, 20, decision #335: the filter bar with three fields, two of them pickers holding a chosen record, at
 * 1280 and 768 px. Each picker field keeps at least 280 px, its suffix ends inside its field box, and no field
 * overlaps another or Apply filters (the bar wraps instead). Below 640 px the bar stacks every field at full width,
 * which the accessibility check's sideways-scrolling test covers.
 */
async function expectFilterBarLaidOut(page: Page) {
  const original = page.viewportSize();
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 720 });
    const fields = await page.locator('.filters > .field').evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height, picker: element.querySelector('.picker') !== null };
      }),
    );
    const apply = await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).boundingBox();
    if (apply === null || fields.length !== 3) {
      throw new Error(`expected three filter fields and Apply filters at ${width} px, found ${fields.length} fields`);
    }
    for (const field of fields.filter((candidate) => candidate.picker)) {
      expect(field.width, `a picker filter's width at ${width} px`).toBeGreaterThanOrEqual(280);
    }
    const boxes = [...fields, apply];
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(overlap(boxes[i]!, boxes[j]!), `filter boxes ${i} and ${j} overlap at ${width} px`).toBe(false);
      }
    }
    for (const label of ['Customer', 'Item']) {
      const field = page.locator('.filters .picker__field').filter({ has: page.getByRole('combobox', { name: label }) });
      const fieldBox = await field.boundingBox();
      const suffix = await field.locator('.picker__id').boundingBox();
      if (fieldBox === null || suffix === null) {
        throw new Error(`the ${label} filter or its suffix is not on the page at ${width} px`);
      }
      expect(suffix.x + suffix.width, `the ${label} suffix ends inside its field at ${width} px`).toBeLessThanOrEqual(
        fieldBox.x + fieldBox.width,
      );
    }
  }
  if (original !== null) {
    await page.setViewportSize(original);
  }
}

/** The phone and desktop sizes, for a dialog's check (as the customers and returns specs check theirs). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

test.describe('Sales orders (US-51, US-54, design 16.21, 16.23)', () => {
  // AC-51.1: a Seller lists the sales orders, an inactive customer marked (F-10), and combines Status, Customer and
  // Item (pickers, "Any customer" and "Any item" while empty) into the address; the filter bar keeps its layout at
  // 1280 and 768 px, and the filtered list is checked at the four sizes. AC-51.2: order A's detail (checked at the four
  // sizes). AC-54.1: a blank reason is refused in the dialog (checked at phone and desktop), then A is cancelled with
  // its reason. AC-54.2: order C, shipped by someone else while open, is refused word for word. AC-51.3, F-11: a
  // Warehouse user sees Ship and no Cancel on a Created order, and no action on a Shipped one.
  test('PRD 18, AC-51.1 to AC-51.3, AC-54.1, AC-54.2: list, combined filters, detail, cancel, refusal, Warehouse view', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seed(request, tag);
    const { deliNorte, cafeSur, orderA, orderB, orderC } = seeded;
    await signInAs(page, request, ['Seller']);

    const main = page.getByRole('main');
    const title = main.getByRole('heading', { level: 1 });
    const actions = main.locator('.page-head .actions');
    const banner = page.locator('.msg--success .msg__body');
    const table = page.getByRole('table');
    const rowOf = (number: number) =>
      page.getByRole('row').filter({ has: page.getByRole('link', { name: `Sales order #${number}`, exact: true }) });
    const deliLabel = `${deliNorte.name} (#${deliNorte.id})`;
    const cafeLabel = `${cafeSur.name} (#${cafeSur.id}) (inactive)`;

    // AC-51.1, F-10: newest first on page 1; B's customer, deactivated since, is marked; the Seller has New sales order.
    await openFromMenu(page, 'Sales orders');
    await expect(rowOf(orderB).getByRole('cell').nth(1)).toHaveText(cafeLabel);
    await expect(rowOf(orderA).getByRole('cell').nth(2)).toHaveText(`PO-${tag}`);
    await expect(rowOf(orderA).getByRole('cell').nth(6)).toHaveText('2');
    await expect(actions.getByRole('link')).toHaveText(['New sales order']);

    // Design 16.21, decision #335: the empty pickers say what an empty filter means.
    await expect(page.getByRole('combobox', { name: 'Customer' })).toHaveAttribute('placeholder', 'Any customer');
    await expect(page.getByRole('combobox', { name: 'Item' })).toHaveAttribute('placeholder', 'Any item');

    // AC-51.1: the three filters combine; only A is Created, for Deli Norte, with a line of the bag.
    await page.getByLabel('Status').selectOption({ label: 'Created' });
    await choose(page, 'Customer', deliNorte.name);
    await choose(page, 'Item', seeded.product);
    await expectFilterBarLaidOut(page);
    await main.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(new RegExp(`/sales-orders\\?status=Created&customerId=${deliNorte.id}&itemId=\\d+$`));
    await expect(table.getByRole('link')).toHaveText([`Sales order #${orderA}`]);
    await expect(rowOf(orderA).getByRole('cell').nth(1)).toHaveText(deliLabel);
    await expectAccessibleAtEverySize(page, 'Sales orders, filtered by status, customer and item');

    // AC-51.2: A's detail: the facts, the lines in the order entered, the history.
    await rowOf(orderA).getByRole('link', { name: `Sales order #${orderA}` }).click();
    await expect(title).toHaveText(`Sales order #${orderA} Created`);
    const fact = (label: string) => page.locator('.facts > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
    await expect(fact('Customer')).toHaveText(deliLabel);
    await expect(fact('Customer reference')).toHaveText(`PO-${tag}`);
    await expect(fact('Shipped')).toHaveText('-none');
    const lines = page.getByRole('table', { name: `Lines of sales order #${orderA}` });
    await expect(lines.getByRole('row').nth(1)).toContainText(`${seeded.product}Finished product`);
    await expect(lines.getByRole('row').nth(2)).toContainText(`${seeded.cheese}Raw material`);
    await expect(lines.getByRole('row').nth(2)).toContainText('2.5 kg');
    await expect(actions.getByRole('button')).toHaveText(['Cancel sales order', 'Refresh']);
    await expectAccessibleAtEverySize(page, 'Sales order, Created, Seller');

    // AC-54.1: a blank reason is refused in the dialog and nothing is sent; then A is cancelled with its reason.
    await actions.getByRole('button', { name: 'Cancel sales order' }).click();
    const cancelDialog = page.getByRole('dialog', { name: `Cancel sales order #${orderA} for ${deliLabel}?` });
    const reason = cancelDialog.getByRole('textbox', { name: 'Reason' });
    await expect(reason).toBeFocused();
    await cancelDialog.getByRole('button', { name: 'Cancel sales order' }).click();
    await expect(cancelDialog.locator('#reason-error')).toHaveText('Reason is required.');
    await expectAccessibleAtEverySize(page, 'Sales order, the cancel dialog with the reason check', { sizes: phoneAndDesktop });
    await reason.fill('Customer changed the order\nto 400 bags');
    await cancelDialog.getByRole('button', { name: 'Cancel sales order' }).click();
    await expect(cancelDialog).toHaveCount(0);
    await expect(banner).toHaveText(`Sales order #${orderA} is now Cancelled.`);
    await expect(title).toHaveText(`Sales order #${orderA} Cancelled`);
    expect(await fact('Cancellation reason').innerText()).toBe('Customer changed the order\nto 400 bags');
    await expect(actions.getByRole('button')).toHaveText(['Refresh']);

    // AC-54.2: C is open on screen when the Warehouse ships it; the cancel is refused word for word in the dialog,
    // copied to the screen on Go back, and Refresh shows C Shipped with no action (AC-51.3).
    await page.getByRole('link', { name: 'Back to sales orders' }).click();
    await rowOf(orderC).getByRole('link', { name: `Sales order #${orderC}` }).click();
    await expect(title).toHaveText(`Sales order #${orderC} Created`);
    const shipped = await request.post(`/api/v1/sales-orders/${orderC}/ship`, {
      headers: { Authorization: seeded.authorization },
      data: {},
    });
    expect(shipped.status(), 'shipping order C through the API').toBe(200);
    await actions.getByRole('button', { name: 'Cancel sales order' }).click();
    const refusedDialog = page.getByRole('dialog');
    await refusedDialog.getByRole('textbox', { name: 'Reason' }).fill('Too late');
    await refusedDialog.getByRole('button', { name: 'Cancel sales order' }).click();
    const refusal = '!Nothing was changed.This sales order has been shipped and cannot be cancelled.';
    await expect(refusedDialog.locator('.msg--error')).toHaveText(refusal);
    await browserChecks.expectRefusalLogged(`/api/v1/sales-orders/${orderC}/cancel`, 409);
    await refusedDialog.getByRole('button', { name: 'Go back' }).click();
    await expect(refusedDialog).toHaveCount(0);
    await expect(main.locator('.msg--error')).toHaveText(refusal);
    await actions.getByRole('button', { name: 'Refresh' }).click();
    await expect(title).toHaveText(`Sales order #${orderC} Shipped`);
    await expect(actions.getByRole('button')).toHaveText(['Refresh']);

    // AC-51.3, F-11: a Warehouse user sees Ship (and no Cancel) on B, which is Created for an inactive customer, and no
    // action on C, which is Shipped; no New sales order on the list.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signInOnScreen(page, await createUser(request, ['Warehouse']));
    await openFromMenu(page, 'Sales orders');
    await expect(actions.getByRole('link')).toHaveCount(0);
    await rowOf(orderB).getByRole('link', { name: `Sales order #${orderB}` }).click();
    await expect(title).toHaveText(`Sales order #${orderB} Created`);
    await expect(fact('Customer')).toHaveText(cafeLabel);
    await expect(actions.getByRole('button')).toHaveText(['Ship', 'Refresh']);
    await expect(actions.getByRole('button', { name: 'Ship' })).toHaveClass('btn btn--primary');
    await page.getByRole('link', { name: 'Back to sales orders' }).click();
    await rowOf(orderC).getByRole('link', { name: `Sales order #${orderC}` }).click();
    await expect(title).toHaveText(`Sales order #${orderC} Shipped`);
    await expect(actions.getByRole('button')).toHaveText(['Refresh']);
  });
});
