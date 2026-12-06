import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Item detail (US-57: AC-57.1, AC-57.3 entry, AC-57.4, AC-57.6; AC-37.3; F-5, F-12; design
// 16.28, 12.5, 12.11). The whole front end is drawn at /items/7 (router, frame, session, the real request function);
// the API is a stubbed fetch, never a real network. The browser's modal dialog is the test stand-in of
// src/components/dialogTestSupport.ts.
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

/** A refusal as the API writes it (design 6). */
function refusal(status: number, code: string, detail: string): Response {
  return answer(status, { status, code, detail });
}

/** What the stubbed API answers: the item read, each delete in turn, and the Items list that opens after a delete. */
interface Answers {
  readonly read: Item | (() => Response);
  readonly deletes?: (() => Response)[];
  readonly list?: readonly Item[];
}

/** Answers the API as `answers` says. Any other request fails the test (so no recipe is read: that is T-050's). */
function answerApi(answers: Answers) {
  const deletes = [...(answers.deletes ?? [])];
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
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
    // T-049 has no recipe panel (T-050); the stub would fail the test on a recipe request.
    expect(fetchStub.mock.calls.some(([input]) => String(input).includes('/recipe'))).toBe(false);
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
