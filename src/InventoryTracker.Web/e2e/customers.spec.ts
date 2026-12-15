/**
 * Customers, list, detail, add, edit, deactivate, reactivate and delete, in a real browser (T-060; US-50, AC-37.4,
 * design 16.18 to 16.20), through the Release build of the API, in Edge and in Chrome. The test names the criteria it
 * proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **No order is put in production**, so the spec runs in the ordinary `edge` and `chrome` projects, beside the other
 * specs, and is not one of playwright.config.ts's `orderSendingSpecs` (decision #324). The one sales order it makes,
 * through the API, stays Created; it only makes its customer undeletable (AC-29.5). Names carry a random part: every
 * test of a run shares one database. Kept to one test (decision #311: two workers for the whole run).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, createUser, firstManager, signInAs, signInOnScreen } from './support/session.ts';

/** A customer the seed made, with the id the API gave it. */
interface SeededCustomer {
  readonly id: number;
  readonly name: string;
}

/** What {@link seed} adds. */
interface Seeded {
  /** "Deli Norte {tag}", named by a Created sales order, so it cannot be deleted (AC-29.5). */
  readonly latin: SeededCustomer;
  /** AC-37.4's look-alike: the same name with a Cyrillic small letter o (U+043E) in place of the second "o". */
  readonly cyrillic: SeededCustomer;
}

/**
 * Adds, through the API as the first Manager, AC-37.4's two look-alike customers and a sales order for the first (a
 * unit and an item for its one line; no stock is needed, AC-24.2). The order stays Created; nothing is shipped.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function post(path: string, data: object): Promise<{ id: number }> {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(201);
    return (await response.json()) as { id: number };
  }
  const latinName = `Deli Norte ${tag}`;
  // Built from its code point, so this file holds only plain letters (as src/format/direction.ts does for its marks).
  const cyrillicName = `Deli N${String.fromCodePoint(0x043e)}rte ${tag}`;
  const latin = await post('/api/v1/customers', { name: latinName, notes: 'Deliveries before 10:00.' });
  const cyrillic = await post('/api/v1/customers', { name: cyrillicName });
  const unit = await post('/api/v1/units', { name: `kg ${tag}` });
  const item = await post('/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: unit.id });
  // Design 5.12: a sales order names the customer; it is enough that one exists, in any status (AC-29.5).
  const salesOrder = await request.post('/api/v1/sales-orders', {
    headers: { Authorization: authorization },
    data: { customerId: latin.id, lines: [{ itemId: item.id, quantity: 1 }] },
  });
  expect(salesOrder.status(), 'POST /api/v1/sales-orders').toBe(201);
  return { latin: { id: latin.id, name: latinName }, cyrillic: { id: cyrillic.id, name: cyrillicName } };
}

/** Opens a screen from the main menu, in the app, so the session in memory is kept (AC-34.5). */
async function openFromMenu(page: Page, entry: string) {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: entry }).click();
  await expect(page.getByRole('heading', { level: 1, name: entry })).toBeVisible();
}

/** Design 16.19: the value of the Notes fact on the detail. */
function notesValue(page: Page) {
  return page.locator('.facts > div').filter({ has: page.getByText('Notes', { exact: true }) }).locator('dd');
}

/** The phone and desktop sizes, for a dialog's check (as the returns spec checks its dialog). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

test.describe('Customers (US-50, design 16.18 to 16.20)', () => {
  // AC-37.4: two look-alike customers are listed, each with its own id. AC-50.2: a Seller adds a customer: the blank
  // name is checked on screen (accessibility check at the four sizes with the message shown), a taken name is refused
  // word for word (AC-50.6), and the new customer's detail opens with its notes' line breaks kept (AC-50.1; checked
  // at the four sizes). AC-50.3: renamed and saved. AC-50.4: deactivated (the dialog checked at phone and desktop),
  // listed under Inactive, reactivated. AC-50.5: the customer with a sales order is refused in the dialog; the new one
  // is deleted and Customers opens without it. AC-50.6: a Warehouse user sees the list and the detail with no control.
  test('PRD 18, AC-37.4, AC-50.1 to AC-50.6: list, add, refuse, edit, deactivate, reactivate, delete, Warehouse view', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const { latin, cyrillic } = await seed(request, tag);
    await signInAs(page, request, ['Seller']);

    const main = page.getByRole('main');
    const title = main.getByRole('heading', { level: 1 });
    const actions = main.locator('.page-head .actions');
    const banner = page.locator('.msg--success .msg__body');
    const messages = main.locator('.msg--error');
    const table = page.getByRole('table');
    const latinLabel = `${latin.name} (#${latin.id})`;
    const cyrillicLabel = `${cyrillic.name} (#${cyrillic.id})`;

    // AC-37.4, AC-50.1: both look-alikes on page 1 (newest first), each with its own id; the Seller has Add customer.
    await openFromMenu(page, 'Customers');
    await expect(table.getByRole('link', { name: latinLabel, exact: true })).toBeVisible();
    await expect(table.getByRole('link', { name: cyrillicLabel, exact: true })).toBeVisible();
    await expect(actions.getByRole('link')).toHaveText(['Add customer']);

    // AC-50.2, design 12.4: a blank name is checked on screen; nothing is sent. The SEC-28 line sits under the notes.
    await actions.getByRole('link', { name: 'Add customer' }).click();
    await expect(title).toHaveText('Add a customer');
    await expect(page.locator('#notes-hint')).toHaveText(
      'Only the business contact details needed to deliver. Warehouse, Manager and Seller users can read these notes.',
    );
    const name = page.getByRole('textbox', { name: 'Name' });
    const notes = page.getByRole('textbox', { name: 'Notes (optional)' });
    const addButton = main.getByRole('button', { name: 'Add customer' });
    await addButton.click();
    await expect(page.locator('#name-error')).toHaveText('Name is required.');
    await expect(messages).toBeFocused();
    await expectAccessibleAtEverySize(page, 'Add customer, with the name check shown');

    // AC-50.6 (AC-29.2): a name already taken is refused word for word; the input stays.
    await name.fill(latin.name);
    await notes.fill('Deliveries before 10:00,\nask for the kitchen.');
    await addButton.click();
    await expect(messages).toHaveText(`!Nothing was changed.A customer named '${latin.name}' already exists.`);
    await expect(messages).toBeFocused();
    await browserChecks.expectRefusalLogged('/api/v1/customers', 409);
    await expect(notes).toHaveValue('Deliveries before 10:00,\nask for the kitchen.');

    // AC-50.2: a new name is added; its detail opens, Active, with the banner and the notes on two lines (AC-50.1).
    const newName = `Cafe Sur ${tag}`;
    await name.fill(newName);
    await addButton.click();
    await expect(title).toHaveText(new RegExp(`^${newName} \\(#\\d+\\) Active$`));
    const id = /\(#(\d+)\)/.exec((await title.textContent()) ?? '')?.[1] ?? '';
    const label = `${newName} (#${id})`;
    await expect(banner).toHaveText(`Added customer ${label}. It is Active.`);
    const notesFact = notesValue(page);
    expect(await notesFact.innerText()).toBe('Deliveries before 10:00,\nask for the kitchen.');
    await expect(actions.getByRole('link')).toHaveText(['Edit customer']);
    await expect(actions.getByRole('button')).toHaveText(['Deactivate customer', 'Delete customer', 'Refresh']);
    await expectAccessibleAtEverySize(page, 'Customer, Active, Seller, with the banner');

    // AC-50.3: Edit holds the stored name and notes; the renamed customer is saved, with the banner. The back link's
    // drawn text keeps its spaces (decision #316 d).
    await actions.getByRole('link', { name: 'Edit customer' }).click();
    await expect(title).toHaveText(`Edit ${label}`);
    expect(await main.getByRole('link', { name: `Back to ${label}` }).innerText()).toBe(`Back to ${label}`);
    await expect(name).toHaveValue(newName);
    await expect(notes).toHaveValue('Deliveries before 10:00,\nask for the kitchen.');
    const renamed = `${newName} SA`;
    const renamedLabel = `${renamed} (#${id})`;
    await name.fill(renamed);
    await main.getByRole('button', { name: 'Save customer' }).click();
    await expect(title).toHaveText(`${renamedLabel} Active`);
    await expect(banner).toHaveText(`Saved customer ${renamedLabel}.`);

    // AC-50.4: deactivate through the F-5 dialog (checked at phone and desktop); the badge says Inactive and F-10's
    // " (inactive)" follows the id.
    await actions.getByRole('button', { name: 'Deactivate customer' }).click();
    const deactivateDialog = page.getByRole('dialog', { name: `Deactivate customer ${renamedLabel}?` });
    await expect(deactivateDialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expectAccessibleAtEverySize(page, 'Customer, the deactivate dialog', { sizes: phoneAndDesktop });
    await deactivateDialog.getByRole('button', { name: 'Deactivate customer' }).click();
    await expect(deactivateDialog).toHaveCount(0);
    await expect(banner).toHaveText(`Customer ${renamedLabel} is now Inactive.`);
    await expect(title).toHaveText(`${renamedLabel} (inactive) Inactive`);

    // AC-50.1: the Inactive filter, into the address, lists it; Back to the detail, then reactivate (AC-50.4).
    await page.getByRole('link', { name: 'Back to customers' }).click();
    await page.getByLabel('Status').selectOption({ label: 'Inactive' });
    await main.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/\/customers\?isActive=false$/);
    const inactiveLink = table.getByRole('link', { name: `${renamedLabel} (inactive)`, exact: true });
    await expect(inactiveLink).toBeVisible();
    await expect(table.getByRole('link', { name: latinLabel, exact: true })).toHaveCount(0);
    await inactiveLink.click();
    await actions.getByRole('button', { name: 'Reactivate customer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Reactivate customer' }).click();
    await expect(banner).toHaveText(`Customer ${renamedLabel} is now Active.`);
    await expect(title).toHaveText(`${renamedLabel} Active`);

    // AC-50.5 (AC-29.5): the customer with a sales order is refused inside the dialog, and stays.
    await page.getByRole('link', { name: 'Back to customers' }).click();
    await page.getByLabel('Status').selectOption({ label: 'All customers' });
    await main.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/\/customers$/);
    await table.getByRole('link', { name: latinLabel, exact: true }).click();
    await expect(title).toHaveText(`${latinLabel} Active`);
    await actions.getByRole('button', { name: 'Delete customer' }).click();
    const refusedDialog = page.getByRole('dialog', { name: `Delete customer ${latinLabel}?` });
    await refusedDialog.getByRole('button', { name: 'Delete customer' }).click();
    await expect(refusedDialog.locator('.msg--error')).toHaveText(
      `!Nothing was changed.${latin.name} has sales orders and cannot be deleted. Deactivate it instead.`,
    );
    await browserChecks.expectRefusalLogged(`/api/v1/customers/${latin.id}`, 409);
    await refusedDialog.getByRole('button', { name: 'Go back' }).click();
    await expect(refusedDialog).toHaveCount(0);
    await expect(title).toHaveText(`${latinLabel} Active`);

    // AC-50.5: the new customer is deleted; Customers opens without it, with the banner.
    await page.getByRole('link', { name: 'Back to customers' }).click();
    await table.getByRole('link', { name: renamedLabel, exact: true }).click();
    await actions.getByRole('button', { name: 'Delete customer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete customer' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
    await expect(page).toHaveURL(/\/customers$/);
    await expect(banner).toHaveText(`Deleted customer ${renamedLabel}.`);
    await expect(table.getByRole('link', { name: renamedLabel, exact: true })).toHaveCount(0);
    await expect(table.getByRole('link', { name: latinLabel, exact: true })).toBeVisible();

    // AC-50.6, F-11: a Warehouse user sees the list and the detail, with no Add, Edit, Deactivate or Delete.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signInOnScreen(page, await createUser(request, ['Warehouse']));
    await openFromMenu(page, 'Customers');
    await expect(actions.getByRole('link')).toHaveCount(0);
    await table.getByRole('link', { name: cyrillicLabel, exact: true }).click();
    await expect(title).toHaveText(`${cyrillicLabel} Active`);
    await expect(notesValue(page)).toHaveText('No notes.');
    await expect(actions.getByRole('link')).toHaveCount(0);
    await expect(actions.getByRole('button')).toHaveText(['Refresh']);
  });
});
