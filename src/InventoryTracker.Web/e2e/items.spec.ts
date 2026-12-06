/**
 * Items in a real browser (T-049; US-57, design 16.26 to 16.28), through the Release build of the API, in Edge and in
 * Chrome (the two projects of playwright.config.ts). The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console line, which is named with `expectRefusalLogged` (decision #303). Kept to one test,
 * with one accessibility pass at the four sizes, because the run has two workers for every spec (decision #311).
 * AC-57.2's empty unit picker needs a database with no units, which the shared run database never is after the first
 * spec; it is proven by src/screens/items/ItemForm.test.tsx.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** What the test adds through the API: two units, and a raw material with a movement, so it is in use (AC-07.3). */
interface Seeded {
  readonly kg: string;
  readonly bag: string;
  readonly inUse: { readonly id: number; readonly name: string };
}

/**
 * Adds, through the API as the first Manager, two units and a raw material that a receipt has moved, so it cannot
 * change its unit or be deleted (AC-07.3, AC-07.4). Names are unique to the run: the Edge and Chrome runs share one
 * database.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function post(path: string, data: object): Promise<{ id: number }> {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(201);
    return (await response.json()) as { id: number };
  }
  const kg = `kg ${tag}`;
  const bag = `Bag ${tag}`;
  const kgUnit = await post('/api/v1/units', { name: kg });
  await post('/api/v1/units', { name: bag });
  const name = `Cheese ${tag}`;
  const cheese = await post('/api/v1/items', { name, type: 'RawMaterial', unitId: kgUnit.id });
  const receiptDate = new Date().toISOString().slice(0, 10);
  await post('/api/v1/receipts', { itemId: cheese.id, quantity: 5, receiptDate });
  return { kg, bag, inUse: { id: cheese.id, name } };
}

/** Chooses a unit in the form's picker by typing its whole (unique) name, then the keyboard (design 12.9). */
async function chooseUnit(page: Page, name: string): Promise<void> {
  const picker = page.getByRole('combobox', { name: 'Unit' });
  await expect(picker).toBeEditable();
  await picker.fill(name);
  await expect(page.getByRole('listbox', { name: 'Unit' }).getByRole('option')).toHaveCount(1);
  await picker.press('ArrowDown');
  await picker.press('Enter');
  await expect(picker).toHaveValue(name);
}

/**
 * Opens an item from the Items list by its "Name (#id)" link (in the app, so the session in memory is kept). The list
 * is newest first, and this test's items are among the newest, so they are on page 1.
 */
async function openItemFromList(page: Page, label: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Items' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
  await page.getByRole('table').getByRole('link', { name: label, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible();
}

test.describe('Items (US-57, design 16.26 to 16.28)', () => {
  // PRD section 18, F-15, architecture 18: Add item, with the design's checks shown under the name, the type radio
  // buttons and the unit picker, passes the accessibility check at the four sizes. AC-57.1: the type filter goes into
  // the address. AC-57.2: a Manager adds an item and its detail opens. AC-57.3: a change of name is saved, and a change
  // of unit of an item in use is refused with the input kept. AC-57.4: an item in use is refused inside the dialog and
  // stays; an unused one is deleted and Items opens without it.
  test('PRD 18, AC-57.1 to AC-57.4: filter, add, edit, refuse a unit change and a delete in use, delete', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seed(request, tag);
    await signInAs(page, request, ['Manager']);
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Items' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
    const table = page.getByRole('table');
    const inUseLabel = `${seeded.inUse.name} (#${seeded.inUse.id})`;
    await expect(table.getByRole('link', { name: inUseLabel, exact: true })).toBeVisible();

    // AC-57.1, design 12.6: the type filter is applied with the button, into the address.
    await page.getByLabel('Type').selectOption({ label: 'Finished products' });
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/\/items\?type=FinishedProduct$/);
    await expect(table.getByRole('link', { name: inUseLabel, exact: true })).toHaveCount(0);

    // AC-57.2: Add item; the design's own checks first, with nothing sent, then the accessibility check.
    await page.getByRole('main').getByRole('link', { name: 'Add item' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Add an item' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Unit' })).toBeEditable();
    const addButton = page.getByRole('main').getByRole('button', { name: 'Add item' });
    await addButton.click();
    await expect(page.locator('#type-error')).toHaveText('Type must be RawMaterial or FinishedProduct.');
    await expect(page.locator('.msg--error')).toBeFocused();
    await expectAccessibleAtEverySize(page, 'Add item, with the checks shown');

    const name = `Shredded cheese ${tag}`;
    await page.getByRole('textbox', { name: 'Name' }).fill(name);
    await page.getByRole('textbox', { name: 'Description (optional)' }).fill('Mozzarella blend\nretail pack');
    await page.getByRole('radio', { name: 'Finished product' }).check();
    await chooseUnit(page, seeded.bag);
    await addButton.click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(new RegExp(`^${name} \\(#\\d+\\)$`));
    const id = /\(#(\d+)\)$/.exec((await title.textContent()) ?? '')?.[1] ?? '';
    const banner = page.locator('.msg--success .msg__body');
    await expect(banner).toHaveText(`Added item ${name} (#${id}).`);
    await expect(page.locator('.facts')).toContainText('Finished product');
    await expect(page.locator('.facts')).toContainText(seeded.bag);

    // AC-57.3: a change of name is saved; the detail shows it, with the banner.
    await page.getByRole('main').getByRole('link', { name: 'Edit item' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Edit ${name} (#${id})` })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Finished product' })).toBeChecked();
    await expect(page.getByRole('combobox', { name: 'Unit' })).toHaveValue(seeded.bag);
    const renamed = `${name} retail`;
    await page.getByRole('textbox', { name: 'Name' }).fill(renamed);
    await page.getByRole('main').getByRole('button', { name: 'Save item' }).click();
    await expect(title).toHaveText(`${renamed} (#${id})`);
    await expect(banner).toHaveText(`Saved item ${renamed} (#${id}).`);

    // AC-57.3, AC-07.3: the item in use cannot change its unit; the form keeps the input. Opened from the list in the
    // app, so the session in memory is kept (AC-34.5: a full page load would forget it).
    await openItemFromList(page, inUseLabel);
    await page.getByRole('main').getByRole('link', { name: 'Edit item' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Edit ${inUseLabel}` })).toBeVisible();
    // Design 16.29's back link pattern, as drawn: innerText follows the layout, and `.back` is a flex box, which once
    // dropped the spaces ("Back toCheese(#3)", decision #316 d).
    const backLink = page.getByRole('main').getByRole('link', { name: `Back to ${inUseLabel}` });
    expect(await backLink.innerText()).toBe(`Back to ${inUseLabel}`);
    await page.getByRole('combobox', { name: 'Unit' }).fill('');
    await chooseUnit(page, seeded.bag);
    await page.getByRole('main').getByRole('button', { name: 'Save item' }).click();
    await expect(page.locator('.msg--error')).toHaveText(
      '!Nothing was changed.Type and unit cannot change once the item is in use.',
    );
    await expect(page.locator('.msg--error')).toBeFocused();
    await expect(page.getByRole('combobox', { name: 'Unit' })).toHaveValue(seeded.bag);
    await browserChecks.expectRefusalLogged(`/api/v1/items/${seeded.inUse.id}`, 409);

    // AC-57.4, AC-07.4: the item in use is refused inside the dialog, and stays.
    await backLink.click();
    await expect(title).toHaveText(inUseLabel);
    await page.getByRole('main').getByRole('button', { name: 'Delete item' }).click();
    const dialog = page.getByRole('dialog', { name: `Delete item ${inUseLabel}?` });
    await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Delete item' }).click();
    await expect(dialog.locator('.msg--error')).toHaveText(
      `!Nothing was changed.${seeded.inUse.name} has movements, recipe lines, order lines or sales order lines and cannot be deleted.`,
    );
    await browserChecks.expectRefusalLogged(`/api/v1/items/${seeded.inUse.id}`, 409);
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(title).toHaveText(inUseLabel);

    // AC-57.4: the new item is deleted; Items opens without it, with the banner.
    const renamedLabel = `${renamed} (#${id})`;
    await openItemFromList(page, renamedLabel);
    // T-050: the new item is a finished product with no recipe, so each of its three detail views (after Add item,
    // after Save item, and now) read its recipe and got the API's "no recipe" 404 (design 16.28), for which the
    // browser writes its own console line (decision #303).
    await browserChecks.expectRefusalLogged(`/api/v1/items/${id}/recipe`, 404, 3);
    await page.getByRole('main').getByRole('button', { name: 'Delete item' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete item' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
    await expect(page).toHaveURL(/\/items$/);
    await expect(banner).toHaveText(`Deleted item ${renamedLabel}.`);
    await expect(table.getByRole('link', { name: renamedLabel, exact: true })).toHaveCount(0);
    await expect(table.getByRole('link', { name: inUseLabel, exact: true })).toBeVisible();
  });
});
