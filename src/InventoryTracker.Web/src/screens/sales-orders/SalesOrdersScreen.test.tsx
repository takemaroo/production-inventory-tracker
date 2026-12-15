import { describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '../../api/customers';
import type { Item } from '../../api/items';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Sales orders list (US-51: AC-51.1; F-6, F-10, F-11, F-13; design 16.21, 12.6, 12.9). The
// whole front end is drawn at /sales-orders (router, frame, session, the real request function); the API is a stubbed
// fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

const sofia = { id: 'e41a', email: 'sofia.vidal@example.com' };

/** A customer as the API sends it (design 5.11). */
function customer(id: number, name: string, isActive = true): Customer {
  return { id, name, notes: null, isActive, createdAt: '2026-11-20T09:00:00Z', createdBy: sofia };
}

/** An item as the API sends it (design 5.4). */
function item(id: number, name: string, type: Item['type'], unit: string): Item {
  return { id, name, description: null, type, unitId: 1, unit, createdAt: '2026-11-11T09:30:00Z' };
}

const deliNorte = customer(4, 'Deli Norte');
const cafeSur = customer(7, 'Cafe Sur', false);
const customers = [deliNorte, cafeSur];
const bag = item(3, 'Shredded cheese 1 kg bag', 'FinishedProduct', 'Bag');
const cheese = item(5, 'Cheese', 'RawMaterial', 'kg');
const items = [bag, cheese];

/** One row of the list as the API sends it (design 5.12): the customer as it is now, and a line count. */
function row(
  number: number,
  who: Customer,
  customerReference: string | null,
  status: string,
  createdAt: string,
  statusChangedAt: string,
  lineCount: number,
) {
  return {
    number,
    customer: { id: who.id, name: who.name, isActive: who.isActive },
    customerReference,
    status,
    createdAt,
    statusChangedAt,
    lineCount,
  };
}

/** Design 16.21: three sales orders, newest first as the API sends them. */
const rows = [
  row(3, deliNorte, 'PO-2291', 'Created', '2026-12-02T09:00:00Z', '2026-12-02T09:00:00Z', 2),
  row(2, cafeSur, null, 'Shipped', '2026-12-01T11:40:00Z', '2026-12-02T08:15:00Z', 1),
  row(1, deliNorte, 'PO-2200', 'Cancelled', '2026-12-01T09:00:00Z', '2026-12-01T10:00:00Z', 12),
];

/** The API's page envelope (design 2.5). */
function page(list: readonly object[], totalCount = list.length) {
  return { items: list, page: 1, pageSize: 50, totalCount };
}

/**
 * Answers each `GET /sales-orders?...` with `body`, and the pickers' reads (every customer, every item) with one page
 * each; with `customersPending`, the customer read never answers, so that picker stays loading. Any other request fails
 * the test.
 */
function answerApi(body: unknown, { customersPending = false } = {}) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/sales-orders?')) {
      return answer(200, body);
    }
    if (method === 'GET' && address.startsWith('/api/v1/customers?')) {
      if (customersPending) {
        return new Promise<Response>(() => {});
      }
      return answer(200, { items: customers, page: 1, pageSize: 100, totalCount: customers.length });
    }
    if (method === 'GET' && address.startsWith('/api/v1/items?')) {
      return answer(200, { items, page: 1, pageSize: 100, totalCount: items.length });
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API, opens `address` and waits for the list's rows or its empty sentence. */
async function openList(roles: readonly Role[], body: unknown, address = '/sales-orders') {
  await signInAs(stubs, roles);
  answerApi(body);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Sales orders' });
  await waitFor(() => expect(view.container.querySelector('table, .lead-text')).not.toBeNull());
  return view;
}

/** Every request sent after the sign-in, as its address, without repeats (StrictMode reads twice). */
function reads(prefix: string): Set<string> {
  return new Set(fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith(prefix)));
}

/** The sales order list requests, as their addresses. */
const listReads = () => reads('/api/v1/sales-orders');

/** The table's rows below its heading row, each as its cells' text. */
function rowTexts(): string[][] {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((tableRow) => within(tableRow).getAllByRole('cell').map((cell) => cell.textContent ?? ''));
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

/** A picker by its label, once its records have loaded (it is read-only until then, design 12.9). */
async function picker(label: 'Customer' | 'Item'): Promise<HTMLInputElement> {
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: label });
  await waitFor(() => expect(input.readOnly).toBe(false));
  return input;
}

const main = () => within(screen.getByRole('main'));
const applyButton = () => main().getByRole('button', { name: 'Apply filters' });

describe('Sales orders (US-51, design 16.21)', () => {
  // AC-51.1: "The list (Warehouse, Manager, Seller) shows, per sales order: sales order number, customer (F-10),
  // customer reference, status, created time, time of the latest status change and number of lines." Design 16.21:
  // columns Sales order ("Sales order #2", link), Customer ("Cafe Sur (#7)", with " (inactive)" when so), Customer
  // reference ("-" when none), Status (badge), Created, Status changed, Lines (`lineCount`); `GET /sales-orders?page=1&
  // pageSize=50` (F-6).
  it('AC-51.1: lists each sales order with its customer, reference, status, times and line count', async () => {
    const view = await openList(['Warehouse'], page(rows));

    expect(document.title).toBe(expectedTitle('Sales orders'));
    expect(listReads()).toEqual(new Set(['/api/v1/sales-orders?page=1&pageSize=50']));
    expect(view.container.querySelector('.list-meta')?.textContent).toBe('3 sales orders');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Sales order',
      'Customer',
      'Customer reference',
      'Status',
      'Created',
      'Status changed',
      'Lines',
    ]);
    const time = formatLocalTime;
    expect(rowTexts()).toEqual([
      ['Sales order #3', 'Deli Norte (#4)', 'PO-2291', 'Created', time('2026-12-02T09:00:00Z'), time('2026-12-02T09:00:00Z'), '2'],
      // F-10: a deactivated customer is followed by " (inactive)"; no reference is "-" (read as "none").
      ['Sales order #2', 'Cafe Sur (#7) (inactive)', '-none', 'Shipped', time('2026-12-01T11:40:00Z'), time('2026-12-02T08:15:00Z'), '1'],
      ['Sales order #1', 'Deli Norte (#4)', 'PO-2200', 'Cancelled', time('2026-12-01T09:00:00Z'), time('2026-12-01T10:00:00Z'), '12'],
    ]);
    // The number opens the sales order (design 12.6: the row's lead link).
    const link = main().getByRole('link', { name: 'Sales order #3' });
    expect(link.getAttribute('href')).toBe('/sales-orders/3');
    expect(link.className).toBe('row-link');
    // Design 17.6: each status on its tint.
    expect([...document.querySelectorAll('tbody .badge')].map((badge) => badge.className)).toEqual([
      'badge badge--waiting',
      'badge badge--done',
      'badge badge--ended',
    ]);
    expect(screen.getByRole('table', { name: 'Sales orders, 3 sales orders' })).toBeTruthy();
  });

  // AC-51.1: "It can be filtered by status, customer (picker) and item (picker). Filters combine." Design 16.21:
  // "Status" (All statuses, Created, Shipped, Cancelled) as `status`; "Customer" (picker over every customer) as
  // `customerId`; "Item" (picker over every item) as `itemId`; pickers `GET /customers`, `GET /items` (every page,
  // design 12.9). Design 12.6: nothing is read until Apply filters, which shows page 1 with all three in the address.
  it('AC-51.1: combines status, customer and item with Apply filters, into the address, from page 1', async () => {
    await openList(['Seller'], page(rows), '/sales-orders?page=2');
    const user = userEvent.setup();
    const status = screen.getByLabelText<HTMLSelectElement>('Status');

    expect([...status.options].map((option) => option.textContent)).toEqual(['All statuses', 'Created', 'Shipped', 'Cancelled']);
    expect(status.getAttribute('name')).toBe('status');
    const customerPicker = await picker('Customer');
    const itemPicker = await picker('Item');
    expect(customerPicker.getAttribute('name')).toBe('customerId');
    expect(itemPicker.getAttribute('name')).toBe('itemId');
    // Every customer (active or not) and every item (both types), not a filtered read.
    expect(reads('/api/v1/customers')).toEqual(new Set(['/api/v1/customers?page=1&pageSize=100']));
    expect(reads('/api/v1/items')).toEqual(new Set(['/api/v1/items?page=1&pageSize=100']));

    await user.selectOptions(status, 'Created');
    await user.type(customerPicker, 'deli{Enter}');
    await user.type(itemPicker, 'shredded{Enter}');
    expect(customerPicker.value).toBe('Deli Norte');
    expect(itemPicker.value).toBe('Shredded cheese 1 kg bag');
    expect(listReads()).toEqual(new Set(['/api/v1/sales-orders?page=2&pageSize=50']));

    await user.click(applyButton());

    await waitFor(() => expect(currentAddress()).toBe('/sales-orders?status=Created&customerId=4&itemId=3'));
    await waitFor(() =>
      expect(listReads()).toContain('/api/v1/sales-orders?status=Created&customerId=4&itemId=3&page=1&pageSize=50'),
    );
  });

  // Design 16.21: "Customer" (picker over every customer, inactive ones marked, empty text "Any customer"); "Item"
  // ("Any item"). F-10: " (inactive)" after a deactivated customer's id in the picker too. Decision #335: the empty
  // text is never the field's name, and goes while a record is chosen.
  it('design 16.21: the pickers say "Any customer" and "Any item" while empty, and mark inactive customers', async () => {
    await openList(['Manager'], page(rows));
    const user = userEvent.setup();
    const customerPicker = await picker('Customer');
    const itemPicker = await picker('Item');

    expect(customerPicker.getAttribute('placeholder')).toBe('Any customer');
    expect(itemPicker.getAttribute('placeholder')).toBe('Any item');
    expect(screen.queryByRole('combobox', { name: /Any customer|Any item/ })).toBeNull();

    await user.click(customerPicker);
    await user.keyboard('{ArrowDown}');
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Deli Norte(#4)',
      'Cafe Sur(#7) (inactive)',
    ]);
    await user.type(customerPicker, 'cafe{Enter}');
    expect(customerPicker.value).toBe('Cafe Sur');
    expect(customerPicker.getAttribute('placeholder')).toBeNull();
    expect(document.querySelector('#customerId-suffix')?.textContent).toBe('(#7) (inactive)');

    await user.clear(customerPicker);
    expect(customerPicker.getAttribute('placeholder')).toBe('Any customer');
  });

  // Design 12.1, 12.9 (decision #334 b): a customer and an item in the address show chosen in their pickers, and
  // applying another status keeps both. Emptying a picker is "any": that filter goes, the other stays.
  it('AC-51.1: shows the address\'s customer and item in the pickers, keeps them, and drops an emptied one', async () => {
    await openList(['Warehouse'], page(rows), '/sales-orders?customerId=7&itemId=5');
    const user = userEvent.setup();
    const customerPicker = await picker('Customer');
    const itemPicker = await picker('Item');

    expect(listReads()).toEqual(new Set(['/api/v1/sales-orders?customerId=7&itemId=5&page=1&pageSize=50']));
    await waitFor(() => expect(customerPicker.value).toBe('Cafe Sur'));
    expect(itemPicker.value).toBe('Cheese');

    await user.selectOptions(screen.getByLabelText('Status'), 'Shipped');
    await user.click(applyButton());
    await waitFor(() => expect(currentAddress()).toBe('/sales-orders?status=Shipped&customerId=7&itemId=5'));
    expect(customerPicker.value).toBe('Cafe Sur');

    await user.clear(customerPicker);
    await user.click(applyButton());
    await waitFor(() => expect(currentAddress()).toBe('/sales-orders?status=Shipped&itemId=5'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/sales-orders?status=Shipped&itemId=5&page=1&pageSize=50'));
    expect(customerPicker.value).toBe('');
    expect(itemPicker.value).toBe('Cheese');
  });

  // Design 12.9 (decision #334 b): while a picker's records are still loading it shows nothing, and the user has not
  // touched it, so Apply keeps the address's id rather than dropping it: applying a status change at once keeps the
  // customer filter. The item picker has loaded, so its id is kept as the field shows it.
  it('AC-51.1: Apply keeps the address\'s customer while the customer picker is still loading', async () => {
    await signInAs(stubs, ['Seller']);
    answerApi(page(rows), { customersPending: true });
    openAt('/sales-orders?customerId=7&itemId=5');
    await screen.findByRole('table');
    const user = userEvent.setup();
    const itemPicker = await picker('Item');
    await waitFor(() => expect(itemPicker.value).toBe('Cheese'));
    // The customer read has not answered: its picker is still read-only and empty.
    const customerPicker = screen.getByRole<HTMLInputElement>('combobox', { name: 'Customer' });
    expect(customerPicker.readOnly).toBe(true);
    expect(customerPicker.value).toBe('');

    await user.selectOptions(screen.getByLabelText('Status'), 'Created');
    await user.click(applyButton());

    await waitFor(() => expect(currentAddress()).toBe('/sales-orders?status=Created&customerId=7&itemId=5'));
    await waitFor(() =>
      expect(listReads()).toContain('/api/v1/sales-orders?status=Created&customerId=7&itemId=5&page=1&pageSize=50'),
    );
  });

  // Design 12.9 (decision #334 b): an id in the address that matches no record (typed by hand) leaves its picker
  // empty; what the field shows is what Apply sends, so that id goes.
  it('AC-51.1: an address id that matches no customer is dropped on Apply, as the empty picker says', async () => {
    await openList(['Seller'], page([]), '/sales-orders?customerId=999');
    const user = userEvent.setup();
    const customerPicker = await picker('Customer');

    expect(listReads()).toEqual(new Set(['/api/v1/sales-orders?customerId=999&page=1&pageSize=50']));
    expect(customerPicker.value).toBe('');

    await user.selectOptions(screen.getByLabelText('Status'), 'Created');
    await user.click(applyButton());

    await waitFor(() => expect(currentAddress()).toBe('/sales-orders?status=Created'));
  });

  // F-13, design 12.9, 18.3: typed text that was not chosen from a list is refused, "Choose a customer from the list."
  // and "Choose an item from the list." in field order in the message area (which takes focus) and each under its
  // picker; the typed text stays, and nothing is requested (only a chosen record's id is ever sent).
  it('F-13: typed but unchosen text in both pickers shows both messages and requests nothing', async () => {
    await openList(['Manager'], page(rows));
    const user = userEvent.setup();
    const customerPicker = await picker('Customer');
    const itemPicker = await picker('Item');
    const requestsBefore = fetchStub.mock.calls.length;

    await user.type(customerPicker, 'Del');
    await user.keyboard('{Escape}');
    await user.type(itemPicker, 'Chee');
    await user.keyboard('{Escape}');
    await user.click(applyButton());

    expect(areaLines()).toEqual(['Choose a customer from the list.', 'Choose an item from the list.']);
    expect(document.activeElement).toBe(document.querySelector('.msg--error'));
    expect(document.querySelector('#customerId-error')?.textContent).toBe('Choose a customer from the list.');
    expect(document.querySelector('#itemId-error')?.textContent).toBe('Choose an item from the list.');
    expect(customerPicker.getAttribute('aria-invalid')).toBe('true');
    expect(itemPicker.getAttribute('aria-invalid')).toBe('true');
    expect(customerPicker.value).toBe('Del');
    expect(currentAddress()).toBe('/sales-orders');
    expect(fetchStub.mock.calls.length).toBe(requestsBefore);
  });

  // Decision #332 b: the message belongs to the filters it was made on. Back in history brings other filters into the
  // address (and the fields reset to them), so the message about the typed text goes too.
  it('decision #332 b: going back in history removes the picker message', async () => {
    await openList(['Manager'], page(rows));
    const user = userEvent.setup();
    const itemPicker = await picker('Item');
    await user.selectOptions(screen.getByLabelText('Status'), 'Created');
    await user.click(applyButton());
    await waitFor(() => expect(currentAddress()).toBe('/sales-orders?status=Created'));

    await user.type(itemPicker, 'zz');
    await user.click(applyButton());
    expect(areaLines()).toEqual(['Choose an item from the list.']);

    act(() => window.history.back());

    await waitFor(() => expect(currentAddress()).toBe('/sales-orders'));
    await waitFor(() => expect(areaLines()).toEqual([]));
    expect(itemPicker.value).toBe('');
  });

  // Design 12.1: values the list does not know (a status in another letter case, ids that are not whole numbers)
  // count as not set and are not sent.
  it('AC-51.1: reads only the filter values it knows from the address', async () => {
    await openList(['Warehouse'], page(rows), '/sales-orders?status=shipped&customerId=abc&itemId=-3');

    expect(listReads()).toEqual(new Set(['/api/v1/sales-orders?page=1&pageSize=50']));
    expect(screen.getByLabelText<HTMLSelectElement>('Status').value).toBe('');
    expect((await picker('Customer')).value).toBe('');
    expect((await picker('Item')).value).toBe('');
  });

  // Design 16.21, 18.4: 'Empty: "No sales orders yet."; filtered, "No sales orders match these filters."' The same
  // sentence for every role.
  it.each<Role>(['Warehouse', 'Manager', 'Seller'])('AC-51.1: with none at all, a %s user reads "No sales orders yet."', async (role) => {
    await openList([role], page([]));

    expect(main().getByText('No sales orders yet.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC-51.1: with a filter set and no match, says "No sales orders match these filters."', async () => {
    await openList(['Seller'], page([]), '/sales-orders?itemId=5');

    expect(main().getByText('No sales orders match these filters.')).toBeTruthy();
  });

  // AC-51.1, F-6, design 12.6: 132 sales orders are three pages of 50; page 1 shows "Page 1 of 3" and Next page, which
  // keeps every filter.
  it('F-6: shows the pager for more than one page, keeping the filters', async () => {
    await openList(['Warehouse'], page(rows, 132), '/sales-orders?status=Created&customerId=4&itemId=3');

    expect(main().getByText('Page 1 of 3')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe(
      '/sales-orders?status=Created&customerId=4&itemId=3&page=2',
    );
  });

  // F-11, design 16.21: '"New sales order" (primary, M and S), Refresh.' Every role that may open the list (design
  // 12.1: W, M, S), alone and together; a user with several roles gets what any of them allows (design 12.10).
  it.each<[Role[], string[]]>([
    [['Warehouse'], ['Refresh btn btn--secondary']],
    [['Seller'], ['New sales order btn btn--primary', 'Refresh btn btn--secondary']],
    [['Manager'], ['New sales order btn btn--primary', 'Refresh btn btn--secondary']],
    [['Warehouse', 'Seller'], ['New sales order btn btn--primary', 'Refresh btn btn--secondary']],
  ])('F-11: %j users see %j', async (roles, expected) => {
    await openList(roles, page(rows));

    expect(titleRowActions()).toEqual(expected);
    expect(rowTexts()).toHaveLength(3);
  });

  // Design 12.1, 16.22: New sales order opens the form at /sales-orders/new.
  it('AC-52.1 entry: New sales order opens /sales-orders/new', async () => {
    await openList(['Seller'], page(rows));

    expect(main().getByRole('link', { name: 'New sales order' }).getAttribute('href')).toBe('/sales-orders/new');
  });

  // F-11, AC-36.2, design 12.1 and 12.10: a Production user may not open sales orders (PRD 17.2), so the screen is
  // "Not allowed" and no request for its data is sent.
  it('F-11: a Production user sees Not allowed and nothing is requested', async () => {
    await signInAs(stubs, ['Production']);
    openAt('/sales-orders');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(listReads()).toEqual(new Set());
    expect(reads('/api/v1/customers')).toEqual(new Set());
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, and no table; Try again reads again.
  it('F-2: a read with no answer shows the message and Try again, which reads again', async () => {
    await signInAs(stubs, ['Seller']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/sales-orders');
    const user = userEvent.setup();

    await screen.findAllByText('Cannot reach the API. Check that it is running, then try again.');
    expect(screen.queryByRole('table')).toBeNull();

    answerApi(page(rows));
    // The list's own Try again is the first; each picker's (design 12.9) is under its field.
    await user.click(main().getAllByRole('button', { name: 'Try again' })[0] as HTMLElement);
    await waitFor(() => expect(rowTexts()).toHaveLength(3));
  });
});
