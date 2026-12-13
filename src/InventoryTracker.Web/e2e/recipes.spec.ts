/**
 * Recipes in a real browser (T-050; US-58, design 16.28 and 16.29), through the Release build of the API, in Edge and
 * in Chrome (the two projects of playwright.config.ts). Each test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusal and the "no recipe" `404`
 * the path shows on purpose bring the browser's own console lines, which are named with `expectRefusalLogged`
 * (decision #303). The run has two
 * workers for every spec (decision #311), so the checks are kept cheap: one accessibility pass at the four sizes, on
 * Edit recipe, and one at phone and desktop size, on the item detail with its recipe panel and the delete dialog open
 * (the T-049 review's follow-up). Since T-053 Edit recipe's lines are a line table, and the first test also proves at
 * phone and desktop size that the picker's open list is drawn over the table's scrolling frame, not cut off by it
 * (decision #323).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize, windowSizes } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { apiSignIn, createUser, firstManager, signInAs, signInOnScreen } from './support/session.ts';

/** The phone and desktop sizes of F-15, for the detail's extra check (decision #311: keep runs cheap). */
const phoneAndDesktop = windowSizes.filter((size) => size.width === 360 || size.width === 1280);

/** One item made by {@link seed}: its id, its name and its label as the Items screens show it, "Cheese (#3)". */
interface SeededItem {
  readonly id: number;
  readonly name: string;
  readonly label: string;
}

/** What {@link seed} adds: two raw materials in kg, and a finished product in Bag (AC-08.3's example). */
interface Seeded {
  readonly cheese: SeededItem;
  readonly starch: SeededItem;
  readonly product: SeededItem;
  /** The first Manager's `Authorization` header, for the API calls the test makes itself. */
  readonly authorization: string;
}

/**
 * Adds, through the API as the first Manager, AC-08.3's example: the units kg and Bag, the raw materials Cheese and
 * Potato starch, and the finished product Shredded cheese 1 kg bag. Names are unique to the run: the Edge and Chrome
 * runs share one database.
 */
async function seed(request: APIRequestContext, tag: string): Promise<Seeded> {
  const authorization = await apiSignIn(request, firstManager());
  async function post(path: string, data: object): Promise<{ id: number }> {
    const response = await request.post(path, { headers: { Authorization: authorization }, data });
    expect(response.status(), `POST ${path}`).toBe(201);
    return (await response.json()) as { id: number };
  }
  async function item(name: string, type: string, unitId: number): Promise<SeededItem> {
    const { id } = await post('/api/v1/items', { name, type, unitId });
    return { id, name, label: `${name} (#${id})` };
  }
  const kg = await post('/api/v1/units', { name: `kg ${tag}` });
  const bag = await post('/api/v1/units', { name: `Bag ${tag}` });
  return {
    cheese: await item(`Cheese ${tag}`, 'RawMaterial', kg.id),
    starch: await item(`Potato starch ${tag}`, 'RawMaterial', kg.id),
    product: await item(`Shredded cheese 1 kg bag ${tag}`, 'FinishedProduct', bag.id),
    authorization,
  };
}

/**
 * AC-58.6 through the API (the production order screens are T-051's): creates an order for 1,000 of the product and
 * returns its number (design 5.7).
 */
async function createOrder(request: APIRequestContext, seeded: Seeded): Promise<number> {
  const response = await request.post('/api/v1/production-orders', {
    headers: { Authorization: seeded.authorization },
    data: { finishedProductId: seeded.product.id, orderedQuantity: 1000 },
  });
  expect(response.status(), 'POST /api/v1/production-orders').toBe(201);
  return ((await response.json()) as { number: number }).number;
}

/** AC-58.6: the planned amount of Cheese on an order, as the API stores it (design 5.7: `lines[].plannedAmount`). */
async function plannedCheese(request: APIRequestContext, seeded: Seeded, orderNumber: number): Promise<number> {
  const response = await request.get(`/api/v1/production-orders/${orderNumber}`, {
    headers: { Authorization: seeded.authorization },
  });
  expect(response.status(), `GET order ${orderNumber}`).toBe(200);
  const order = (await response.json()) as { lines: { itemId: number; plannedAmount: number }[] };
  return order.lines.find((line) => line.itemId === seeded.cheese.id)?.plannedAmount ?? Number.NaN;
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

/** Chooses a raw material in a line's picker by typing its whole (unique) name, then the keyboard (design 12.9). */
async function chooseMaterial(page: Page, line: number, name: string): Promise<void> {
  const picker = page.getByRole('combobox', { name: 'Raw material' }).nth(line);
  await expect(picker).toBeEditable();
  await picker.fill(name);
  await expect(page.getByRole('listbox', { name: 'Raw material' }).getByRole('option')).toHaveCount(1);
  await picker.press('ArrowDown');
  await picker.press('Enter');
  await expect(picker).toHaveValue(name);
}

/**
 * Decision #323 (T-053): the open picker list in Edit recipe's line table is not cut off by the table's scrolling frame
 * (`.table-wrap`, whose `overflow-x: auto` clips vertically too). With one line the list reaches well past the frame's
 * edge: below it, or above it when the window has no room below (the stylesheet's `flip-block`). It must still be what
 * the browser finds near its far end: `document.elementFromPoint` returns the element drawn on top at a point, so a
 * clipped list would give the page behind it instead. Also checked: the list sits 4 px from its field and is exactly
 * as wide (design 12.9).
 */
async function expectOpenListOnTop(page: Page, sizeName: string): Promise<void> {
  const found = await page.evaluate(() => {
    const frame = document.querySelector('.table-wrap')?.getBoundingClientRect();
    const field = document.querySelector('.table-wrap .picker__field')?.getBoundingClientRect();
    const list = document.querySelector('.table-wrap .picker__list')?.getBoundingClientRect();
    const listbox = document.querySelector('.table-wrap [role="listbox"]');
    if (frame === undefined || field === undefined || list === undefined || listbox === null) {
      return null;
    }
    const opensBelow = list.top >= field.bottom;
    // A point 8 px inside the list's far edge, in the middle, and what the browser draws there.
    const farY = opensBelow ? list.bottom - 8 : list.top + 8;
    const hit = document.elementFromPoint(list.left + list.width / 2, farY);
    return {
      opensBelow,
      outsideFrame: opensBelow ? list.bottom - frame.bottom : frame.top - list.top,
      gapToField: opensBelow ? list.top - field.bottom : field.top - list.bottom,
      widthDifference: Math.abs(list.width - field.width),
      leftDifference: Math.abs(list.left - field.left),
      hitInList: hit !== null && listbox.parentElement?.contains(hit) === true,
    };
  });
  expect(found, `${sizeName}: the open list`).not.toBeNull();
  expect(found?.outsideFrame, `${sizeName}: the list reaches past the table frame`).toBeGreaterThan(40);
  expect(found?.hitInList, `${sizeName}: the list is drawn on top there, not clipped`).toBe(true);
  expect(found?.gapToField, `${sizeName}: 4 px from its field`).toBeCloseTo(4, 0);
  expect(found?.widthDifference, `${sizeName}: as wide as its field`).toBeLessThan(1);
  expect(found?.leftDifference, `${sizeName}: aligned with its field`).toBeLessThan(1);
}

/** The recipe panel's table rows as "material | amount" (design 16.28), the heading row left out. */
async function recipeRows(page: Page): Promise<string[]> {
  const rows = page.getByRole('region', { name: 'Recipe', exact: true }).getByRole('table').getByRole('row');
  await expect(rows.first()).toBeVisible();
  const texts = await rows.evaluateAll((all) =>
    all.slice(1).map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent).join(' | ')),
  );
  return texts;
}

test.describe('Recipes (US-58, design 16.28 and 16.29)', () => {
  // AC-58.1, AC-58.3: a finished product with no recipe shows the API's sentence and "Set recipe". AC-58.4: an empty
  // line is refused on the screen. AC-58.5: the same material twice is refused by the API, under the second line, with
  // the input kept. PRD section 18, F-15: Edit recipe, with that refusal shown, passes the accessibility check at the
  // four sizes. AC-58.3: lines are added and removed, and the saved recipe shows on the detail. AC-58.6 (AC-08.3,
  // AC-08.4): an order for 1,000 Bag plans 1,000 kg of Cheese; after the recipe changes to 1.01 kg, that order still
  // shows 1,000 kg and a new order for 1,000 Bag shows 1,010 kg.
  test('PRD 18, AC-58.1, AC-58.3 to AC-58.6: set, refuse and change a recipe; orders keep theirs', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seed(request, tag);
    const { cheese, product } = seeded;
    await signInAs(page, request, ['Manager']);
    await openItemFromList(page, product.label);

    // AC-58.1, AC-58.3: no recipe yet: the API's sentence instead of the table, and "Set recipe".
    const panel = page.getByRole('region', { name: 'Recipe', exact: true });
    await expect(panel.getByText(`${product.name} has no recipe.`)).toBeVisible();
    await panel.getByRole('link', { name: 'Set recipe' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Recipe of ${product.label}` })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Raw material' })).toHaveCount(1);
    // Design 16.28, 16.29: "no recipe" is the API's 404, read by the detail and again by Edit recipe; the browser
    // writes its own console line for each (decision #303).
    await browserChecks.expectRefusalLogged(`/api/v1/items/${product.id}/recipe`, 404, 2);

    // Decision #323 (T-053): the lines are a table; the picker's open list floats over the table's frame instead of
    // being cut off by it, at desktop and phone width, and an option chosen with the mouse fills the line.
    const firstPicker = page.getByRole('combobox', { name: 'Raw material Line 1' });
    await expect(firstPicker).toBeEditable();
    for (const size of phoneAndDesktop) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await firstPicker.press('ArrowDown');
      await expect(page.getByRole('listbox', { name: 'Raw material Line 1' })).toBeVisible();
      await expectOpenListOnTop(page, size.name);
      await firstPicker.press('Escape');
    }
    await firstPicker.press('ArrowDown');
    await page.getByRole('listbox', { name: 'Raw material Line 1' }).getByRole('option', { name: cheese.name }).click();
    await expect(firstPicker).toHaveValue(cheese.name);
    // Emptied again for the check below; typing opens the list, and Tab closes it (it would cover Save recipe).
    await firstPicker.fill('');
    await firstPicker.press('Tab');

    // AC-58.4: the one empty line is refused on the screen; nothing is sent.
    const save = page.getByRole('main').getByRole('button', { name: 'Save recipe' });
    await save.click();
    // The text of the element; the stylesheet draws "Error: " before it (design 17.5).
    await expect(page.locator('#material-0-error')).toHaveText(
      'Choose a material and enter an amount, or remove the line.',
    );
    await expect(page.locator('.msg--error')).toBeFocused();

    // AC-58.5: Cheese on two lines is refused by the API, under the second line; the input stays.
    await chooseMaterial(page, 0, cheese.name);
    await page.getByRole('textbox', { name: 'Amount per Bag' }).nth(0).fill('1');
    await page.getByRole('main').getByRole('button', { name: 'Add line' }).click();
    await expect(page.getByRole('combobox', { name: 'Raw material' }).nth(1)).toBeFocused();
    await chooseMaterial(page, 1, cheese.name);
    await page.getByRole('textbox', { name: 'Amount per Bag' }).nth(1).fill('2');
    await save.click();
    const duplicate = `${cheese.name} appears on more than one line.`;
    await expect(page.locator('.msg--error')).toHaveText(`!Nothing was changed.${duplicate}`);
    await expect(page.locator('#material-1-error')).toHaveText(duplicate);
    await expect(page.getByRole('textbox', { name: 'Amount per Bag' }).nth(1)).toHaveValue('2');
    await browserChecks.expectRefusalLogged(`/api/v1/items/${product.id}/recipe`, 400);
    await expectAccessibleAtEverySize(page, 'Edit recipe, with a refusal under a line');

    // AC-58.3: the second line is removed and the recipe is saved; the detail shows it, with the banner.
    await page.getByRole('main').getByRole('button', { name: 'Remove line 2' }).click();
    await save.click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(product.label);
    const banner = page.locator('.msg--success .msg__body');
    await expect(banner).toHaveText(`Saved the recipe of ${product.label}.`);
    expect(await recipeRows(page)).toEqual([`${cheese.label} | 1 kg ${tag}`]);

    // AC-58.6: order A for 1,000 Bag plans 1,000 kg of Cheese.
    const orderA = await createOrder(request, seeded);
    expect(await plannedCheese(request, seeded, orderA)).toBe(1000);

    // AC-58.6: the recipe changes to 1.01 kg per Bag, through Edit recipe, which starts with the stored line.
    await panel.getByRole('link', { name: 'Edit recipe' }).click();
    await expect(page.getByRole('combobox', { name: 'Raw material' })).toHaveValue(cheese.name);
    const amount = page.getByRole('textbox', { name: 'Amount per Bag' });
    await expect(amount).toHaveValue('1');
    await amount.fill('1.01');
    await save.click();
    await expect(banner).toHaveText(`Saved the recipe of ${product.label}.`);
    expect(await recipeRows(page)).toEqual([`${cheese.label} | 1.01 kg ${tag}`]);

    // AC-58.6: order A still shows 1,000 kg; a new order B for 1,000 Bag shows 1,010 kg.
    const orderB = await createOrder(request, seeded);
    expect(await plannedCheese(request, seeded, orderA)).toBe(1000);
    expect(await plannedCheese(request, seeded, orderB)).toBe(1010);
  });

  // AC-58.1: Warehouse, Production and Manager users see a finished product's recipe, in the stored order, with the
  // amounts up to 6 decimals (here as a Manager). PRD section 18, F-15 (T-049 review follow-up): the item detail with
  // its recipe panel and the delete dialog open passes the accessibility check at phone and desktop size. AC-58.2: a
  // Seller-only user sees no recipe panel, and the browser sends no recipe request.
  test('PRD 18, AC-58.1, AC-58.2: the recipe panel; the delete dialog is accessible; a Seller sees no recipe', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const seeded = await seed(request, tag);
    const { cheese, starch, product } = seeded;
    const put = await request.put(`/api/v1/items/${product.id}/recipe`, {
      headers: { Authorization: seeded.authorization },
      data: {
        lines: [
          { itemId: cheese.id, amountPerUnit: 1 },
          { itemId: starch.id, amountPerUnit: 0.015 },
        ],
      },
    });
    expect(put.status(), 'PUT the recipe').toBe(200);

    // AC-58.1: the lines in the stored order, each with its id, amount and the material's unit.
    await signInAs(page, request, ['Manager']);
    await openItemFromList(page, product.label);
    expect(await recipeRows(page)).toEqual([`${cheese.label} | 1 kg ${tag}`, `${starch.label} | 0.015 kg ${tag}`]);

    // T-049 review follow-up: the detail with its recipe panel and the delete dialog open, at phone and desktop size.
    await page.getByRole('main').getByRole('button', { name: 'Delete item' }).click();
    const dialog = page.getByRole('dialog', { name: `Delete item ${product.label}?` });
    await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expectAccessibleAtEverySize(page, 'Item, with its recipe panel and the delete dialog open', {
      sizes: phoneAndDesktop,
    });
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await expect(dialog).toHaveCount(0);

    // AC-58.2: a Seller-only user, signed in on the same page, sees the item without a recipe panel, and no recipe
    // request leaves the browser.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signInOnScreen(page, await createUser(request, ['Seller']));
    const recipeRequestsBefore = browserChecks.requests.filter((line) => line.endsWith('/recipe')).length;
    await openItemFromList(page, product.label);
    await expect(page.locator('.facts')).toContainText('Finished product');
    await expect(page.getByRole('heading', { level: 2, name: 'Recipe', exact: true })).toHaveCount(0);
    expect(browserChecks.requests.filter((line) => line.endsWith('/recipe')).length).toBe(recipeRequestsBefore);
  });
});
