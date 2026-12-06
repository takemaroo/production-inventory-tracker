/**
 * New production order in a real browser (T-052; US-41, design 16.6), through the Release build of the API, in Edge and
 * in Chrome (the two projects of playwright.config.ts). The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console line, which is named with `expectRefusalLogged` (decision #303). Kept to one test,
 * with one accessibility pass at the four sizes, because the run has two workers for every spec (decision #311).
 *
 * The order created here stays Created; none is sent. Only one order may be in production at a time (AC-15.10), and
 * the Edge and Chrome runs share one database at the same moment, so a send here could refuse the other browser's
 * send. AC-41.3's empty picker needs a database with no finished products, which the shared run database never is; it
 * is proven by src/screens/production-orders/NewProductionOrderScreen.test.tsx.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What {@link seed} adds: the names it used. */
interface Seeded {
  readonly kg: string;
  readonly bag: string;
  readonly productName: string;
  readonly noRecipeName: string;
}

/**
 * Adds, through the API as the first Manager, design 5.7's example in small: the units kg and Bag, the raw material
 * Cheese, the finished product Shredded cheese 1 kg bag with a recipe of 1 kg of Cheese per Bag, and a second finished
 * product with no recipe (AC-13.3). Names are unique to the run: the Edge and Chrome runs share one database.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function send(method: 'post' | 'put', path: string, data: object, status: number): Promise<{ id: number }> {
    const response = await request[method](path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `${method.toUpperCase()} ${path}`).toBe(status);
    return (await response.json()) as { id: number };
  }
  const kg = `kg ${tag}`;
  const bag = `Bag ${tag}`;
  const productName = `Shredded cheese 1 kg bag ${tag}`;
  const noRecipeName = `Grated cheese 500 g bag ${tag}`;
  const kgUnit = await send('post', '/api/v1/units', { name: kg }, 201);
  const bagUnit = await send('post', '/api/v1/units', { name: bag }, 201);
  const cheese = await send('post', '/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: kgUnit.id }, 201);
  const product = await send('post', '/api/v1/items', { name: productName, type: 'FinishedProduct', unitId: bagUnit.id }, 201);
  await send('post', '/api/v1/items', { name: noRecipeName, type: 'FinishedProduct', unitId: bagUnit.id }, 201);
  await send('put', `/api/v1/items/${product.id}/recipe`, { lines: [{ itemId: cheese.id, amountPerUnit: 1 }] }, 200);
  return { kg, bag, productName, noRecipeName };
}

/** Chooses a finished product in the picker by typing its whole (unique) name, then the keyboard (design 12.9). */
async function chooseProduct(page: Page, name: string): Promise<void> {
  const picker = page.getByRole('combobox', { name: 'Finished product' });
  await expect(picker).toBeEditable();
  await picker.fill(name);
  await expect(page.getByRole('listbox', { name: 'Finished product' }).getByRole('option')).toHaveCount(1);
  await picker.press('ArrowDown');
  await picker.press('Enter');
  await expect(picker).toHaveValue(name);
}

test.describe('New production order (US-41, design 16.6)', () => {
  // PRD section 18, F-15, architecture 18: the form, with the design's checks shown under both fields, passes the
  // accessibility check at the four sizes. F-7: "1,5" is refused on screen with nothing sent. AC-41.2: a product with
  // no recipe and an ordered quantity of 0 are refused word for word, with the input kept. AC-41.1: the product's unit
  // sits beside the quantity; on success the new order's detail opens, Created, with its estimate and the banner, in
  // place of the form (Back goes to the list, not to the form).
  test('PRD 18, AC-41.1, AC-41.2, F-7: check, refuse, and create an order', async ({ page, request, browserChecks }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seed(request, tag);
    await signInAs(page, request, ['Manager']);

    // AC-41.1: opened from the production order list.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Production orders' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Production orders' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'New production order' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'New production order' })).toBeVisible();
    await expect(page).toHaveURL(/\/production-orders\/new$/);

    // Design 12.4: the required checks, with nothing sent, then the accessibility pass with them shown.
    const createButton = page.getByRole('main').getByRole('button', { name: 'Create order' });
    await expect(page.getByRole('combobox', { name: 'Finished product' })).toBeEditable();
    await createButton.click();
    const messages = page.locator('.msg--error');
    await expect(messages).toBeFocused();
    await expect(page.locator('#finishedProductId-error')).toHaveText('Finished product is required.');
    await expect(page.locator('#orderedQuantity-error')).toHaveText('Ordered quantity is required.');
    await expectAccessibleAtEverySize(page, 'New production order, with the checks shown');

    // AC-41.2, AC-13.3: a finished product with no recipe is the API's refusal, word for word, the input kept.
    const quantity = page.getByLabel('Ordered quantity');
    await chooseProduct(page, seeded.noRecipeName);
    await expect(page.locator('.with-unit .unit')).toHaveText(seeded.bag);
    await quantity.fill('10');
    await createButton.click();
    await expect(messages).toHaveText(
      `!Nothing was changed.${seeded.noRecipeName} has no recipe. Set its recipe before creating an order.`,
    );
    await expect(messages).toBeFocused();
    await expect(quantity).toHaveValue('10');
    await browserChecks.expectRefusalLogged('/api/v1/production-orders', 400);

    // F-7: a number the API could not read is refused on screen, and nothing is sent.
    await page.getByRole('combobox', { name: 'Finished product' }).fill('');
    await chooseProduct(page, seeded.productName);
    await quantity.fill('1,5');
    await createButton.click();
    await expect(page.locator('#orderedQuantity-error')).toHaveText('Enter a number such as 995 or 995.5.');

    // AC-41.2: an ordered quantity of 0 is the API's refusal, under the field too.
    await quantity.fill('0');
    await createButton.click();
    await expect(page.locator('#orderedQuantity-error')).toHaveText('Ordered quantity must be greater than 0.');
    await expect(messages).toHaveText('!Nothing was changed.Ordered quantity must be greater than 0.');
    await browserChecks.expectRefusalLogged('/api/v1/production-orders', 400);

    // AC-41.1: created; the detail opens, Created, with its estimate (no free leftover: 980 to 1,020 kg) and the banner.
    await quantity.fill('1000');
    await createButton.click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(/^Order #\d+ Created$/);
    const orderName = /^(Order #\d+)/.exec((await title.textContent()) ?? '')?.[1] ?? '';
    await expect(page).toHaveURL(new RegExp(`/production-orders/${orderName.slice('Order #'.length)}$`));
    await expect(page.locator('.msg--success .msg__body')).toHaveText(`${orderName} is now Created.`);
    await expect(page.locator('.facts')).toContainText(`Ordered quantity1,000 ${seeded.bag}`);
    const estimate = page.locator('.groups > div').filter({ hasText: 'Estimate (recalculated each time the order is opened)' });
    await expect(estimate).toContainText(`Accepted send range980 to 1,020 ${seeded.kg}`);

    // T-052: the detail replaced the form's history entry, so Back goes to the list, not to the form.
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Production orders' })).toBeVisible();
    await expect(page).toHaveURL(/\/production-orders$/);
  });
});
