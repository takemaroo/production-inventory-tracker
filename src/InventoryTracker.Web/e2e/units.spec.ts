/**
 * Units in a real browser (T-048; US-56, design 16.24 and 16.25), through the Release build of the API, in Edge and in
 * Chrome (the two projects of playwright.config.ts). The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console line, which is named with `expectRefusalLogged` (decision #303). Kept to one test,
 * with one accessibility pass at the four sizes, because the run has two workers for every spec (decision #311).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** The phone and desktop sizes of F-15, for the detail's extra check (decision #311: keep runs cheap). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

/**
 * Adds, through the API as the first Manager, a unit and a raw material that uses it, so the unit cannot be deleted
 * (AC-06.4). Names are unique to the run: the Edge and Chrome runs share one database.
 */
async function addUnitInUse(request: APIRequestContext, tag: string): Promise<{ readonly id: number; readonly name: string }> {
  const authorization = await apiSignIn(request, firstManager());
  async function post(path: string, data: object): Promise<{ id: number }> {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(201);
    return (await response.json()) as { id: number };
  }
  const name = `Box ${tag}`;
  const unit = await post('/api/v1/units', { name });
  await post('/api/v1/items', { name: `Cardboard ${tag}`, type: 'RawMaterial', unitId: unit.id });
  return { id: unit.id, name };
}

/** Opens a unit from the Units list by its name's link (in the app, so the session in memory is kept). */
async function openUnitFromList(page: Page, name: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Units' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Units' })).toBeVisible();
  await page.getByRole('table').getByRole('link', { name, exact: true }).click();
}

test.describe('Units (US-56, design 16.24 and 16.25)', () => {
  // PRD section 18, F-15, architecture 18: the Units list with the Add unit form passes the accessibility check at the
  // four sizes, and the detail with its Name panel and the hidden-direction line at 360 and 1280 px. AC-56.2: a Manager
  // adds a unit ("Added unit ... (#n)."), and a duplicate name is refused with the API's message. AC-56.3: renaming
  // shows the new name; AC-37.3: a stored name with U+202E is held exactly in the field, with the line under it, and
  // shown with the marker in the title. AC-56.4: a unit an item uses is refused with "Unit is used by one or more
  // items." and stays; an unused one is deleted and Units opens without it, with "Deleted unit ... (#n).".
  test('PRD 18, AC-56.2, AC-56.3, AC-56.4, AC-37.3: add, refuse a duplicate, rename, refuse a unit in use, delete', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const inUse = await addUnitInUse(request, tag);
    await signInAs(page, request, ['Manager']);
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Units' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Units' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await expectAccessibleAtEverySize(page, 'Units, with the Add unit form');

    // AC-56.2: add a unit; the field empties, the banner names it and the list shows it.
    const name = `kg ${tag}`;
    const nameField = page.getByLabel('New unit name');
    await nameField.fill(name);
    await page.getByRole('main').getByRole('button', { name: 'Add unit' }).click();
    const banner = page.locator('.msg--success .msg__body');
    await expect(banner).toHaveText(new RegExp(`^Added unit ${name} \\(#\\d+\\)\\.$`));
    await expect(nameField).toHaveValue('');
    await expect(page.getByRole('table').getByRole('link', { name, exact: true })).toBeVisible();

    // AC-56.2, AC-06.2: the same name again, in other letter case, is refused word for word; the name is kept.
    await nameField.fill(name.toUpperCase());
    await page.getByRole('main').getByRole('button', { name: 'Add unit' }).click();
    await expect(page.locator('.msg--error')).toContainText(
      `Nothing was changed.A unit named '${name.toUpperCase()}' already exists.`,
    );
    await expect(page.locator('.msg--error')).toBeFocused();
    await expect(nameField).toHaveValue(name.toUpperCase());
    await browserChecks.expectRefusalLogged('/api/v1/units', 409);

    // AC-56.3, AC-37.3: rename it to a name with U+202E in the middle (allowed there, decision #181).
    await page.getByRole('table').getByRole('link', { name, exact: true }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(new RegExp(`^Unit ${name} \\(#\\d+\\)$`));
    const unitId = /\(#(\d+)\)$/.exec((await title.textContent()) ?? '')?.[1] ?? '';
    const field = page.getByRole('textbox', { name: 'Name' });
    await expect(field).toHaveValue(name);
    await expect(page.locator('#name-hint')).toHaveCount(0);
    const disguised = `Milk${rightToLeftOverride}gnp ${tag}`;
    const shown = `Milk[U+202E]gnp ${tag}`;
    await field.fill(disguised);
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(banner).toHaveText(`Saved unit ${shown} (#${unitId}).`);
    await expect(title).toHaveText(`Unit ${shown} (#${unitId})`);
    await expect(field).toHaveValue(disguised);
    await expect(page.locator('#name-hint')).toHaveText('This text contains hidden direction characters: U+202E.');
    await expect(page).toHaveTitle(`Unit ${shown} (#${unitId}) ${String.fromCodePoint(0x2013)} Production & Inventory Tracker`);
    await expectAccessibleAtEverySize(page, 'Unit, with the Name panel and the hidden-direction line', {
      sizes: phoneAndDesktop,
    });

    // AC-56.4, AC-06.4: a unit an item uses is refused inside the dialog, and stays.
    await openUnitFromList(page, inUse.name);
    await expect(title).toHaveText(`Unit ${inUse.name} (#${inUse.id})`);
    await page.getByRole('main').getByRole('button', { name: 'Delete unit' }).click();
    const dialog = page.getByRole('dialog', { name: `Delete unit ${inUse.name} (#${inUse.id})?` });
    await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Delete unit' }).click();
    await expect(dialog.locator('.msg--error')).toHaveText('!Nothing was changed.Unit is used by one or more items.');
    await browserChecks.expectRefusalLogged(`/api/v1/units/${inUse.id}`, 409);
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(title).toHaveText(`Unit ${inUse.name} (#${inUse.id})`);

    // AC-56.4: the renamed unit is deleted; Units opens without it, with the banner.
    await openUnitFromList(page, shown);
    await page.getByRole('main').getByRole('button', { name: 'Delete unit' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete unit' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Units' })).toBeVisible();
    await expect(page).toHaveURL(/\/units$/);
    await expect(banner).toHaveText(`Deleted unit ${shown} (#${unitId}).`);
    await expect(page.getByRole('table').getByRole('link', { name: shown, exact: true })).toHaveCount(0);
    await expect(page.getByRole('table').getByRole('link', { name: inUse.name, exact: true })).toBeVisible();
  });
});
