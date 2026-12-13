import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import type { Recipe } from '../../api/recipes';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Edit recipe, ./EditRecipeScreen.tsx with ./RecipeForm.tsx (US-58: AC-58.3 to AC-58.5; F-1, F-4,
// F-7, F-12, F-13; design 16.29, 12.4, 12.11). The whole front end is drawn at /items/7/recipe (router, frame,
// session, the real request function); the API is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** Design 16.29's example: Shredded cheese 1 kg bag (#7), a finished product in Bag. */
const bag: Item = {
  id: 7,
  name: 'Shredded cheese 1 kg bag',
  description: null,
  type: 'FinishedProduct',
  unitId: 2,
  unit: 'Bag',
  createdAt: '2026-11-11T09:30:00Z',
};

/** A raw material, as the API sends it in the raw material list. */
function rawMaterial(id: number, name: string, unit = 'kg'): Item {
  return { id, name, description: null, type: 'RawMaterial', unitId: 1, unit, createdAt: '2026-11-11T09:00:00Z' };
}

/** Design 12.9: every raw material (one page here), newest first. */
const rawMaterials: readonly Item[] = [
  rawMaterial(6, 'Milk', 'L'),
  rawMaterial(5, 'Annatto'),
  rawMaterial(4, 'Potato starch'),
  rawMaterial(3, 'Cheese'),
];

/** Design 5.4's example recipe: 1 kg of Cheese and 0.015 kg of Potato starch per Bag. */
const bagRecipe: Recipe = {
  finishedProductId: 7,
  finishedProductName: 'Shredded cheese 1 kg bag',
  unit: 'Bag',
  lines: [
    { itemId: 3, itemName: 'Cheese', unit: 'kg', amountPerUnit: 1 },
    { itemId: 4, itemName: 'Potato starch', unit: 'kg', amountPerUnit: 0.015 },
  ],
  updatedAt: '2026-11-11T09:41:00Z',
};

/** A refusal as the API writes it (design 6), with its field messages. */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What the stubbed API answers. */
interface Answers {
  /** `GET /items/{id}`: the item, or a whole response (a refusal). */
  readonly read?: Item | (() => Response);
  /**
   * `GET /items/{id}/recipe`: the recipe, null for the API's `404` "no recipe", or a whole response. After a save, the
   * saved one.
   */
  readonly recipe?: Recipe | null | (() => Response);
  /** `GET /items?type=RawMaterial` (all pages, one page here). */
  readonly materials?: readonly Item[];
  /** Each `PUT /items/{id}/recipe` in turn. */
  readonly saves?: (() => Response)[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const saves = [...(answers.saves ?? [])];
  let saved: unknown = null;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/items?type=RawMaterial&')) {
      const items = answers.materials ?? rawMaterials;
      return answer(200, { items, page: 1, pageSize: 100, totalCount: items.length });
    }
    if (method === 'GET' && /^\/api\/v1\/items\/\d+$/.test(address)) {
      const read = answers.read ?? bag;
      return typeof read === 'function' ? read() : answer(200, read);
    }
    if (method === 'GET' && /^\/api\/v1\/items\/\d+\/recipe$/.test(address)) {
      if (saved !== null) {
        return answer(200, saved);
      }
      const recipe = answers.recipe === undefined ? bagRecipe : answers.recipe;
      if (typeof recipe === 'function') {
        return recipe();
      }
      return recipe === null ? refusal(404, 'not-found', 'Shredded cheese 1 kg bag has no recipe.') : answer(200, recipe);
    }
    if (method === 'PUT' && /^\/api\/v1\/items\/\d+\/recipe$/.test(address)) {
      const next = saves.shift();
      if (next !== undefined) {
        const response = next();
        if (response.ok) {
          saved = await response.clone().json();
        }
        return response;
      }
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in as a Manager, answers the API, opens Edit recipe of item 7 and waits for the h1 `heading`. */
async function openRecipe(answers: Answers, heading = 'Recipe of Shredded cheese 1 kg bag (#7)', address = '/items/7/recipe') {
  await signInAs(stubs, ['Manager']);
  answerApi(answers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: heading });
  return view;
}

/**
 * Every line's raw material picker, in screen order. Design 19, decision #323: in the line table each is named by its
 * column heading plus its line, "Raw material Line 1".
 */
const rawMaterialPickers = () => screen.getAllByRole<HTMLInputElement>('combobox', { name: /^Raw material Line \d+$/ });

/** The same, once the raw materials are in (read-only before, design 12.9). */
async function pickers(): Promise<HTMLInputElement[]> {
  const inputs = rawMaterialPickers();
  await waitFor(() => expect(inputs.every((input) => !input.readOnly)).toBe(true));
  return inputs;
}

/** Every line's amount field, in screen order, named "Amount per Bag Line 1" (design 16.29, 19). */
const amounts = () => screen.getAllByRole<HTMLInputElement>('textbox', { name: /^Amount per Bag Line \d+$/ });

/**
 * The lines' names, in screen order ("Line 1", ...): the hidden name each line's inputs are labelled with after their
 * column heading (the second id of the picker's `aria-labelledby`).
 */
const lineNames = () =>
  screen
    .queryAllByRole('combobox')
    .map((input) => document.getElementById(input.getAttribute('aria-labelledby')?.split(' ')[1] ?? '')?.textContent);

/** The recipes sent, as "PUT address body". */
function puts(): string[] {
  return fetchStub.mock.calls
    .filter(([, init]) => init?.method === 'PUT')
    .map(([input, init]) => `PUT ${String(input)} ${String(init?.body)}`);
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...view.container.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The message under the field with this id ("Error: " is the stylesheet's, design 17.5); null when there is none. */
const errorUnder = (id: string) => document.getElementById(`${id}-error`)?.textContent ?? null;

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

const main = () => within(screen.getByRole('main'));
const button = (name: string | RegExp) => main().getByRole('button', { name });

describe('Edit recipe (US-58, design 16.29)', () => {
  // AC-58.3: "The form shows the current lines ..., each with a raw material picker (raw materials only, F-13) and an
  // amount per unit with the material's unit beside it. Lines can be added and removed. The form says 'Saving replaces
  // the whole recipe. Orders already created keep the recipe they were created with.'" Design 16.29: back link, title
  // (also the document title), "Amount per Bag", "Add line", "Save recipe" (primary); the three reads.
  // The API writes a stored decimal with its stored scale ("1.0"); the field shows the digits without trailing zeros,
  // as the detail shows "1 kg" (architecture 16: the text is shortened, no figure is calculated).
  it('AC-58.3: shows the current lines with their materials, amounts and units, and the replace line', async () => {
    const written = JSON.stringify(bagRecipe).replace('"amountPerUnit":1}', '"amountPerUnit":1.0}').replace('0.015', '0.0150');
    expect(written).toContain('"amountPerUnit":1.0}');
    await openRecipe({ recipe: () => new Response(written, { status: 200, headers: { 'Content-Type': 'application/json' } }) });
    const [first, second] = await pickers();

    await waitFor(() => expect(document.title).toBe(expectedTitle('Recipe of Shredded cheese 1 kg bag (#7)')));
    expect(main().getByRole('link', { name: 'Back to Shredded cheese 1 kg bag (#7)' }).getAttribute('href')).toBe('/items/7');
    expect(
      main().getByText('Saving replaces the whole recipe. Orders already created keep the recipe they were created with.'),
    ).toBeTruthy();
    expect(lineNames()).toEqual(['Line 1', 'Line 2']);
    expect([first?.value, second?.value]).toEqual(['Cheese', 'Potato starch']);
    // The middle dot (U+00B7) between the id and the unit, built from its code point (src/components/Picker.tsx).
    expect(document.getElementById('material-0-suffix')?.textContent).toBe(`(#3) ${String.fromCodePoint(0x00b7)} kg`);
    expect(amounts().map((input) => input.value)).toEqual(['1', '0.015']);
    // AC-58.3: the material's unit beside the amount, read after it (design 16.4's quantity field).
    expect(document.getElementById('amount-0-unit')?.textContent).toBe('kg');
    expect(amounts()[0]?.getAttribute('inputmode')).toBe('decimal');
    expect(main().getAllByRole('button', { name: /^Remove line/ }).map((b) => b.textContent)).toEqual(['Remove', 'Remove']);
    expect(button('Remove line 2')).toBeTruthy();
    expect(button('Add line').className).toBe('btn btn--secondary');
    expect(button('Save recipe').className).toBe('btn btn--primary');
    const reads = fetchStub.mock.calls.map(([input]) => String(input)).filter((a) => a.startsWith('/api/v1/items'));
    expect(new Set(reads)).toEqual(
      new Set(['/api/v1/items/7', '/api/v1/items/7/recipe', '/api/v1/items?type=RawMaterial&page=1&pageSize=100']),
    );
  });

  // Design 16.29, 20.3, 20.6 and decision #323: the lines are a line table, "Raw material" (the picker column),
  // "Amount per Bag" and Remove, one row per line, in a scrolling frame named by its caption. Design 19: "inputs in line
  // tables are labelled by their column heading plus the row's ... line number", and the picker draws no label of its
  // own (the heading is its visible label). The explicit table roles keep the headings tied to the cells when the phone
  // layout shows each row as a block (architecture 18).
  it('design 19, 20.3: draws the lines as a table, each input named by its column heading and its line', async () => {
    await openRecipe({});
    await pickers();

    const frame = main().getByRole('region', { name: 'Lines of the recipe' });
    const table = within(frame).getByRole('table', { name: 'Lines of the recipe' });
    expect(within(table).getAllByRole('columnheader').map((heading) => heading.textContent)).toEqual([
      'Raw material',
      'Amount per Bag',
      'Remove',
    ]);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByRole('combobox', { name: 'Raw material Line 1' }).id).toBe('material-0');
    expect(within(table).getByRole('combobox', { name: 'Raw material Line 2' }).id).toBe('material-1');
    expect(within(table).getByRole('textbox', { name: 'Amount per Bag Line 2' }).id).toBe('amount-1');
    expect(main().queryByText('Raw material', { selector: 'label' })).toBeNull();
    // On a phone each cell shows its column heading above it (src/styles/app.css, `stack`).
    const firstRowCells = within(within(table).getAllByRole('row')[1] as HTMLElement).getAllByRole('cell');
    expect(firstRowCells.map((cell) => cell.getAttribute('data-label'))).toEqual(['Raw material', 'Amount per Bag', '']);
  });

  // AC-58.3: "... or one empty line" (design 16.29: "a `404` starts the form with one empty line").
  it('AC-58.3: starts with one empty line when the product has no recipe', async () => {
    await openRecipe({ recipe: null });
    const [only] = await pickers();

    expect(lineNames()).toEqual(['Line 1']);
    expect(only?.value).toBe('');
    expect(amounts().map((input) => input.value)).toEqual(['']);
    expect(document.getElementById('amount-0-unit')?.textContent).toBe('');
  });

  // AC-58.3: "Lines can be added and removed." Design 16.29: `PUT /items/{id}/recipe` with the lines in screen order,
  // the typed digits sent as they are (architecture 16); success opens the item's detail in place of the form with
  // "Saved the recipe of Shredded cheese 1 kg bag (#7)." (F-4, design 18.5). Focus moves to a line just added, and to
  // Add line after a Remove (whose button has gone).
  it('AC-58.3: adds and removes lines, saves them in screen order and opens the detail with the banner', async () => {
    const savedRecipe: Recipe = {
      ...bagRecipe,
      lines: [
        { itemId: 4, itemName: 'Potato starch', unit: 'kg', amountPerUnit: 0.015 },
        { itemId: 5, itemName: 'Annatto', unit: 'kg', amountPerUnit: 0.000125 },
      ],
    };
    await openRecipe({ saves: [() => answer(200, savedRecipe)] });
    await pickers();
    const user = userEvent.setup();

    await user.click(button('Add line'));
    const added = rawMaterialPickers()[2];
    expect(document.activeElement).toBe(added);
    await user.type(added as HTMLInputElement, 'Annatto{Enter}');
    expect(document.getElementById('amount-2-unit')?.textContent).toBe('kg');
    await user.type(amounts()[2] as HTMLInputElement, ' 0.000125 ');
    await user.click(button('Remove line 1'));
    expect(document.activeElement).toBe(button('Add line'));
    expect(lineNames()).toEqual(['Line 1', 'Line 2']);

    const historyLength = window.history.length;
    await user.click(button('Save recipe'));

    await screen.findByRole('heading', { level: 1, name: 'Shredded cheese 1 kg bag (#7)' });
    expect(puts()).toEqual([
      'PUT /api/v1/items/7/recipe {"lines":[{"itemId":4,"amountPerUnit":0.015},{"itemId":5,"amountPerUnit":0.000125}]}',
    ]);
    expect(currentAddress()).toBe('/items/7');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Saved the recipe of Shredded cheese 1 kg bag (#7).'));
  });

  // AC-58.4: 'A line with no material or no amount shows "Choose a material and enter an amount, or remove the line."
  // and nothing is sent.' The message sits under the line's first missing field and once in the message area (design
  // 12.4, decision #317). F-7 and F-13 are checked on the same press: "1,5" and typed but unchosen text.
  it('AC-58.4, F-7, F-13: checks each line itself, shows each message under its line, and sends nothing', async () => {
    const view = await openRecipe({ recipe: null });
    await pickers();
    const user = userEvent.setup();

    await user.click(button('Add line'));
    await user.click(button('Add line'));
    await user.click(button('Add line'));
    const [, second, third, fourth] = await pickers();
    await user.type(second as HTMLInputElement, 'Cheese{Enter}');
    await user.type(third as HTMLInputElement, 'Chees');
    await user.type(amounts()[2] as HTMLInputElement, '1,5');
    await user.type(fourth as HTMLInputElement, 'Milk{Enter}');
    await user.type(amounts()[3] as HTMLInputElement, '2');
    await user.click(button('Save recipe'));

    const lineMessage = 'Choose a material and enter an amount, or remove the line.';
    expect(areaLines(view)).toEqual([lineMessage, 'Choose a material from the list.', 'Enter a number such as 995 or 995.5.']);
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect([errorUnder('material-0'), errorUnder('amount-0')]).toEqual([lineMessage, null]);
    expect([errorUnder('material-1'), errorUnder('amount-1')]).toEqual([null, lineMessage]);
    expect([errorUnder('material-2'), errorUnder('amount-2')]).toEqual([
      'Choose a material from the list.',
      'Enter a number such as 995 or 995.5.',
    ]);
    expect([errorUnder('material-3'), errorUnder('amount-3')]).toEqual([null, null]);
    expect(document.getElementById('material-0')?.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('amount-1')?.getAttribute('aria-describedby')).toBe('amount-1-error amount-1-unit');
    expect(amounts().map((input) => input.value)).toEqual(['', '', '1,5', '2']);
    expect(puts()).toEqual([]);
  });

  // AC-58.4: 'A form with no lines shows "A recipe needs at least one line." and nothing is sent.' Every line has
  // Remove, the last one included (decision #211).
  it('AC-58.4: with every line removed, says "A recipe needs at least one line." and sends nothing', async () => {
    const view = await openRecipe({});
    await pickers();
    const user = userEvent.setup();

    await user.click(button('Remove line 1'));
    await user.click(button('Remove line 1'));
    expect(lineNames()).toEqual([]);
    await user.click(button('Save recipe'));

    expect(areaLines(view)).toEqual(['A recipe needs at least one line.']);
    expect(errorUnder('lines')).toBe('A recipe needs at least one line.');
    expect(puts()).toEqual([]);
  });

  // AC-58.5: 'Refusals follow F-1 with the input kept, shown next to the line where the API names one, for example
  // "Cheese appears on more than one line.", "Amount per unit must be greater than 0." and "Amount per unit can have
  // at most 6 decimal places."' Design 12.4: the key's position is the body's, mapped to its line. Here a line was
  // removed before sending, so body positions 1 and 2 are the form's third and fourth lines; and a line removed after
  // the refusal takes only its own message away.
  it('AC-58.5: shows each refusal under the line the API names, keeps the input, and keeps messages with their lines', async () => {
    const errors = {
      'lines[0].amountPerUnit': ['Amount per unit must be greater than 0.'],
      'lines[1].itemId': ['Cheese appears on more than one line.'],
      'lines[2].amountPerUnit': ['Amount per unit can have at most 6 decimal places.'],
    };
    const detail = Object.values(errors).flat().join(' ');
    const view = await openRecipe({ saves: [() => refusal(400, 'validation', detail, errors)] });
    await pickers();
    const user = userEvent.setup();

    // Line keys 0 (Cheese) and 1 (Potato starch) come from the recipe; 2 and 3 are added; 1 is removed.
    await user.clear(amounts()[0] as HTMLInputElement);
    await user.type(amounts()[0] as HTMLInputElement, '0');
    await user.click(button('Add line'));
    await user.type((await pickers())[2] as HTMLInputElement, 'Cheese{Enter}');
    await user.type(amounts()[2] as HTMLInputElement, '1');
    await user.click(button('Add line'));
    await user.type((await pickers())[3] as HTMLInputElement, 'Annatto{Enter}');
    await user.type(amounts()[3] as HTMLInputElement, '0.0000001');
    await user.click(button('Remove line 2'));
    await user.click(button('Save recipe'));

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect(puts()).toEqual([
      'PUT /api/v1/items/7/recipe {"lines":[{"itemId":3,"amountPerUnit":0},{"itemId":3,"amountPerUnit":1},{"itemId":5,"amountPerUnit":0.0000001}]}',
    ]);
    expect([errorUnder('material-0'), errorUnder('amount-0')]).toEqual([null, 'Amount per unit must be greater than 0.']);
    expect([errorUnder('material-2'), errorUnder('amount-2')]).toEqual(['Cheese appears on more than one line.', null]);
    expect([errorUnder('material-3'), errorUnder('amount-3')]).toEqual([
      null,
      'Amount per unit can have at most 6 decimal places.',
    ]);
    expect(rawMaterialPickers().map((i) => i.value)).toEqual([
      'Cheese',
      'Cheese',
      'Annatto',
    ]);
    expect(amounts().map((input) => input.value)).toEqual(['0', '1', '0.0000001']);
    expect(currentAddress()).toBe('/items/7/recipe');

    // The first line is removed: the duplicate's message stays under the Cheese line that is now Line 1.
    await user.click(button('Remove line 1'));
    expect(lineNames()).toEqual(['Line 1', 'Line 2']);
    expect(errorUnder('material-2')).toBe('Cheese appears on more than one line.');
    expect(errorUnder('amount-3')).toBe('Amount per unit can have at most 6 decimal places.');
    expect(document.getElementById('amount-0')).toBeNull();
  });

  // Design 16.29: "finished products only (a raw material shows 'Recipes are for finished products only.' with a link
  // back)". Its recipe and the raw materials are not read.
  it('design 16.29: a raw material shows "Recipes are for finished products only." with the back link, and no form', async () => {
    await openRecipe({ read: rawMaterial(3, 'Cheese') }, 'Recipe of Cheese (#3)', '/items/3/recipe');

    expect(main().getByText('Recipes are for finished products only.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Back to Cheese (#3)' }).getAttribute('href')).toBe('/items/3');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(main().queryByRole('button', { name: 'Save recipe' })).toBeNull();
    expect(fetchStub.mock.calls.map(([input]) => String(input)).filter((a) => a.startsWith('/api/v1/items'))).not.toContainEqual(
      expect.stringMatching(/recipe|RawMaterial/),
    );
  });

  // Design 16.29, 18.4: 'Empty: no raw materials, "No raw materials yet. Add one on the Items screen." and no button.'
  it('design 16.29: with no raw materials, says so and shows no line and no button', async () => {
    await openRecipe({ recipe: null, materials: [] });

    expect(await main().findByText('No raw materials yet. Add one on the Items screen.')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(main().queryByRole('button', { name: 'Add line' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Save recipe' })).toBeNull();
  });

  // F-12, design 16.34: an item that does not exist shows "Item not found" with the API message and "See all items".
  it('F-12: shows "Item not found" with the API message and a link to every item', async () => {
    await openRecipe({ read: () => refusal(404, 'not-found', 'Item 9 not found.') }, 'Item not found', '/items/9/recipe');

    expect(screen.getByText('Item 9 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all items' }).getAttribute('href')).toBe('/items');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Item not found')));
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, no form and
  // no back link (its words need the item's name).
  it('F-2: a read with no answer shows the message and Try again, and no form', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/items/7/recipe');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Recipe of item (#7)');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(main().queryByRole('button', { name: 'Save recipe' })).toBeNull();
    expect(main().queryByRole('link', { name: /^Back to/ })).toBeNull();
  });
});
