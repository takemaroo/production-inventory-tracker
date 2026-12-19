/**
 * New sales order in a real browser (T-062; US-52, design 16.22), through the Release build of the API, in Edge and in
 * Chrome (the two projects of playwright.config.ts). The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console line, which is named with `expectRefusalLogged` (decision #303). Kept to one test,
 * with one accessibility pass at the four sizes, because the run has two workers for every spec (decision #311).
 *
 * **No production order is sent**, so the spec runs in the ordinary `edge` and `chrome` projects, beside the other
 * specs, and is not one of playwright.config.ts's `orderSendingSpecs` (decision #324). The sales order it creates
 * stays Created and is never shipped. Names carry a random part: every test of a run shares one database. The empty
 * pickers (no active customers, no items) need a database without them, which the shared run database never is; they
 * are proven by src/screens/sales-orders/NewSalesOrderScreen.test.tsx.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What {@link seed} adds. */
interface Seeded {
  /** The first Manager's `Authorization` header, to deactivate a customer while the Seller has it chosen (AC-52.3). */
  readonly authorization: string;
  readonly bag: string;
  readonly kg: string;
  readonly product: string;
  readonly cheese: string;
  readonly deliNorte: string;
  /** Active when the form opens; deactivated through the API while chosen on screen (AC-52.3, AC-24.4). */
  readonly cafeSur: { readonly id: number; readonly name: string };
  /** Deactivated before the form opens, so the picker never offers it (AC-52.1). */
  readonly closedShop: string;
}

/**
 * Adds, through the API as the first Manager: the units kg and Bag, the raw material Cheese and the finished product
 * Shredded cheese 1 kg bag, with **no stock received** (AC-52.4: 600 Bag is ordered with 0 Bag in the Warehouse); the
 * customers Deli Norte and Cafe Sur (both active), and a third that is deactivated at once.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function post(path: string, data: object, status = 201): Promise<{ id: number }> {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(status);
    return (await response.json()) as { id: number };
  }
  const kg = `kg ${tag}`;
  const bag = `Bag ${tag}`;
  const kgUnit = await post('/api/v1/units', { name: kg });
  const bagUnit = await post('/api/v1/units', { name: bag });
  const cheese = `Cheese ${tag}`;
  const product = `Shredded cheese 1 kg bag ${tag}`;
  await post('/api/v1/items', { name: cheese, type: 'RawMaterial', unitId: kgUnit.id });
  await post('/api/v1/items', { name: product, type: 'FinishedProduct', unitId: bagUnit.id });
  const deliNorte = `Deli Norte ${tag}`;
  const cafeName = `Cafe Sur ${tag}`;
  const closedShop = `Closed shop ${tag}`;
  await post('/api/v1/customers', { name: deliNorte });
  const cafe = await post('/api/v1/customers', { name: cafeName });
  const closed = await post('/api/v1/customers', { name: closedShop });
  await post(`/api/v1/customers/${closed.id}/deactivate`, {}, 200);
  return { authorization, bag, kg, product, cheese, deliNorte, cafeSur: { id: cafe.id, name: cafeName }, closedShop };
}

/** Chooses a record in a picker by typing its whole (unique) name, then the keyboard (design 12.9). */
async function choose(page: Page, pickerName: string, name: string): Promise<void> {
  const picker = page.getByRole('combobox', { name: pickerName, exact: true });
  await expect(picker).toBeEditable();
  await picker.fill(name);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await picker.press('Enter');
  await expect(picker).toHaveValue(name);
}

test.describe('New sales order (US-52, design 16.22)', () => {
  // PRD section 18, F-15, architecture 18: the form, with the checks of AC-52.2 shown, passes the accessibility check
  // at the four sizes. AC-52.1: active customers only; lines added and removed with design 16.22's focus rules; the
  // item's unit beside the quantity. AC-52.3: the same item on two lines is refused under the second line, and a
  // customer deactivated meanwhile under the customer, word for word, the input kept. AC-52.4: 600 Bag with no stock
  // at all is created; the detail opens, Created, with the banner, in place of the form (Back goes to the list).
  test('PRD 18, AC-52.1 to AC-52.4: check, refuse, and create a sales order', async ({ page, request, browserChecks }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seed(request, tag);
    await signInAs(page, request, ['Seller']);

    // AC-52.1: opened from the sales order list.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Sales orders' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sales orders' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'New sales order' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'New sales order' })).toBeVisible();
    await expect(page).toHaveURL(/\/sales-orders\/new$/);
    await expect(page.getByText('Stock is not checked or reserved when a sales order is created.')).toBeVisible();

    // AC-52.1: a deactivated customer is not offered.
    const customer = page.getByRole('combobox', { name: 'Customer', exact: true });
    await expect(customer).toBeEditable();
    await customer.fill(seeded.closedShop);
    await expect(page.locator('.picker__count')).toHaveText('No matches. Check the spelling or type an id.');
    await customer.fill('');

    // AC-52.2, design 12.4: an empty line and no customer are checked on screen, nothing sent; then the accessibility
    // pass with the messages shown.
    const create = page.getByRole('main').getByRole('button', { name: 'Create sales order' });
    await expect(page.getByRole('combobox', { name: 'Item Line 1' })).toBeEditable();
    await create.click();
    const messages = page.locator('.msg--error');
    await expect(messages).toBeFocused();
    await expect(messages).toHaveText('!Customer is required.Choose an item and enter a quantity, or remove the line.');
    await expect(page.locator('#item-0-error')).toHaveText('Choose an item and enter a quantity, or remove the line.');
    await expectAccessibleAtEverySize(page, 'New sales order, with the checks shown');

    // AC-52.1: Add line moves focus to the new line's item picker; the unit sits beside each quantity.
    await choose(page, 'Customer', seeded.cafeSur.name);
    await page.getByLabel('Customer reference (optional)').fill(`PO-${tag}`);
    await choose(page, 'Item Line 1', seeded.product);
    await expect(page.locator('#quantity-0-unit')).toHaveText(seeded.bag);
    await page.getByRole('textbox', { name: 'Quantity Line 1' }).fill('600');
    const addLine = page.getByRole('main').getByRole('button', { name: 'Add line' });
    await addLine.click();
    await expect(page.getByRole('combobox', { name: 'Item Line 2' })).toBeFocused();
    await choose(page, 'Item Line 2', seeded.product);
    await page.getByRole('textbox', { name: 'Quantity Line 2' }).fill('50');

    // Design 16.22: Remove moves focus to the next line's picker, or to Add line when no line follows.
    await addLine.click();
    await expect(page.getByRole('combobox', { name: 'Item Line 3' })).toBeFocused();
    await page.getByRole('main').getByRole('button', { name: 'Remove line 3' }).click();
    await expect(addLine).toBeFocused();

    // AC-52.3, AC-24.3: the same item on two lines, refused word for word under the second line; the input stays.
    await create.click();
    const duplicate = `${seeded.product} appears on more than one line.`;
    await expect(messages).toHaveText(`!Nothing was changed.${duplicate}`);
    await expect(messages).toBeFocused();
    await expect(page.locator('#item-1-error')).toHaveText(duplicate);
    await expect(page.getByRole('textbox', { name: 'Quantity Line 2' })).toHaveValue('50');
    await browserChecks.expectRefusalLogged('/api/v1/sales-orders', 400);

    // AC-52.3, AC-24.4: the chosen customer is deactivated by someone else meanwhile; refused under the customer.
    const line2 = page.getByRole('combobox', { name: 'Item Line 2' });
    await line2.fill('');
    await choose(page, 'Item Line 2', seeded.cheese);
    await expect(page.locator('#quantity-1-unit')).toHaveText(seeded.kg);
    await page.getByRole('textbox', { name: 'Quantity Line 2' }).fill('2.5');
    const deactivate = await request.post(`/api/v1/customers/${seeded.cafeSur.id}/deactivate`, {
      headers: { Authorization: seeded.authorization },
    });
    expect(deactivate.status()).toBe(200);
    await create.click();
    const inactive = `Customer ${seeded.cafeSur.name} is deactivated. Reactivate the customer or choose another one.`;
    await expect(messages).toHaveText(`!Nothing was changed.${inactive}`);
    await expect(page.locator('#customerId-error')).toHaveText(inactive);
    await expect(customer).toHaveValue(seeded.cafeSur.name);
    await browserChecks.expectRefusalLogged('/api/v1/sales-orders', 409);

    // AC-52.1, AC-52.4: another (active) customer, and 600 Bag with no stock at all is created. The detail opens,
    // Created, with the banner and the lines in screen order.
    await customer.fill('');
    await choose(page, 'Customer', seeded.deliNorte);
    await create.click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(/^Sales order #\d+ Created$/);
    const orderName = /^(Sales order #\d+)/.exec((await title.textContent()) ?? '')?.[1] ?? '';
    await expect(page).toHaveURL(new RegExp(`/sales-orders/${orderName.slice('Sales order #'.length)}$`));
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`${orderName} is now Created.`);
    const lines = page.getByRole('table', { name: /^Lines of sales order/ }).getByRole('row');
    await expect(lines.nth(1)).toContainText(`600 ${seeded.bag}`);
    await expect(lines.nth(2)).toContainText(`2.5 ${seeded.kg}`);

    // Design 12.1: the detail replaced the form's history entry, so Back goes to the list, not to the form.
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Sales orders' })).toBeVisible();
    await expect(page).toHaveURL(/\/sales-orders$/);
  });
});
