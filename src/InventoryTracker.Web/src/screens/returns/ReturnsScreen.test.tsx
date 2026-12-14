import { describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Returns list (US-48: AC-48.1; AC-42.4's link; F-6, F-11, F-13; design 16.14, 12.6, 12.9). The
// whole front end is drawn at /returns (router, frame, session, the real request function); the API is a stubbed
// fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/**
 * A decimal exactly as the API writes it ("20.000"): JSON.rawJSON makes JSON.stringify write the text as that bare
 * number, so the screen receives what the API really sends (architecture 16, "Exact decimals").
 */
const exact = (text: string) => JSON.rawJSON(text);

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };
const jorge = { id: '8b1c', email: 'jorge.ibarra@example.com' };

/** A raw material as the API sends it (design 5.4). */
function rawMaterial(id: number, name: string, unit = 'kg'): Item {
  return { id, name, description: null, type: 'RawMaterial', unitId: 1, unit, createdAt: '2026-11-11T09:30:00Z' };
}

const cheese = rawMaterial(3, 'Cheese');
const starch = rawMaterial(5, 'Potato starch');

/** One return as the list's rows hold it: the full record (design 5.9, decision #108 g). */
function record(
  number: number,
  item: Item,
  quantity: unknown,
  orderNumber: number | null,
  status: string,
  createdAt: string,
  reason = 'Order #9 cancelled, cheese not needed this week',
) {
  const history = [{ status: 'Pending', at: createdAt, by: maria, note: null }];
  if (status !== 'Pending') {
    history.push({ status, at: '2026-11-26T08:05:00Z', by: jorge, note: null });
  }
  return { number, itemId: item.id, itemName: item.name, unit: item.unit, quantity, reason, orderNumber, status, history };
}

/** Design 16.14: three returns, newest first as the API sends them; #4 names no order. */
const records = [
  record(5, cheese, exact('20.000'), 9, 'Pending', '2026-11-25T16:05:00Z'),
  record(4, starch, exact('1015.500'), null, 'Received', '2026-11-25T11:20:00Z', 'Spare starch\nafter the trial run'),
  record(3, cheese, exact('2.000'), 7, 'Cancelled', '2026-11-24T09:00:00Z'),
];

/** The API's page envelope (design 2.5). */
function page(rows: readonly object[], totalCount = rows.length) {
  return { items: rows, page: 1, pageSize: 50, totalCount };
}

/**
 * Answers each `GET /returns?...` with `body`, and the raw-material list with `materials` (one page). Any other request
 * fails the test.
 */
function answerApi(body: unknown, materials: readonly Item[] = [cheese, starch]) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/returns?')) {
      return answer(200, body);
    }
    if (method === 'GET' && address.startsWith('/api/v1/items?')) {
      return answer(200, { items: materials, page: 1, pageSize: 100, totalCount: materials.length });
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API, opens `address` and waits for the list's rows or its empty sentence. */
async function openList(roles: readonly Role[], body: unknown, address = '/returns') {
  await signInAs(stubs, roles);
  answerApi(body);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Returns' });
  await waitFor(() => expect(view.container.querySelector('table, .lead-text')).not.toBeNull());
  return view;
}

/** The returns list requests sent after the sign-in, as their addresses, without repeats (StrictMode reads twice). */
function listReads(): Set<string> {
  return new Set(fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith('/api/v1/returns')));
}

/** The table's rows below its heading row, each as its cells' text. */
function rowTexts(): string[][] {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? ''));
}

/** The title row's controls, as "text class". */
function titleRowActions(): string[] {
  const actions = screen.getByRole('main').querySelector('.page-head .actions');
  return [...(actions?.children ?? [])].map((control) => `${control.textContent} ${control.className}`);
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(): (string | null)[] {
  return [...document.querySelectorAll('.msg--error p')].map((paragraph) => paragraph.textContent);
}

/** The material picker, once its raw materials have loaded (it is read-only until then, design 12.9). */
async function materialPicker(): Promise<HTMLInputElement> {
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Material' });
  await waitFor(() => expect(input.readOnly).toBe(false));
  return input;
}

const main = () => within(screen.getByRole('main'));
const applyButton = () => main().getByRole('button', { name: 'Apply filters' });

describe('Returns (US-48, design 16.14)', () => {
  // AC-48.1: "The Returns list (Warehouse, Production, Manager) shows, per return: number, material, quantity with
  // unit, reason, linked order number (a link) if any, status, and who created it and when." Design 16.14: columns
  // Number ("#5", link), Material, Quantity ("20 kg"), Reason, Order ("order #9" link, or "-"), Status (badge), Created
  // by (the email on the first history entry), Created (its time); `GET /returns?page=...&pageSize=50` (F-6).
  it('AC-48.1: lists each return with its material, quantity, reason, order, status and creator', async () => {
    const view = await openList(['Warehouse'], page(records));

    expect(document.title).toBe(expectedTitle('Returns'));
    expect(listReads()).toEqual(new Set(['/api/v1/returns?page=1&pageSize=50']));
    expect(view.container.querySelector('.list-meta')?.textContent).toBe('3 returns');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Number',
      'Material',
      'Quantity',
      'Reason',
      'Order',
      'Status',
      'Created by',
      'Created',
    ]);
    const created = formatLocalTime('2026-11-25T16:05:00Z');
    expect(rowTexts()).toEqual([
      ['#5', 'Cheese', '20 kg', 'Order #9 cancelled, cheese not needed this week', 'order #9', 'Pending', maria.email, created],
      // The creator is the Pending entry's, not the later Received one's; no order is "-" (read as "none").
      ['#4', 'Potato starch', '1,015.5 kg', 'Spare starchafter the trial run', '-none', 'Received', maria.email, formatLocalTime('2026-11-25T11:20:00Z')],
      ['#3', 'Cheese', '2 kg', 'Order #9 cancelled, cheese not needed this week', 'order #7', 'Cancelled', maria.email, formatLocalTime('2026-11-24T09:00:00Z')],
    ]);
    // Design 12.8: reasons keep their line breaks.
    expect(within(screen.getByRole('table')).getAllByRole('row')[2]?.querySelector('br')).not.toBeNull();
    // The number opens the return; the order is a link to its own detail.
    expect(main().getByRole('link', { name: '#5' }).getAttribute('href')).toBe('/returns/5');
    expect(main().getByRole('link', { name: '#5' }).className).toBe('row-link');
    expect(main().getByRole('link', { name: 'order #9' }).getAttribute('href')).toBe('/production-orders/9');
    // Design 17.6: each status on its tint.
    expect([...document.querySelectorAll('tbody .badge')].map((badge) => badge.className)).toEqual([
      'badge badge--waiting',
      'badge badge--done',
      'badge badge--ended',
    ]);
    expect(screen.getByRole('table', { name: 'Returns, 3 returns' })).toBeTruthy();
  });

  // AC-42.4: a refused send "is followed by a link to the Returns list filtered to Pending", "See pending returns",
  // whose address is /returns?status=Pending (src/app/RecordLink.test.tsx). Opening it reads the Pending returns only
  // and the Status field shows Pending.
  it('AC-42.4: /returns?status=Pending opens the list filtered to Pending', async () => {
    await openList(['Warehouse'], page(records.slice(0, 1)), '/returns?status=Pending');

    expect(listReads()).toEqual(new Set(['/api/v1/returns?status=Pending&page=1&pageSize=50']));
    expect(screen.getByLabelText<HTMLSelectElement>('Status').value).toBe('Pending');
    expect(rowTexts().map((row) => row[0])).toEqual(['#5']);
  });

  // AC-48.1: "It can be filtered by status and by material." Design 16.14: "Status" (All statuses, Pending, Received,
  // Cancelled) as `status`; "Material" (picker, raw materials) as `itemId`, its options from `GET /items?type=
  // RawMaterial` (design 12.9). Design 12.6: nothing is read until Apply filters, which shows page 1 with the filters in
  // the address.
  it('AC-48.1: filters by status and material with Apply filters, into the address, from page 1', async () => {
    await openList(['Manager'], page(records), '/returns?page=2');
    const user = userEvent.setup();
    const status = screen.getByLabelText<HTMLSelectElement>('Status');

    expect([...status.options].map((option) => option.textContent)).toEqual(['All statuses', 'Pending', 'Received', 'Cancelled']);
    expect(status.getAttribute('name')).toBe('status');
    const picker = await materialPicker();
    expect(picker.getAttribute('name')).toBe('itemId');
    expect(fetchStub.mock.calls.some(([input]) => String(input) === '/api/v1/items?type=RawMaterial&page=1&pageSize=100')).toBe(true);

    await user.selectOptions(status, 'Received');
    await user.type(picker, 'starch{Enter}');
    expect(picker.value).toBe('Potato starch');
    expect(listReads()).toEqual(new Set(['/api/v1/returns?page=2&pageSize=50']));

    await user.click(applyButton());

    await waitFor(() => expect(currentAddress()).toBe('/returns?status=Received&itemId=5'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/returns?status=Received&itemId=5&page=1&pageSize=50'));
  });

  // Design 12.1, 12.9: a material in the address shows chosen in the picker (name, with its id and unit in the
  // suffix), and applying another status keeps it. Emptying the picker is "any material": the filter goes.
  it('AC-48.1: shows the address\'s material in the picker, keeps it, and drops it when the picker is emptied', async () => {
    await openList(['Production'], page(records), '/returns?itemId=3');
    const user = userEvent.setup();
    const picker = await materialPicker();

    expect(listReads()).toEqual(new Set(['/api/v1/returns?itemId=3&page=1&pageSize=50']));
    await waitFor(() => expect(picker.value).toBe('Cheese'));
    expect(document.querySelector('#itemId-suffix')?.textContent).toContain('(#3)');

    await user.selectOptions(screen.getByLabelText('Status'), 'Pending');
    await user.click(applyButton());
    await waitFor(() => expect(currentAddress()).toBe('/returns?status=Pending&itemId=3'));
    expect(picker.value).toBe('Cheese');

    await user.clear(picker);
    await user.click(applyButton());
    await waitFor(() => expect(currentAddress()).toBe('/returns?status=Pending'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/returns?status=Pending&page=1&pageSize=50'));
    expect(picker.value).toBe('');
  });

  // Design 16.14: "Material" (picker, raw materials, optional, with "Any material" as its empty text); decision #335.
  // The label stays the field's name; the empty text goes while a material is chosen and comes back when emptied.
  it('design 16.14: the empty material filter shows "Any material"', async () => {
    await openList(['Warehouse'], page(records));
    const user = userEvent.setup();
    const picker = await materialPicker();

    expect(picker.getAttribute('placeholder')).toBe('Any material');
    expect(screen.queryByRole('combobox', { name: /Any material/ })).toBeNull();

    await user.type(picker, 'cheese{Enter}');
    expect(picker.value).toBe('Cheese');
    expect(picker.getAttribute('placeholder')).toBeNull();

    await user.clear(picker);
    expect(picker.getAttribute('placeholder')).toBe('Any material');
  });

  // Design 12.9 (decision #334 b): an `itemId` in the address that is not a raw material (typed by hand) leaves the
  // picker empty. What the field shows is what Apply sends: the empty field is any material, so the id goes.
  it('AC-48.1: an address id that is not a raw material is dropped on Apply, as the empty picker says', async () => {
    await openList(['Manager'], page([]), '/returns?itemId=999');
    const user = userEvent.setup();
    const picker = await materialPicker();

    expect(listReads()).toEqual(new Set(['/api/v1/returns?itemId=999&page=1&pageSize=50']));
    expect(picker.value).toBe('');

    await user.selectOptions(screen.getByLabelText('Status'), 'Pending');
    await user.click(applyButton());

    await waitFor(() => expect(currentAddress()).toBe('/returns?status=Pending'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/returns?status=Pending&page=1&pageSize=50'));
  });

  // F-13, design 12.9, 18.3: typed text that was not chosen from the list is refused with "Choose a material from the
  // list." in the message area (which takes focus) and under the picker, and nothing is requested (only a chosen
  // record's id is ever sent).
  it('F-13: typed but unchosen material text shows "Choose a material from the list." and requests nothing', async () => {
    await openList(['Manager'], page(records));
    const user = userEvent.setup();
    const picker = await materialPicker();
    const readsBefore = fetchStub.mock.calls.length;

    await user.type(picker, 'Chee');
    await user.keyboard('{Escape}');
    await user.click(applyButton());

    expect(areaLines()).toEqual(['Choose a material from the list.']);
    expect(document.activeElement).toBe(document.querySelector('.msg--error'));
    expect(document.querySelector('#itemId-error')?.textContent).toBe('Choose a material from the list.');
    expect(picker.getAttribute('aria-invalid')).toBe('true');
    expect(picker.value).toBe('Chee');
    expect(currentAddress()).toBe('/returns');
    expect(fetchStub.mock.calls.length).toBe(readsBefore);
  });

  // Decision #332 b: the message belongs to the filters it was made on. Back in history brings other filters into the
  // address (and the fields reset to them), so the message about the typed text goes too.
  it('decision #332 b: going back in history removes the material message', async () => {
    await openList(['Manager'], page(records));
    const user = userEvent.setup();
    const picker = await materialPicker();
    await user.selectOptions(screen.getByLabelText('Status'), 'Pending');
    await user.click(applyButton());
    await waitFor(() => expect(currentAddress()).toBe('/returns?status=Pending'));

    await user.type(picker, 'zz');
    await user.click(applyButton());
    expect(areaLines()).toEqual(['Choose a material from the list.']);

    act(() => window.history.back());

    await waitFor(() => expect(currentAddress()).toBe('/returns'));
    await waitFor(() => expect(areaLines()).toEqual([]));
    expect(picker.value).toBe('');
    expect(picker.getAttribute('aria-invalid')).toBeNull();
  });

  // Design 12.1: values the list does not know (a status in the wrong letter case, an id that is not a whole number)
  // count as not set and are not sent.
  it('AC-48.1: reads only the filter values it knows from the address', async () => {
    await openList(['Warehouse'], page(records), '/returns?status=pending&itemId=abc');

    expect(listReads()).toEqual(new Set(['/api/v1/returns?page=1&pageSize=50']));
    expect(screen.getByLabelText<HTMLSelectElement>('Status').value).toBe('');
    expect((await materialPicker()).value).toBe('');
  });

  // Design 16.14, 18.4: 'Empty: "No returns yet."; filtered, "No returns match these filters."' The same sentence for
  // every role.
  it.each<Role>(['Warehouse', 'Production', 'Manager'])('AC-48.1: with none at all, a %s user reads "No returns yet."', async (role) => {
    await openList([role], page([]));

    expect(main().getByText('No returns yet.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC-48.1: with a filter set and no match, says "No returns match these filters."', async () => {
    await openList(['Manager'], page([]), '/returns?status=Received');

    expect(main().getByText('No returns match these filters.')).toBeTruthy();
  });

  // F-6, design 12.6: 132 returns are three pages of 50; page 1 shows "Page 1 of 3" and Next page, which keeps both
  // filters.
  it('F-6: shows the pager for more than one page, keeping the filters', async () => {
    await openList(['Warehouse'], page(records, 132), '/returns?status=Pending&itemId=3');

    expect(main().getByText('Page 1 of 3')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/returns?status=Pending&itemId=3&page=2');
  });

  // F-11, design 16.14: '"New return" (primary, Manager only), Refresh.' Every role that may open the list (design 12.1:
  // W, P, M), alone and together; a user with several roles gets what any of them allows (design 12.10).
  it.each<[Role[], string[]]>([
    [['Warehouse'], ['Refresh btn btn--secondary']],
    [['Production'], ['Refresh btn btn--secondary']],
    [['Warehouse', 'Production'], ['Refresh btn btn--secondary']],
    [['Manager'], ['New return btn btn--primary', 'Refresh btn btn--secondary']],
    [['Warehouse', 'Manager'], ['New return btn btn--primary', 'Refresh btn btn--secondary']],
  ])('F-11: %j users see %j', async (roles, expected) => {
    await openList(roles, page(records));

    expect(titleRowActions()).toEqual(expected);
    expect(rowTexts()).toHaveLength(3);
  });

  // Design 12.1, 16.15: New return opens the form at /returns/new.
  it('AC-48.2 entry: New return opens /returns/new', async () => {
    await openList(['Manager'], page(records));

    expect(main().getByRole('link', { name: 'New return' }).getAttribute('href')).toBe('/returns/new');
  });

  // F-11, AC-36.2, design 12.1 and 12.10: a Seller may not open returns (AC-30.6), so the screen is "Not allowed" and
  // no request for its data is sent.
  it('F-11: a Seller sees Not allowed and no list is requested', async () => {
    await signInAs(stubs, ['Seller']);
    openAt('/returns');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(listReads()).toEqual(new Set());
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, and no table; Try again reads again.
  it('F-2: a read with no answer shows the message and Try again, which reads again', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/returns');
    const user = userEvent.setup();

    await screen.findAllByText('Cannot reach the API. Check that it is running, then try again.');
    expect(screen.queryByRole('table')).toBeNull();

    answerApi(page(records));
    // The list's own Try again is the first; the material picker's (design 12.9) is under its field.
    await user.click(main().getAllByRole('button', { name: 'Try again' })[0] as HTMLElement);
    await waitFor(() => expect(rowTexts()).toHaveLength(3));
  });
});
