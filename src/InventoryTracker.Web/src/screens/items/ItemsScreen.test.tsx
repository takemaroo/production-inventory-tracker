import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Items list (US-57: AC-57.1, AC-57.2 entry, AC-57.6; AC-37.3; F-6; design 16.26, 12.6). The
// whole front end is drawn at /items (router, frame, session, the real request function); the API is a stubbed fetch,
// never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** An item as the API sends it (design 5.4). */
function item(id: number, name: string, type: Item['type'], unit: string, description: string | null): Item {
  return { id, name, description, type, unitId: 1, unit, createdAt: '2026-11-11T09:30:00Z' };
}

/** Design 16.26 and AC-57.1: three items, newest first as the API sends them. */
const items: readonly Item[] = [
  item(7, 'Shredded cheese 1 kg bag', 'FinishedProduct', 'Bag', 'Mozzarella blend, retail pack'),
  item(4, `Milk${rightToLeftOverride}gnp`, 'RawMaterial', 'kg', null),
  item(3, 'Cheese', 'RawMaterial', 'kg', null),
];

/** The API's page envelope (design 2.5). */
function page(rows: readonly Item[], totalCount = rows.length) {
  return { items: rows, page: 1, pageSize: 50, totalCount };
}

/** Answers each `GET /items?...` with `body`. Any other request fails the test. */
function answerApi(body: unknown) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/items?')) {
      return answer(200, body);
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API, opens `address` and waits for the list's rows or its empty sentence. */
async function openItems(roles: readonly Role[], body: unknown, address = '/items') {
  await signInAs(stubs, roles);
  answerApi(body);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Items' });
  await waitFor(() => expect(view.container.querySelector('table, .lead-text')).not.toBeNull());
  return view;
}

/** The item list requests sent after the sign-in, as their addresses, without repeats (StrictMode reads twice). */
function itemReads(): Set<string> {
  return new Set(fetchStub.mock.calls.map(([input]) => String(input)).filter((a) => a.startsWith('/api/v1/items')));
}

/** The table's rows below its heading row, each as its cells' text. */
function rowTexts(): string[][] {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? ''));
}

const main = () => within(screen.getByRole('main'));

describe('Items (US-57, design 16.26)', () => {
  // AC-57.1: "lists, per item: name with id (F-10), type in words ("Raw material" or "Finished product"), unit and
  // description." Design 16.26: columns Item (link), Type, Unit, Description ("-" when none); `GET /items?page=...&
  // pageSize=50`. AC-37.3: a direction character in a name shows as its marker.
  it('AC-57.1: lists each item with its name and id as a link, type in words, unit and description', async () => {
    const view = await openItems(['Seller'], page(items));

    expect(document.title).toBe(expectedTitle('Items'));
    expect(itemReads()).toEqual(new Set(['/api/v1/items?page=1&pageSize=50']));
    expect(view.container.querySelector('.list-meta')?.textContent).toContain('3 items');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Item',
      'Type',
      'Unit',
      'Description',
    ]);
    // "-" for no description is shown with its hidden spoken word "none" (design 12.7), so textContent holds both.
    expect(rowTexts()).toEqual([
      ['Shredded cheese 1 kg bag (#7)', 'Finished product', 'Bag', 'Mozzarella blend, retail pack'],
      ['Milk[U+202E]gnp (#4)', 'Raw material', 'kg', '-none'],
      ['Cheese (#3)', 'Raw material', 'kg', '-none'],
    ]);
    expect(screen.getByRole('link', { name: 'Cheese (#3)' }).getAttribute('href')).toBe('/items/3');
    expect(screen.getByRole('link', { name: 'Shredded cheese 1 kg bag (#7)' }).getAttribute('href')).toBe('/items/7');
  });

  // AC-57.1: "It can be filtered by type." Design 16.26: "Type" (All items, Raw materials, Finished products) as
  // `type`; design 12.6: nothing is read until Apply filters, which shows page 1 with the filter in the address.
  it('AC-57.1: filters by type with Apply filters, into the address, from page 1', async () => {
    await openItems(['Warehouse'], page(items), '/items?page=2');
    const user = userEvent.setup();
    const type = screen.getByLabelText<HTMLSelectElement>('Type');

    expect([...type.options].map((o) => o.textContent)).toEqual(['All items', 'Raw materials', 'Finished products']);
    expect(type.getAttribute('name')).toBe('type');
    await user.selectOptions(type, 'Raw materials');
    expect(itemReads()).toEqual(new Set(['/api/v1/items?page=2&pageSize=50']));

    await user.click(main().getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(currentAddress()).toBe('/items?type=RawMaterial'));
    await waitFor(() => expect(itemReads()).toContain('/api/v1/items?type=RawMaterial&page=1&pageSize=50'));
  });

  // Design 12.1: a filter value the list does not know counts as not set ("All items"), and nothing odd is sent.
  it('AC-57.1: reads only the type values it knows from the address', async () => {
    await openItems(['Production'], page(items), '/items?type=rawmaterial');

    expect(itemReads()).toEqual(new Set(['/api/v1/items?page=1&pageSize=50']));
    expect(screen.getByLabelText<HTMLSelectElement>('Type').value).toBe('');
  });

  // AC-57.1: 'With no items it says "No items yet. A Manager adds them."'; with a filter set, design 18.4's "No items
  // match these filters."
  it('AC-57.1: says "No items yet. A Manager adds them." with no items, and the filter sentence with a filter', async () => {
    const first = await openItems(['Seller'], page([]));
    expect(screen.getByText('No items yet. A Manager adds them.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    first.unmount();

    await openItems(['Seller'], page([]), '/items?type=FinishedProduct');
    expect(screen.getByText('No items match these filters.')).toBeTruthy();
  });

  // AC-57.2: "A Manager sees Add item"; design 16.26: "Add item" (primary) before Refresh, opening /items/new.
  it('AC-57.2: shows a Manager "Add item" (primary) before Refresh', async () => {
    await openItems(['Manager'], page(items));

    const actions = screen.getByRole('main').querySelector('.page-head .actions');
    expect([...(actions?.children ?? [])].map((e) => `${e.textContent} ${e.className}`)).toEqual([
      'Add item btn btn--primary',
      'Refresh btn btn--secondary',
    ]);
    expect(main().getByRole('link', { name: 'Add item' }).getAttribute('href')).toBe('/items/new');
  });

  // AC-57.6: "Warehouse, Production and Seller users see the list and the detail only, with no Add, Edit or Delete
  // control (F-11)."
  it.each<Role>(['Warehouse', 'Production', 'Seller'])('AC-57.6: a %s user sees the list without Add item', async (role) => {
    await openItems([role], page(items));

    expect(main().queryByRole('link', { name: 'Add item' })).toBeNull();
    expect(main().getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });
});
