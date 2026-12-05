/**
 * Record a receipt in a real browser (T-047; US-39, design 16.4, the picker of design 12.9), through the Release build
 * of the API, in Edge and in Chrome (the two projects of playwright.config.ts). Each test names the criterion it
 * proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). Kept to one test, with one accessibility
 * pass, because the run has two workers for every spec (decision #311).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test, type BrowserChecks } from './support/fixtures.ts';
import { apiSignIn, firstManager, signInAs } from './support/session.ts';

/** The raw materials this test adds, with names unique to the run (the Edge and Chrome runs share one database). */
interface Materials {
  readonly tag: string;
  readonly cheese: { readonly id: number; readonly name: string };
  readonly authorization: string;
}

/** Adds a unit and two raw materials through the API as the first Manager (design 3.4: units, then items). */
async function addMaterials(request: APIRequestContext): Promise<Materials> {
  const authorization = await apiSignIn(request, firstManager());
  const tag = randomBytes(4).toString('hex');
  async function post(path: string, data: object): Promise<{ id: number }> {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(201);
    return (await response.json()) as { id: number };
  }
  const unit = await post('/api/v1/units', { name: `kg ${tag}` });
  const name = `Cheese ${tag}`;
  const cheese = await post('/api/v1/items', { name, type: 'RawMaterial', unitId: unit.id });
  await post('/api/v1/items', { name: `Cheese rind ${tag}`, type: 'RawMaterial', unitId: unit.id });
  // Twelve more, so the list narrowed to this run's tag holds 14 options: more than its 280 px show, so it scrolls.
  for (let number = 1; number <= 12; number += 1) {
    const name = `Spice ${tag} ${String(number).padStart(2, '0')}`;
    await post('/api/v1/items', { name, type: 'RawMaterial', unitId: unit.id });
  }
  return { tag, cheese: { id: cheese.id, name }, authorization };
}

/** The phone and desktop sizes of F-15, for the extra check of the scrolling list (decision #311: keep runs cheap). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

/** How many receipts the browser has sent so far. */
function receiptRequests(checks: BrowserChecks): number {
  return checks.requests.filter((line) => line.startsWith('POST ') && line.endsWith('/api/v1/receipts')).length;
}

test.describe('Record a receipt (US-39, design 16.4)', () => {
  // PRD section 18, F-15, architecture 18: the form with the picker's list open (combobox, listbox, options, match
  // count) passes the accessibility check at the four sizes, and with a list long enough to scroll at 360 and 1280 px.
  // F-13: typed but unchosen text is refused on screen with nothing sent. AC-39.1, AC-39.2: choosing a raw material and
  // a quantity records the receipt: "Received 1,000 kg of ...", material, quantity and note emptied, the date kept,
  // focus back on the picker, and the Warehouse figure raised by the API (AC-09.4).
  test('PRD 18, F-13, AC-39.1, AC-39.2: the picker passes the accessibility check, then a receipt is recorded', async ({
    page,
    request,
    browserChecks,
  }) => {
    const materials = await addMaterials(request);
    await signInAs(page, request, ['Warehouse']);
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Record receipt' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Record a receipt' })).toBeVisible();
    const picker = page.getByRole('combobox', { name: 'Raw material' });
    await expect(picker).toBeEditable();
    // AC-39.1: today's local date to start with (the browser's own calendar).
    const today = await page.evaluate(() => {
      const now = new Date();
      const twoDigits = (value: number) => String(value).padStart(2, '0');
      return `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`;
    });
    await expect(page.getByLabel('Receipt date')).toHaveValue(today);

    // F-13: typing narrows to the names containing the text, ignoring letter case.
    await picker.fill(`CHEESE ${materials.tag}`.toLowerCase());
    await expect(page.getByRole('listbox', { name: 'Raw material' }).getByRole('option')).toHaveCount(1);
    await expect(page.locator('.picker__count')).toHaveText('1 match');
    await expectAccessibleAtEverySize(page, 'Record a receipt, with the picker list open');

    // PRD section 18, axe rule scrollable-region-focusable (decision #314): with more options than the list's 280 px
    // show, the list scrolls. The element that scrolls must be the listbox the combobox controls, which axe accepts
    // because the combobox moves through it by keyboard; a plain wrapper scrolling around it was a serious finding.
    await picker.fill(materials.tag);
    await expect(page.locator('.picker__count')).toHaveText('14 matches');
    const scrolls = await page
      .locator('.picker__list')
      .evaluate((list) =>
        [list, ...list.querySelectorAll('*')].some((part) => part.scrollHeight > part.clientHeight + 1),
      );
    expect(scrolls, 'the open list is long enough to scroll').toBe(true);
    await expectAccessibleAtEverySize(page, 'Record a receipt, with a long picker list open', {
      sizes: phoneAndDesktop,
    });

    // F-13: the text is typed but not chosen; nothing is sent.
    await picker.fill(`CHEESE ${materials.tag}`.toLowerCase());
    await page.getByLabel('Quantity').fill('1000');
    await page.getByRole('main').getByRole('button', { name: 'Record receipt' }).click();
    await expect(page.locator('#itemId-error')).toHaveText('Choose a material from the list.');
    await expect(page.locator('.msg--error')).toBeFocused();
    expect(receiptRequests(browserChecks), 'receipts after the unchosen text').toBe(0);

    // AC-39.1, design 12.9: Down opens the list, Enter chooses; the suffix shows the id and unit.
    await picker.press('ArrowDown');
    await picker.press('Enter');
    await expect(picker).toHaveValue(materials.cheese.name);
    const middleDot = String.fromCodePoint(0x00b7);
    const suffix = `(#${materials.cheese.id}) ${middleDot} kg ${materials.tag}`;
    await expect(page.locator('#itemId-suffix')).toHaveText(suffix);
    await expect(page.locator('#quantity-unit')).toHaveText(`kg ${materials.tag}`);
    await page.getByLabel('Note (optional)').fill('Delivery note 4471');
    // PRD row 85: east of UTC, just after local midnight, today's local date is later than the API's UTC date and is
    // refused (AC-09.2). The start value was checked above; the date sent is the UTC date, so the test passes at any
    // hour on any machine.
    const utcToday = new Date().toISOString().slice(0, 10);
    await page.getByLabel('Receipt date').fill(utcToday);
    await page.getByRole('main').getByRole('button', { name: 'Record receipt' }).click();

    // AC-39.2.
    await expect(page.locator('.msg--success')).toContainText(
      `Received 1,000 kg ${materials.tag} of ${materials.cheese.name}.`,
    );
    await expect(picker).toHaveValue('');
    await expect(page.getByLabel('Quantity')).toHaveValue('');
    await expect(page.getByLabel('Note (optional)')).toHaveValue('');
    await expect(page.getByLabel('Receipt date')).toHaveValue(utcToday);
    await expect(picker).toBeFocused();
    expect(receiptRequests(browserChecks), 'receipts in all').toBe(1);
    const stock = await request.get(`/api/v1/stock/${materials.cheese.id}`, {
      headers: { Authorization: materials.authorization },
    });
    const warehouse = ((await stock.json()) as { warehouse: number }).warehouse;
    expect(warehouse, 'the Warehouse figure after the receipt').toBe(1000);
  });
});
