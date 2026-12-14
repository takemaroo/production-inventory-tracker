/**
 * Leftover returns, list, new return, detail, receive and cancel, in a real browser (T-058; US-48, design 16.14 to
 * 16.16), through the Release build of the API, in Edge and in Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusal the path shows on purpose
 * brings the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **No order is put in production.** Free leftover is production storage stock minus what the InProduction order has
 * committed and what Pending returns hold (D-4), so the leftover this test returns is made with a production-storage
 * adjustment (AC-12.1) of a material of its own, not by sending an order. The spec therefore runs in the ordinary
 * `edge` and `chrome` projects, beside the other specs, and is not one of playwright.config.ts's `orderSendingSpecs`
 * (decision #324). Names carry a random part: every test of a run shares one database. Kept to one test (decision #311:
 * two workers for the whole run).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, createUser, firstManager, signInAs, signInOnScreen } from './support/session.ts';

/** What {@link seed} adds. */
interface Seeded {
  readonly kg: string;
  readonly cheese: string;
  readonly cheeseId: number;
  /** A raw material whose unit name is 50 characters, the longest the API takes (decision #335's width check). */
  readonly cream: string;
}

/**
 * Adds, through the API as the first Manager, AC-48.3's example: a unit and a raw material ("Cheese"), 100 kg received
 * into the Warehouse (US-09), and 20 kg of leftover in production storage, made with an adjustment there (AC-12.1),
 * which is free leftover because no order uses the material (D-4).
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function post(path: string, data: object) {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(201);
    return (await response.json()) as { id: number };
  }
  const kg = `kg ${tag}`;
  const unit = await post('/api/v1/units', { name: kg });
  const cheese = `Cheese ${tag}`;
  const item = await post('/api/v1/items', { name: cheese, type: 'RawMaterial', unitId: unit.id });
  // Yesterday in UTC, the calendar the API judges receipt dates by, so it is never in the future (AC-09.2).
  const receiptDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await post('/api/v1/receipts', { itemId: item.id, quantity: 100, receiptDate });
  await post('/api/v1/adjustments', {
    itemId: item.id,
    location: 'ProductionStorage',
    quantity: 20,
    reason: 'Leftover from order cancelled before completion',
  });
  // Decision #335: a unit name of exactly 50 characters (ColumnRules.UnitNameLength), so the picker's suffix
  // "(#N) · Case of ..." is wider than the filter field's 280 px minimum. 42 characters, then the 8 of the tag.
  const caseUnit = await post('/api/v1/units', { name: `Case of twenty-four 750 ml glass bottles, ${tag}` });
  const cream = `Cream ${tag}`;
  await post('/api/v1/items', { name: cream, type: 'RawMaterial', unitId: caseUnit.id });
  return { kg, cheese, cheeseId: item.id, cream };
}

/**
 * Design 12.8, decision #335: a filter picker holding a chosen record with a 50-character unit, at 1280 and 768 px.
 * The id and unit "never wrap apart, shrink or hide" and no width may cut the id, so the field grows to hold the whole
 * suffix: the suffix ends inside the field box, and the field does not overlap Apply filters (the bar wraps instead).
 * Below 640 px the stacked field is the screen's width, which a 50-character unit can exceed; that is not checked here
 * (#335 report).
 */
async function expectSuffixInsideFilterField(page: Page, material: string) {
  const picker = page.getByRole('combobox', { name: 'Material' });
  await picker.fill(material);
  await picker.press('Enter');
  await expect(picker).toHaveValue(material);
  const original = page.viewportSize();
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 720 });
    const field = await page.locator('.filters .picker__field').boundingBox();
    const suffix = await page.locator('.filters .picker__id').boundingBox();
    const apply = await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).boundingBox();
    if (field === null || suffix === null || apply === null) {
      throw new Error(`the filter field, its suffix or Apply filters is not on the page at ${width} px`);
    }
    expect(suffix.x + suffix.width, `the suffix ends inside its field at ${width} px`).toBeLessThanOrEqual(field.x + field.width);
    // The input keeps room beside the suffix, so the name shows and a click can still change the choice.
    await expect(picker, `the input keeps room beside the suffix at ${width} px`).toBeVisible();
    expect((await picker.boundingBox())?.width ?? 0, `the input's width at ${width} px`).toBeGreaterThan(30);
    const overlaps =
      field.x < apply.x + apply.width &&
      apply.x < field.x + field.width &&
      field.y < apply.y + apply.height &&
      apply.y < field.y + field.height;
    expect(overlaps, `the filter field overlaps Apply filters at ${width} px`).toBe(false);
  }
  if (original !== null) {
    await page.setViewportSize(original);
  }
}

/** Phone and desktop, for the dialog's extra check (as the other specs check their dialogs). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

/** From the menu to a screen, the way a user goes: a full page load would end the session (AC-34.5). */
async function openFromMenu(page: Page, entry: string) {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: entry }).click();
  await expect(page.getByRole('heading', { level: 1, name: entry })).toBeVisible();
}

/**
 * AC-48.3: the material's row on the Stock screen, raw materials only. The list is newest first (design 5.5), so this
 * test's material is on page 1.
 */
async function stockRow(page: Page, cheese: string, cheeseId: number) {
  await openFromMenu(page, 'Stock');
  await page.getByLabel('Type').selectOption('RawMaterial');
  await page.getByRole('main').getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/\/stock\?itemType=RawMaterial$/);
  return page.getByRole('row').filter({ hasText: `${cheese} (#${cheeseId})` });
}

test.describe('Leftover returns (US-48, design 16.14 to 16.16)', () => {
  // AC-48.2: a Manager's New return shows "Free leftover now: 20 kg" for the chosen material. AC-48.4: 21 kg is refused
  // with the API's free leftover message, word for word, input kept; PRD section 18, F-15: the form with the refusal
  // passes the accessibility check at the four sizes. AC-48.2: 5 kg is created, the return opens Pending with "Return
  // #A of 5 kg of Cheese is waiting for the warehouse."; AC-48.3: the Manager cancels it (red Cancel return, F-5), and the
  // 5 kg is free leftover again ("Free leftover now: 20 kg"). A return of 20 kg is created; its detail passes the check.
  // Then a Warehouse user: Stock shows Warehouse 100 kg and production storage 20 kg; AC-48.1: the list filtered by
  // status and material (the address) shows the Pending return only, and passes the check (on the way, design 12.8 and
  // 16.14, decision #335: the empty filter says "Any material", and a 50-character unit stays inside the field at 1280
  // and 768 px without covering Apply filters); AC-48.3: the Warehouse user
  // sees Receive but no Cancel return, the dialog passes the check, and receiving shows Received with the banner.
  // AC-48.3's example (AC-22.4): Stock then shows production storage 0 kg and Warehouse 20 kg more, 120 kg.
  test('PRD 18, AC-48.1 to AC-48.4: instruct, refuse, cancel, filter, receive, and the stock moves', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const { kg, cheese, cheeseId, cream } = await seed(request, tag);
    const manager = await signInAs(page, request, ['Manager']);

    const main = page.getByRole('main');
    const title = main.getByRole('heading', { level: 1 });
    const actions = main.locator('.page-head .actions');
    const banner = page.locator('.msg--success .msg__body');
    const messages = main.locator('.msg--error');

    /** From the list to New return, the material chosen; returns its free leftover line (the picker's hint). */
    async function startNewReturn() {
      await actions.getByRole('link', { name: 'New return' }).click();
      await expect(title).toHaveText('New return');
      const picker = page.getByRole('combobox', { name: 'Raw material' });
      await expect(picker).toBeEditable();
      await picker.fill(cheese);
      await picker.press('Enter');
      await expect(picker).toHaveValue(cheese);
      return page.locator('#itemId-hint');
    }

    // Design 16.14: from the menu to the list; the Manager has New return. AC-48.2: the chosen material's free
    // leftover, live from GET /stock/{itemId}.
    await openFromMenu(page, 'Returns');
    await expect(await startNewReturn()).toHaveText(`Free leftover now: 20 ${kg}`);

    // AC-48.4 (AC-22.2): more than the free leftover is refused by the API, word for word; the input stays.
    const quantity = page.getByLabel('Quantity');
    const reason = page.getByLabel('Reason');
    const create = main.getByRole('button', { name: 'Create return' });
    await quantity.fill('21');
    await reason.fill('Order cancelled, cheese not needed this week');
    await create.click();
    const tooMuch = `Not enough free leftover: ${cheese} has 20 ${kg} free in production storage.`;
    await expect(messages).toHaveText(`!Nothing was changed.${tooMuch}`);
    await expect(messages).toBeFocused();
    await browserChecks.expectRefusalLogged('/api/v1/returns', 409);
    await expect(quantity).toHaveValue('21');
    await expect(reason).toHaveValue('Order cancelled, cheese not needed this week');
    await expect(page).toHaveURL(/\/returns\/new$/);
    await expectAccessibleAtEverySize(page, 'New return, with the free leftover refusal');

    // AC-48.2: 5 kg is accepted; the return opens Pending, with the banner.
    await quantity.fill('5');
    await create.click();
    await expect(title).toHaveText(/^Return #\d+ Pending$/);
    const firstNumber = Number((await title.textContent())?.match(/#(\d+)/)?.[1]);
    await expect(banner).toHaveText(`Return #${firstNumber} of 5 ${kg} of ${cheese} is waiting for the warehouse.`);
    await expect(page.locator('.page-head .sub')).toHaveText(`5 ${kg} of ${cheese}`);

    // AC-48.3: the Manager cancels it; the dialog names the return and says the quantity is free leftover again.
    await actions.getByRole('button', { name: 'Cancel return' }).click();
    const cancelDialog = page.getByRole('dialog', { name: `Cancel return #${firstNumber} of 5 ${kg} of ${cheese}?` });
    await expect(cancelDialog.locator('.dialog__body > p')).toHaveText(`The 5 ${kg} becomes free leftover again. This cannot be undone.`);
    await expect(cancelDialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expect(cancelDialog.getByRole('button', { name: 'Cancel return' })).toHaveClass('btn btn--danger');
    await cancelDialog.getByRole('button', { name: 'Cancel return' }).click();
    await expect(cancelDialog).toHaveCount(0);
    await expect(banner).toHaveText(`Return #${firstNumber} is now Cancelled.`);
    await expect(title).toHaveText(`Return #${firstNumber} Cancelled`);
    await expect(actions.getByRole('button')).toHaveText(['Refresh']);

    // AC-22.5: cancelled, the 5 kg is free leftover again; the return of all 20 kg is accepted.
    await page.getByRole('link', { name: 'Back to returns' }).click();
    await expect(await startNewReturn()).toHaveText(`Free leftover now: 20 ${kg}`);
    await page.getByLabel('Quantity').fill('20');
    await page.getByLabel('Reason').fill('Order cancelled, cheese not needed this week');
    await main.getByRole('button', { name: 'Create return' }).click();
    await expect(title).toHaveText(/^Return #\d+ Pending$/);
    const secondNumber = Number((await title.textContent())?.match(/#(\d+)/)?.[1]);
    await expect(banner).toHaveText(`Return #${secondNumber} of 20 ${kg} of ${cheese} is waiting for the warehouse.`);
    await expect(page.locator('.facts')).toContainText('ReasonOrder cancelled, cheese not needed this week');
    await expect(page.locator('.facts')).toContainText('Order-none');
    await expect(actions.getByRole('button')).toHaveText(['Receive', 'Cancel return', 'Refresh']);
    await expectAccessibleAtEverySize(page, 'Return, Pending, Manager, with the banner');

    // A Warehouse user, signed in on the same page. Stock before the receipt: Warehouse 100 kg, production storage 20 kg.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signInOnScreen(page, await createUser(request, ['Warehouse']));
    const before = await stockRow(page, cheese, cheeseId);
    await expect(before.locator('[data-label="Warehouse"]')).toHaveText(`100 ${kg}`);
    await expect(before.locator('[data-label="Production storage"]')).toHaveText(`20 ${kg}`);

    // AC-48.1: the list filtered by status and by material (the picker), into the address; only the Pending return.
    await openFromMenu(page, 'Returns');
    await expect(actions.getByRole('link', { name: 'New return' })).toHaveCount(0);
    await page.getByLabel('Status').selectOption('Pending');
    const materialFilter = page.getByRole('combobox', { name: 'Material' });
    await expect(materialFilter).toBeEditable();
    // Design 16.14, decision #335: the empty filter says "Any material".
    await expect(materialFilter).toHaveAttribute('placeholder', 'Any material');
    // Design 12.8, decision #335: a long unit's suffix stays inside the field; then the filter is set to the cheese.
    await expectSuffixInsideFilterField(page, cream);
    await materialFilter.fill(cheese);
    await materialFilter.press('Enter');
    await expect(materialFilter).toHaveValue(cheese);
    await main.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(new RegExp(`/returns\\?status=Pending&itemId=${cheeseId}$`));
    await expect(page.locator('.list-meta')).toHaveText('1 return');
    const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: `#${secondNumber}`, exact: true }) });
    await expect(row.getByRole('cell')).toHaveText([
      `#${secondNumber}`,
      cheese,
      `20 ${kg}`,
      'Order cancelled, cheese not needed this week',
      '-none',
      'Pending',
      manager.email,
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
    ]);
    await expectAccessibleAtEverySize(page, 'Returns, filtered by status and material');

    // AC-48.3: the Warehouse user sees Receive, not Cancel return; the dialog asks first.
    await row.getByRole('link', { name: `#${secondNumber}`, exact: true }).click();
    await expect(title).toHaveText(`Return #${secondNumber} Pending`);
    await expect(actions.getByRole('button')).toHaveText(['Receive', 'Refresh']);
    await actions.getByRole('button', { name: 'Receive' }).click();
    const receiveDialog = page.getByRole('dialog', { name: `Receive return #${secondNumber} of 20 ${kg} of ${cheese}?` });
    await expect(receiveDialog.locator('.dialog__body > p')).toHaveText(
      'Record this when the material is back in the Warehouse. This cannot be undone.',
    );
    await expect(receiveDialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expectAccessibleAtEverySize(page, 'Return, with the receive dialog open', { sizes: phoneAndDesktop });
    await receiveDialog.getByRole('button', { name: 'Receive return' }).click();
    await expect(receiveDialog).toHaveCount(0);
    await expect(banner).toHaveText(`Return #${secondNumber} is now Received.`);
    await expect(title).toHaveText(`Return #${secondNumber} Received`);
    await expect(page.getByRole('table', { name: `History of return #${secondNumber}` }).getByRole('row')).toHaveCount(3);

    // AC-48.3's example (AC-22.4): production storage 0 kg, Warehouse 20 kg more than before.
    const after = await stockRow(page, cheese, cheeseId);
    await expect(after.locator('[data-label="Production storage"]')).toHaveText(`0 ${kg}`);
    await expect(after.locator('[data-label="Warehouse"]')).toHaveText(`120 ${kg}`);
  });
});
