import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import type { Recipe } from '../../api/recipes';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Item detail (US-57: AC-57.1, AC-57.3 entry, AC-57.4, AC-57.6; AC-37.3; F-5, F-12; design
// 16.28, 12.5, 12.11) and its recipe panel (US-58: AC-58.1 to AC-58.3 entry; F-14). The whole front end is drawn at
// /items/7 (router, frame, session, the real request function); the API is a stubbed fetch, never a real network. The
// browser's modal dialog is the test stand-in of src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** Design 5.4 and 16.28's example: Shredded cheese 1 kg bag (#7), a finished product in Bag. */
const bag: Item = {
  id: 7,
  name: 'Shredded cheese 1 kg bag',
  description: 'Mozzarella blend\nretail pack',
  type: 'FinishedProduct',
  unitId: 2,
  unit: 'Bag',
  createdAt: '2026-11-11T09:30:00Z',
};

/**
 * Design 5.4's example recipe of the bag, three lines in the stored order. The last amount needs 6 decimals (design
 * 12.7, decision #203). JSON writes the numbers as numbers, as the API does.
 */
const bagRecipe: Recipe = {
  finishedProductId: 7,
  finishedProductName: 'Shredded cheese 1 kg bag',
  unit: 'Bag',
  lines: [
    { itemId: 3, itemName: 'Cheese', unit: 'kg', amountPerUnit: 1 },
    { itemId: 4, itemName: 'Potato starch', unit: 'kg', amountPerUnit: 0.015 },
    { itemId: 5, itemName: 'Annatto', unit: 'kg', amountPerUnit: 0.000125 },
  ],
  updatedAt: '2026-11-11T09:41:00Z',
};

/** Design 5.4, 7.2: the API's `404` for a finished product with no recipe. */
const noRecipeText = 'Shredded cheese 1 kg bag has no recipe.';

/** A refusal as the API writes it (design 6). */
function refusal(status: number, code: string, detail: string): Response {
  return answer(status, { status, code, detail });
}

/**
 * What the stubbed API answers: the item read, the recipe reads in turn (the last one repeats; a `404` "no recipe"
 * unless given), each delete in turn, and the Items list that opens after a delete.
 */
interface Answers {
  readonly read: Item | (() => Response);
  readonly recipes?: (Recipe | (() => Response))[];
  readonly deletes?: (() => Response)[];
  readonly list?: readonly Item[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const deletes = [...(answers.deletes ?? [])];
  const recipes = [...(answers.recipes ?? [() => refusal(404, 'not-found', noRecipeText)])];
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/items\/\d+\/recipe$/.test(address)) {
      const next = recipes.length > 1 ? recipes.shift() : recipes[0];
      return typeof next === 'function' ? next() : answer(200, next);
    }
    if (method === 'GET' && /^\/api\/v1\/items\/\d+$/.test(address)) {
      return typeof answers.read === 'function' ? answers.read() : answer(200, answers.read);
    }
    if (method === 'GET' && address.startsWith('/api/v1/items?')) {
      const items = answers.list ?? [];
      return answer(200, { items, page: 1, pageSize: 50, totalCount: items.length });
    }
    const next = method === 'DELETE' ? deletes.shift() : undefined;
    if (next !== undefined && /^\/api\/v1\/items\/\d+$/.test(address)) {
      return next();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API and opens `address`, waiting for the item's title (or another h1). */
async function openItem(
  roles: readonly Role[],
  answers: Answers,
  heading: string | RegExp = 'Shredded cheese 1 kg bag (#7)',
  address = '/items/7',
) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: heading });
  return view;
}

/** The item requests that changed something, as "METHOD address" (the sign-in's POST is not one). */
function changes(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/items') && init?.method !== undefined && init.method !== 'GET')
    .map(([input, init]) => `${init?.method} ${String(input)}`);
}

/** The error message area's lines, in order (design 12.4), inside `scope`. */
function areaLines(scope: ParentNode): (string | null)[] {
  return [...scope.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

/** The Item panel's facts, as "term: value" (design 16.28). */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

const main = () => within(screen.getByRole('main'));
const dialog = () => screen.getByRole('dialog');

describe('Item (US-57, design 16.28)', () => {
  // AC-57.1: "Selecting an item opens its detail: the same fields, its creation time ..." Design 16.28: back link
  // "Back to items", title "Shredded cheese 1 kg bag (#7)" (also the document title, design 12.2), the Item panel
  // with Type, Unit, Created and Description (line breaks kept, design 12.8). AC-57.3, AC-57.4: a Manager sees "Edit
  // item" and "Delete item" (secondary), Refresh last (design 19).
  it('AC-57.1, AC-57.3, AC-57.4: shows a Manager the item, Edit item, Delete item and Refresh', async () => {
    await openItem(['Manager'], { read: bag });

    await waitFor(() => expect(document.title).toBe(expectedTitle('Shredded cheese 1 kg bag (#7)')));
    expect(main().getByRole('link', { name: 'Back to items' }).getAttribute('href')).toBe('/items');
    expect(main().getByRole('heading', { level: 2, name: 'Item' })).toBeTruthy();
    expect(facts()).toEqual([
      'Type: Finished product',
      'Unit: Bag',
      `Created: ${formatLocalTime(bag.createdAt)}`,
      'Description: Mozzarella blendretail pack',
    ]);
    // Design 12.8: a description keeps its line breaks.
    expect(document.querySelector('.facts .wide dd br')).not.toBeNull();
    const actions = screen.getByRole('main').querySelector('.page-head .actions');
    expect([...(actions?.children ?? [])].map((e) => `${e.textContent} ${e.className}`)).toEqual([
      'Edit item btn btn--secondary',
      'Delete item btn btn--secondary',
      'Refresh btn btn--secondary',
    ]);
    expect(main().getByRole('link', { name: 'Edit item' }).getAttribute('href')).toBe('/items/7/edit');
  });

  // Design 16.28 with 12.7: a description that is null is "-", read as "none". AC-37.3: a name with a direction
  // character shows its marker in the title and the tab.
  it('AC-57.1, AC-37.3: shows "-" for no description and the marker for a direction character in the name', async () => {
    const milk: Item = { ...bag, id: 4, name: `Milk${rightToLeftOverride}gnp`, description: null, type: 'RawMaterial', unit: 'kg' };
    await openItem(['Warehouse'], { read: milk }, 'Milk[U+202E]gnp (#4)', '/items/4');

    expect(facts()).toContain('Description: -none');
    expect(facts()).toContain('Type: Raw material');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Milk[U+202E]gnp (#4)')));
  });

  // AC-57.6: "Warehouse, Production and Seller users see the list and the detail only, with no Add, Edit or Delete
  // control (F-11)."
  it.each<Role>(['Warehouse', 'Production', 'Seller'])('AC-57.6: a %s user sees the item without Edit or Delete', async (role) => {
    await openItem([role], { read: bag });

    expect(main().queryByRole('link', { name: 'Edit item' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Delete item' })).toBeNull();
    expect(main().getByRole('button', { name: 'Refresh' })).toBeTruthy();
    expect(facts()).toHaveLength(4);
  });

  // AC-57.4: "A Manager sees Delete, with the F-5 dialog. On success the item is no longer listed." Design 16.28, 18.6:
  // title "Delete item Shredded cheese 1 kg bag (#7)?", the body, "Go back" and the red "Delete item"; focus on Go back
  // (design 12.5); Go back sends nothing (F-5). Success: Items opens, history entry replaced, with the banner.
  it('AC-57.4: deletes the item after the dialog; Items opens without it, with the banner', async () => {
    await openItem(['Manager'], {
      read: bag,
      deletes: [() => new Response(null, { status: 204 })],
      list: [{ ...bag, id: 3, name: 'Cheese', description: null }],
    });
    const user = userEvent.setup();
    const deleteButton = main().getByRole('button', { name: 'Delete item' });

    await user.click(deleteButton);
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Delete item Shredded cheese 1 kg bag (#7)?');
    expect(
      within(dialog()).getByText(
        'This cannot be undone. An item with movements, recipe lines, order lines or sales order lines cannot be deleted.',
      ),
    ).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(within(dialog()).getByRole('button', { name: 'Delete item' }).className).toBe('btn btn--danger');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);

    const historyLength = window.history.length;
    await user.click(deleteButton);
    await user.click(within(dialog()).getByRole('button', { name: 'Delete item' }));

    await screen.findByRole('heading', { level: 1, name: 'Items' });
    expect(changes()).toEqual(['DELETE /api/v1/items/7']);
    expect(currentAddress()).toBe('/items');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Deleted item Shredded cheese 1 kg bag (#7).'));
    expect(screen.queryByRole('link', { name: 'Shredded cheese 1 kg bag (#7)' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Cheese (#3)' })).toBeTruthy();
  });

  // AC-57.4: 'An item in use is refused with the API's message, for example "Cheese has movements, recipe lines, order
  // lines or sales order lines and cannot be deleted."' Design 12.5: the refusal shows in the dialog, which stays open;
  // on Go back it is copied to the screen, and the item stays.
  it('AC-57.4: shows the in-use refusal in the dialog, copies it to the screen on Go back, and the item stays', async () => {
    const cheese: Item = { ...bag, id: 3, name: 'Cheese', type: 'RawMaterial', unit: 'kg' };
    const message = 'Cheese has movements, recipe lines, order lines or sales order lines and cannot be deleted.';
    const view = await openItem(['Manager'], { read: cheese, deletes: [() => refusal(409, 'item-in-use', message)] }, 'Cheese (#3)', '/items/3');
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Delete item' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Delete item' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));
    expect(currentAddress()).toBe('/items/3');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', message]);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Cheese (#3)');
    expect(changes()).toEqual(['DELETE /api/v1/items/3']);
  });

  // F-12, design 16.28 and 16.34: "Not found: 'Item 9 not found.' with 'See all items'", titled "Item not found".
  it('F-12: shows "Item not found" with the API message and a link to every item', async () => {
    await openItem(['Seller'], { read: () => refusal(404, 'not-found', 'Item 9 not found.') }, 'Item not found', '/items/9');

    expect(screen.getByText('Item 9 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all items' }).getAttribute('href')).toBe('/items');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Item not found')));
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, no item and
  // no Manager actions.
  it('F-2: a read with no answer shows the message and Try again, and no item', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/items/7');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Item (#7)');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelector('.facts')).toBeNull();
    expect(main().queryByRole('button', { name: 'Delete item' })).toBeNull();
    expect(main().queryByRole('link', { name: 'Edit item' })).toBeNull();
  });
});

/** The recipe reads sent, as addresses (design 16.28: `GET /items/{id}/recipe`). */
function recipeReads(): string[] {
  return fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.endsWith('/recipe'));
}

/**
 * The item reads sent (`GET /items/{id}`). StrictMode (src/main.tsx, and openAt) runs a screen's first effects twice
 * in development, so the first read may be counted twice: tests compare counts before and after an action.
 */
function itemReads(): number {
  return fetchStub.mock.calls.filter(([input]) => /^\/api\/v1\/items\/\d+$/.test(String(input))).length;
}

/** The recipe panel (a `section` named by its heading "Recipe", so a region), or null when there is none. */
const recipePanel = () => screen.queryByRole('region', { name: 'Recipe' });

/** The cells of a table inside `scope`, row by row, the heading row first. */
function cells(scope: HTMLElement): (string | null)[][] {
  return within(scope)
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

describe('Recipe panel (US-58, design 16.28)', () => {
  // AC-58.1: "A finished product's detail shows its recipe to Warehouse, Production and Manager users: per line, the
  // raw material with id, the amount per unit of finished product and the material's unit, in the stored order, and
  // the time the recipe was last saved." Design 16.28: heading "Recipe", "Last saved ... Raw material for one Bag.",
  // columns "Raw material" and "Amount per Bag"; amounts up to 6 decimals (design 12.7). AC-58.3: only a Manager sees
  // "Edit recipe" (F-11).
  it.each<[Role, boolean]>([
    ['Warehouse', false],
    ['Production', false],
    ['Manager', true],
  ])('AC-58.1, AC-58.3: shows a %s user the recipe in the stored order (Edit recipe shown: %s)', async (role, editable) => {
    await openItem([role], { read: bag, recipes: [bagRecipe] });
    const panel = await screen.findByRole('region', { name: 'Recipe' });
    await within(panel).findByRole('table');

    expect(panel.querySelector('.sub')?.textContent).toBe(
      `Last saved ${formatLocalTime(bagRecipe.updatedAt)}. Raw material for one Bag.`,
    );
    expect(cells(panel)).toEqual([
      ['Raw material', 'Amount per Bag'],
      ['Cheese (#3)', '1 kg'],
      ['Potato starch (#4)', '0.015 kg'],
      ['Annatto (#5)', '0.000125 kg'],
    ]);
    expect(panel.querySelector('caption')?.textContent).toBe('Recipe of Shredded cheese 1 kg bag, 3 lines');
    expect(within(panel).queryByRole('link', { name: 'Edit recipe' })?.getAttribute('href') ?? null).toBe(
      editable ? '/items/7/recipe' : null,
    );
    expect(within(panel).queryByRole('link', { name: 'Set recipe' })).toBeNull();
    expect(recipeReads()).toEqual(['/api/v1/items/7/recipe']);
  });

  // AC-58.1: 'A finished product with no recipe shows "Shredded cheese 1 kg bag has no recipe." (design 5.4) instead of
  // the table.' Design 16.28: the `404` means no recipe, not F-12. AC-58.3: a Manager sees "Set recipe" then.
  it('AC-58.1, AC-58.3: shows the API sentence for no recipe instead of the table, and a Manager sees Set recipe', async () => {
    await openItem(['Manager'], { read: bag });
    const panel = await screen.findByRole('region', { name: 'Recipe' });

    await within(panel).findByText(noRecipeText);
    expect(within(panel).queryByRole('table')).toBeNull();
    expect(within(panel).getByRole('link', { name: 'Set recipe' }).getAttribute('href')).toBe('/items/7/recipe');
    expect(within(panel).queryByRole('link', { name: 'Edit recipe' })).toBeNull();
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Shredded cheese 1 kg bag (#7)');
    expect(facts()).toHaveLength(4);
  });

  // AC-58.1: "A raw material's detail has no recipe section." Nothing is asked for it either.
  it('AC-58.1: shows no recipe panel on a raw material and reads no recipe', async () => {
    const cheese: Item = { ...bag, id: 3, name: 'Cheese', type: 'RawMaterial', unit: 'kg' };
    await openItem(['Manager'], { read: cheese }, 'Cheese (#3)', '/items/3');

    expect(facts()).toContain('Type: Raw material');
    expect(recipePanel()).toBeNull();
    expect(recipeReads()).toEqual([]);
  });

  // AC-58.2: "A Seller-only user sees no recipe section on any item, and the front end does not request the recipe for
  // that user (AC-30.6)." Not on opening, and not on Refresh either. The stub answers a recipe read if one is sent, so
  // only the count of requests can tell.
  it('AC-58.2: a Seller-only user sees no recipe panel, and no recipe is requested, even after Refresh', async () => {
    await openItem(['Seller'], { read: bag, recipes: [bagRecipe] });
    const user = userEvent.setup();

    expect(facts()).toContain('Type: Finished product');
    const readsBefore = itemReads();
    await user.click(main().getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(itemReads()).toBe(readsBefore + 1));
    await waitFor(() => expect(main().getByRole('button', { name: 'Refresh' }).getAttribute('aria-disabled')).toBeNull());

    expect(recipePanel()).toBeNull();
    expect(recipeReads()).toEqual([]);
  });

  // AC-58.2 with AC-05.2 (design 12.10): a user with several roles gets everything any of them allows, so a Seller who
  // is also a Warehouse user sees the recipe.
  it('AC-58.2: a user who is a Seller and a Warehouse user sees the recipe', async () => {
    await openItem(['Seller', 'Warehouse'], { read: bag, recipes: [bagRecipe] });

    const panel = await screen.findByRole('region', { name: 'Recipe' });
    await within(panel).findByRole('table');
    expect(recipeReads()).toEqual(['/api/v1/items/7/recipe']);
  });

  // Design 16.28: "A recipe read that fails otherwise shows its message inside the panel with 'Try again'." F-2's
  // sentence; the item stays; no Edit or Set recipe, since it is not known whether there is a recipe. Try again reads
  // the recipe again and shows it.
  it('design 16.28, F-2: a failed recipe read shows its message and Try again inside the panel; Try again shows it', async () => {
    await openItem(['Manager'], {
      read: bag,
      recipes: [
        () => {
          throw new TypeError('Failed to fetch');
        },
        bagRecipe,
      ],
    });
    const user = userEvent.setup();
    const panel = await screen.findByRole('region', { name: 'Recipe' });

    await within(panel).findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(facts()).toHaveLength(4);
    expect(within(panel).queryByRole('link', { name: /recipe$/ })).toBeNull();
    expect(within(panel).queryByRole('table')).toBeNull();

    await user.click(within(panel).getByRole('button', { name: 'Try again' }));
    await within(panel).findByRole('table');
    expect(within(panel).getByRole('link', { name: 'Edit recipe' })).toBeTruthy();
    expect(recipeReads()).toHaveLength(2);
  });

  // F-14, design 12.6: "Each list and record screen has a Refresh control that reloads it." The detail's one Refresh
  // reloads the item and its recipe; the recipe saved meanwhile (1.01 kg) shows.
  it('F-14: Refresh reloads the item and its recipe', async () => {
    const changed: Recipe = {
      ...bagRecipe,
      lines: [{ itemId: 3, itemName: 'Cheese', unit: 'kg', amountPerUnit: 1.01 }],
      updatedAt: '2026-11-12T10:00:00Z',
    };
    await openItem(['Production'], { read: bag, recipes: [bagRecipe, changed] });
    const user = userEvent.setup();
    const panel = await screen.findByRole('region', { name: 'Recipe' });
    await within(panel).findByRole('table');
    const [itemsBefore, recipesBefore] = [itemReads(), recipeReads().length];

    await user.click(main().getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(cells(panel)).toEqual([['Raw material', 'Amount per Bag'], ['Cheese (#3)', '1.01 kg']]));
    expect([itemReads(), recipeReads().length]).toEqual([itemsBefore + 1, recipesBefore + 1]);
  });
});
