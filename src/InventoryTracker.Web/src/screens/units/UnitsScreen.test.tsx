import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Unit } from '../../api/units';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Units list (US-56: AC-56.1, AC-56.2, AC-56.5; F-1, F-4; design 16.24, 12.4, 12.6). The whole
// front end is drawn at /units (router, frame, session, the real request function); the API is a stubbed fetch, never
// a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** U+0301 COMBINING ACUTE ACCENT: a name may not start with a combining mark (decision #182). Built from its code point. */
const combiningAcute = String.fromCodePoint(0x0301);

/** Design 5.3 and AC-56.1: three units, newest first as the API sends them (decision #68). */
const units: readonly Unit[] = [
  { id: 3, name: 'Bag' },
  { id: 2, name: `Milk${rightToLeftOverride}gnp` },
  { id: 1, name: 'kg' },
];

/** The API's page envelope (design 2.5). */
function page(items: readonly Unit[], options: { page?: number; totalCount?: number } = {}) {
  return { items, page: options.page ?? 1, pageSize: 50, totalCount: options.totalCount ?? items.length };
}

/** A refusal as the API writes it (design 6): `errors` only for a `400` with a field message. */
function refusal(status: number, code: string, detail: string, field?: string): Response {
  const errors = field === undefined ? undefined : { [field]: [detail] };
  return answer(status, { status, code, detail, errors });
}

/**
 * Answers each `GET /units?...` with the next of `pages` (the last one again once they are used up), and each
 * `POST /units` with the next of `adds`. Any other request fails the test.
 */
function answerApi(pages: readonly unknown[], adds: (() => Response)[] = []) {
  let read = 0;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/units?')) {
      const body = pages[Math.min(read, pages.length - 1)];
      read += 1;
      return answer(200, body);
    }
    if (method === 'POST' && address === '/api/v1/units') {
      const next = adds.shift();
      if (next !== undefined) {
        return next();
      }
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API, opens `address` and waits for the list's rows or its empty sentence. */
async function openUnits(roles: readonly Role[], pages: readonly unknown[], adds: (() => Response)[] = [], address = '/units') {
  await signInAs(stubs, roles);
  answerApi(pages, adds);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Units' });
  await waitFor(() => expect(view.container.querySelector('table, .lead-text')).not.toBeNull());
  return view;
}

/** The unit requests sent after the sign-in, as "METHOD address". */
function unitRequests(): string[] {
  return fetchStub.mock.calls
    .map(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}`)
    .filter((line) => line.includes('/api/v1/units'));
}

/** The bodies of the `POST /units` requests sent, as raw JSON text. */
function addBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input) === '/api/v1/units' && init?.method === 'POST')
    .map(([, init]) => String(init?.body));
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...view.container.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(view: { container: HTMLElement }): string | null {
  return view.container.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

const nameField = () => screen.getByLabelText<HTMLInputElement>('New unit name');
const addButton = () => within(screen.getByRole('main')).getByRole('button', { name: 'Add unit' });

/** The table's rows below its heading row, each as its cells' text. */
function rowTexts(): string[][] {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? ''));
}

describe('Units (US-56, design 16.24)', () => {
  // AC-56.1: "The Units screen (every role) lists every unit with its name and id, newest first, paged by F-6."
  // Design 16.24: columns Unit (name, link to 16.25) and Id ("#1"); `GET /units?page=...&pageSize=50`. AC-37.3: a
  // direction character in a name is shown as its marker.
  it('AC-56.1: lists each unit with its name as a link and its id, in the API order, with the count line', async () => {
    const view = await openUnits(['Seller'], [page(units)]);

    expect(document.title).toBe(expectedTitle('Units'));
    // A Set, because StrictMode (as in src/main.tsx) runs each effect twice while testing.
    expect(new Set(unitRequests())).toEqual(new Set(['GET /api/v1/units?page=1&pageSize=50']));
    expect(view.container.querySelector('.list-meta')?.textContent).toContain('3 units');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Unit', 'Id']);
    expect(rowTexts()).toEqual([
      ['Bag', '#3'],
      ['Milk[U+202E]gnp', '#2'],
      ['kg', '#1'],
    ]);
    expect(screen.getByRole('link', { name: 'kg' }).getAttribute('href')).toBe('/units/1');
    expect(screen.getByRole('link', { name: 'Bag' }).getAttribute('href')).toBe('/units/3');
  });

  // AC-56.1: 'With no units it says "No units yet. A Manager adds them."' (design 18.4), with no table.
  it('AC-56.1: says "No units yet. A Manager adds them." when there are none', async () => {
    await openUnits(['Production'], [page([])]);

    expect(screen.getByText('No units yet. A Manager adds them.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  // AC-56.5: "Warehouse, Production and Seller users see the list only, with no Add, Rename or Delete control (F-11)."
  it.each<Role>(['Warehouse', 'Production', 'Seller'])('AC-56.5: a %s user sees the list without the Add unit form', async (role) => {
    await openUnits([role], [page(units)]);

    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(screen.queryByLabelText('New unit name')).toBeNull();
    expect(within(screen.getByRole('main')).queryByRole('button', { name: 'Add unit' })).toBeNull();
  });

  // AC-56.2: "A Manager sees Add unit: one name field. On success the list shows the new unit." Design 16.24: label,
  // hint and the primary button; "On success the field empties, the list reloads at page 1 and the banner says
  // 'Added unit kg (#1).'" (F-4, design 18.5).
  it('AC-56.2: a Manager adds a unit; the field empties, the list reloads and the banner names it', async () => {
    const added: Unit = { id: 4, name: 'Box' };
    const view = await openUnits(['Warehouse', 'Manager'], [page(units), page([added, ...units])], [() => answer(201, added)]);
    expect(document.getElementById('name-hint')?.textContent).toBe('Up to 50 characters, for example kg or Bag.');
    expect(addButton().className).toBe('btn btn--primary');
    const reads = unitRequests().length;

    const user = userEvent.setup();
    await user.type(nameField(), 'Box');
    await user.click(addButton());

    await waitFor(() => expect(bannerText(view)).toBe('Added unit Box (#4).'));
    expect(addBodies()).toEqual(['{"name":"Box"}']);
    expect(nameField().value).toBe('');
    await waitFor(() => expect(rowTexts()[0]).toEqual(['Box', '#4']));
    expect(unitRequests().slice(reads)).toEqual(['POST /api/v1/units', 'GET /api/v1/units?page=1&pageSize=50']);
    expect(view.container.querySelector('.msg--error')).toBeNull();
  });

  // Design 16.24: "the list reloads at page 1", also when the Manager was looking at another page.
  it('AC-56.2: adding a unit from page 2 shows page 1', async () => {
    const added: Unit = { id: 4, name: 'Box' };
    const view = await openUnits(
      ['Manager'],
      [page(units, { page: 2, totalCount: 53 }), page([added], { totalCount: 54 })],
      [() => answer(201, added)],
      '/units?page=2',
    );

    const user = userEvent.setup();
    await user.type(nameField(), 'Box');
    await user.click(addButton());

    await waitFor(() => expect(currentAddress()).toBe('/units'));
    await waitFor(() => expect(rowTexts()[0]).toEqual(['Box', '#4']));
    expect(bannerText(view)).toBe('Added unit Box (#4).');
  });

  // AC-56.2 "Name is required." and design 12.4: a blank name is the front end's own check, in the API's words, in the
  // message area and under the field, without "Nothing was changed."; focus moves to the message area; nothing is sent.
  it('AC-56.2: a blank name shows "Name is required." and sends nothing', async () => {
    const view = await openUnits(['Manager'], [page(units)]);

    const user = userEvent.setup();
    await user.type(nameField(), '   ');
    await user.click(addButton());

    expect(areaLines(view)).toEqual(['Name is required.']);
    expect(document.getElementById('name-error')?.textContent).toBe('Name is required.');
    expect(nameField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect(addBodies()).toEqual([]);
  });

  // AC-56.2: the API's refusals, shown word for word by F-1: "Nothing was changed." first, then the message; a field
  // message also under the field; the typed name is kept.
  it.each([
    { name: 'kg', status: 409, code: 'unit-name-taken', detail: "A unit named 'kg' already exists.", field: undefined },
    { name: 'x'.repeat(51), status: 400, code: 'validation', detail: 'Name must be 50 characters or fewer.', field: 'name' },
    { name: `${combiningAcute}A`, status: 400, code: 'validation', detail: 'Name contains a character that is not allowed.', field: 'name' },
  ])('AC-56.2: shows "$detail" word for word and keeps the name', async ({ name, status, code, detail, field }) => {
    const view = await openUnits(['Manager'], [page(units)], [() => refusal(status, code, detail, field)]);

    const user = userEvent.setup();
    await user.click(nameField());
    await user.paste(name);
    await user.click(addButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect(nameField().value).toBe(name);
    expect(document.getElementById('name-error')?.textContent ?? null).toBe(field === undefined ? null : detail);
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect(view.container.querySelector('.msg--success')).toBeNull();
  });
});
