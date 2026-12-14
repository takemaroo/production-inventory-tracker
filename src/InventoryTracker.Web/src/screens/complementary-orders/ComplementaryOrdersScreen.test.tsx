import { describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Complementary orders list (US-46: AC-46.1; F-6, F-11; design 16.11, 12.6; decision #207). The
// whole front end is drawn at /complementary-orders (router, frame, session, the real request function); the API is a
// stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/**
 * A decimal exactly as the API writes it ("20.000"): JSON.rawJSON makes JSON.stringify write the text as that bare
 * number, so the screen receives what the API really sends (architecture 16, "Exact decimals").
 */
const exact = (text: string) => JSON.rawJSON(text);

const lucia = { id: 'c3d9', email: 'lucia.mendez@example.com' };

/** One line as the API sends it (design 5.8). */
function line(itemId: number, itemName: string, requestedAmount: unknown, unit = 'kg') {
  return { itemId, itemName, unit, requestedAmount, sendRangeMin: null, sendRangeMax: null, sentQuantity: null };
}

/** One complementary order as the list's rows hold it: the full record (design 5.8, decision #105 f). */
function record(number: number, orderNumber: number, status: string, requestedAt: string, lines: readonly object[]) {
  return {
    number,
    orderNumber,
    status,
    reason: 'Hopper spill at start of run',
    requestedAt,
    requestedBy: lucia,
    decisionNote: null,
    cancellationNote: null,
    lines,
    history: [{ status: 'PendingApproval', at: requestedAt, by: lucia, note: null }],
  };
}

/** Design 16.11: three complementary orders, newest first as the API sends them; #4 has two materials. */
const records = [
  record(4, 12, 'PendingApproval', '2026-11-25T13:00:00Z', [
    line(3, 'Cheese', exact('20.000')),
    line(5, 'Potato starch', exact('2.500')),
  ]),
  record(3, 12, 'Approved', '2026-11-25T11:20:00Z', [line(3, 'Cheese', exact('20.000'))]),
  record(2, 11, 'Sent', '2026-11-24T09:00:00Z', [line(3, 'Cheese', exact('1015.000'))]),
];

/** The API's page envelope (design 2.5). */
function page(rows: readonly object[], totalCount = rows.length) {
  return { items: rows, page: 1, pageSize: 50, totalCount };
}

/** Answers each `GET /complementary-orders?...` with `body`. Any other request fails the test. */
function answerApi(body: unknown) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/complementary-orders?')) {
      return answer(200, body);
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API, opens `address` and waits for the list's rows or its empty sentence. */
async function openList(roles: readonly Role[], body: unknown, address = '/complementary-orders') {
  await signInAs(stubs, roles);
  answerApi(body);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Complementary orders' });
  await waitFor(() => expect(view.container.querySelector('table, .lead-text')).not.toBeNull());
  return view;
}

/** The list requests sent after the sign-in, as their addresses, without repeats (StrictMode reads twice). */
function listReads(): Set<string> {
  return new Set(
    fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith('/api/v1/complementary-orders')),
  );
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

const main = () => within(screen.getByRole('main'));

describe('Complementary orders (US-46, design 16.11)', () => {
  // AC-46.1: "The list shows, per complementary order: number, parent order number (a link), status, requested by,
  // requested time and its materials with requested amounts." Design 16.11: columns Number ("#3", link), Order ("order
  // #12", link), Status (badge), Requested by (email), Requested (time), Materials ("Cheese 20 kg", one per line, in the
  // stored order); `GET /complementary-orders?page=...&pageSize=50` (F-6). The count line names the total.
  it('AC-46.1: lists each complementary order with its links, status, requester, time and materials', async () => {
    const view = await openList(['Manager'], page(records));

    expect(document.title).toBe(expectedTitle('Complementary orders'));
    expect(listReads()).toEqual(new Set(['/api/v1/complementary-orders?page=1&pageSize=50']));
    expect(view.container.querySelector('.list-meta')?.textContent).toBe('3 complementary orders');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Number',
      'Order',
      'Status',
      'Requested by',
      'Requested',
      'Materials',
    ]);
    expect(rowTexts()).toEqual([
      ['#4', 'order #12', 'PendingApproval', 'lucia.mendez@example.com', formatLocalTime('2026-11-25T13:00:00Z'), 'Cheese 20 kgPotato starch 2.5 kg'],
      ['#3', 'order #12', 'Approved', 'lucia.mendez@example.com', formatLocalTime('2026-11-25T11:20:00Z'), 'Cheese 20 kg'],
      ['#2', 'order #11', 'Sent', 'lucia.mendez@example.com', formatLocalTime('2026-11-24T09:00:00Z'), 'Cheese 1,015 kg'],
    ]);
    // Design 16.11: one material per line, in the order requested.
    const firstRowMaterials = within(screen.getByRole('table')).getAllByRole('row')[1]?.querySelectorAll('li');
    expect([...(firstRowMaterials ?? [])].map((item) => item.textContent)).toEqual(['Cheese 20 kg', 'Potato starch 2.5 kg']);
    // The number opens the record; the parent order is a link to its own detail (AC-46.1).
    expect(main().getByRole('link', { name: '#3' }).getAttribute('href')).toBe('/complementary-orders/3');
    expect(main().getByRole('link', { name: '#3' }).className).toBe('row-link');
    expect(main().getAllByRole('link', { name: 'order #12' })[0]?.getAttribute('href')).toBe('/production-orders/12');
    expect(main().getByRole('link', { name: 'order #11' }).getAttribute('href')).toBe('/production-orders/11');
    // Design 17.6: each status on its tint.
    expect([...document.querySelectorAll('tbody .badge')].map((badge) => badge.className)).toEqual([
      'badge badge--waiting',
      'badge badge--active',
      'badge badge--done',
    ]);
    expect(screen.getByRole('table', { name: 'Complementary orders, 3 complementary orders' })).toBeTruthy();
  });

  // AC-46.1: "It can be filtered by status and by parent order number." Design 16.11: "Status" (All statuses,
  // PendingApproval, Approved, Rejected, Sent, Cancelled) as `status`, "Order number" as `orderNumber`; design 12.6:
  // nothing is read until Apply filters, which shows page 1 with the filters in the address.
  it('AC-46.1: filters by status and order number with Apply filters, into the address, from page 1', async () => {
    await openList(['Warehouse'], page(records), '/complementary-orders?page=2');
    const user = userEvent.setup();
    const status = screen.getByLabelText<HTMLSelectElement>('Status');
    const orderNumber = screen.getByLabelText<HTMLInputElement>('Order number');

    expect([...status.options].map((option) => option.textContent)).toEqual([
      'All statuses',
      'PendingApproval',
      'Approved',
      'Rejected',
      'Sent',
      'Cancelled',
    ]);
    expect(status.getAttribute('name')).toBe('status');
    expect(orderNumber.getAttribute('name')).toBe('orderNumber');
    expect(orderNumber.getAttribute('inputmode')).toBe('numeric');
    await user.selectOptions(status, 'Approved');
    await user.type(orderNumber, ' 12 ');
    expect(listReads()).toEqual(new Set(['/api/v1/complementary-orders?page=2&pageSize=50']));

    await user.click(main().getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(currentAddress()).toBe('/complementary-orders?status=Approved&orderNumber=12'));
    await waitFor(() =>
      expect(listReads()).toContain('/api/v1/complementary-orders?status=Approved&orderNumber=12&page=1&pageSize=50'),
    );
  });

  // AC-46.1, decision #201: Enter in the order number field applies the filters too (a field of the filter form).
  it('AC-46.1: Enter in the order number field applies the filter', async () => {
    await openList(['Production'], page(records));
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Order number'), '11{Enter}');

    await waitFor(() => expect(currentAddress()).toBe('/complementary-orders?orderNumber=11'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/complementary-orders?orderNumber=11&page=1&pageSize=50'));
  });

  // Decision #207, design 16.11 and 18.3: 'A value that is not a whole number: "Enter an order number such as 12." and
  // nothing is requested.' Design 12.4: the message is in the message area, which takes focus, and under the field,
  // which is marked invalid; the typed text stays. "0" is no order number either (numbers start at 1).
  it.each(['12a', '1.5', '-3', '0'])('decision #207: "%s" shows the order number message and requests nothing', async (typed) => {
    await openList(['Manager'], page(records));
    const user = userEvent.setup();
    const field = screen.getByLabelText<HTMLInputElement>('Order number');
    const readsBefore = fetchStub.mock.calls.length;

    await user.type(field, typed);
    await user.click(main().getByRole('button', { name: 'Apply filters' }));

    expect(areaLines()).toEqual(['Enter an order number such as 12.']);
    expect(document.activeElement).toBe(document.querySelector('.msg--error'));
    expect(document.querySelector('#orderNumber-error')?.textContent).toBe('Enter an order number such as 12.');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.value).toBe(typed);
    expect(currentAddress()).toBe('/complementary-orders');
    expect(fetchStub.mock.calls.length).toBe(readsBefore);

    // Corrected, the filter applies and the message goes.
    await user.clear(field);
    await user.type(field, '12');
    await user.click(main().getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(currentAddress()).toBe('/complementary-orders?orderNumber=12'));
    expect(areaLines()).toEqual([]);
  });

  // Decision #332 b: the order number message belongs to the filters it was made on. Back in history brings other
  // filters into the address (and the fields reset to them, useFilterDraft), so the message about "12a" goes too.
  it('decision #332 b: going back in history removes the order number message', async () => {
    await openList(['Manager'], page(records));
    const user = userEvent.setup();
    const field = screen.getByLabelText<HTMLInputElement>('Order number');
    await user.type(field, '12');
    await user.click(main().getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(currentAddress()).toBe('/complementary-orders?orderNumber=12'));

    await user.clear(field);
    await user.type(field, '12a');
    await user.click(main().getByRole('button', { name: 'Apply filters' }));
    expect(areaLines()).toEqual(['Enter an order number such as 12.']);
    expect(currentAddress()).toBe('/complementary-orders?orderNumber=12');

    // The browser's Back: React Router hears the popstate event and shows the earlier address.
    act(() => window.history.back());

    await waitFor(() => expect(currentAddress()).toBe('/complementary-orders'));
    await waitFor(() => expect(areaLines()).toEqual([]));
    expect(field.value).toBe('');
    expect(field.getAttribute('aria-invalid')).toBeNull();
  });

  // Design 12.1: values the list does not know (a status in the wrong letter case, an order number that is not a whole
  // number) count as not set and are not sent; a known order number is read as the number it writes ("012" is 12).
  it('AC-46.1: reads only the filter values it knows from the address', async () => {
    await openList(['Production'], page(records), '/complementary-orders?status=approved&orderNumber=abc');

    expect(listReads()).toEqual(new Set(['/api/v1/complementary-orders?page=1&pageSize=50']));
    expect(screen.getByLabelText<HTMLSelectElement>('Status').value).toBe('');
    expect(screen.getByLabelText<HTMLInputElement>('Order number').value).toBe('');
  });

  it('AC-46.1: an order number written with a leading zero in the address is read as the number', async () => {
    await openList(['Warehouse'], page(records), '/complementary-orders?status=Sent&orderNumber=012');

    expect(listReads()).toEqual(new Set(['/api/v1/complementary-orders?status=Sent&orderNumber=12&page=1&pageSize=50']));
    expect(screen.getByLabelText<HTMLInputElement>('Order number').value).toBe('12');
  });

  // Design 16.11, 18.4: 'Empty: "No complementary orders yet. Production asks for one from an order in production.";
  // filtered, "No complementary orders match these filters."' The same sentence for every role.
  it.each<Role>(['Warehouse', 'Production', 'Manager'])('AC-46.1: with none at all, a %s user reads the empty sentence', async (role) => {
    await openList([role], page([]));

    expect(main().getByText('No complementary orders yet. Production asks for one from an order in production.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC-46.1: with a filter set and no match, says "No complementary orders match these filters."', async () => {
    await openList(['Manager'], page([]), '/complementary-orders?orderNumber=99');

    expect(main().getByText('No complementary orders match these filters.')).toBeTruthy();
  });

  // F-6, design 12.6: 132 records are three pages of 50; page 1 shows "Page 1 of 3" and Next page, which keeps both
  // filters.
  it('F-6: shows the pager for more than one page, keeping the filters', async () => {
    await openList(['Warehouse'], page(records, 132), '/complementary-orders?status=PendingApproval&orderNumber=12');

    expect(main().getByText('Page 1 of 3')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe(
      '/complementary-orders?status=PendingApproval&orderNumber=12&page=2',
    );
  });

  // F-11, design 16.11: "List pattern, no create action (requests start on an order, 16.10)": every role that may open
  // the list (design 12.1: W, P, M) sees Refresh only.
  it.each<[Role[]]>([[['Warehouse']], [['Production']], [['Manager']], [['Warehouse', 'Production']]])(
    'F-11: %j users see the list with Refresh only',
    async (roles) => {
      await openList(roles, page(records));

      expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
      expect(rowTexts()).toHaveLength(3);
    },
  );

  // F-11, AC-36.2, design 12.1 and 12.10: a Seller may not open complementary orders (decision #147), so the screen is
  // "Not allowed" and no request for its data is sent.
  it('F-11: a Seller sees Not allowed and no list is requested', async () => {
    await signInAs(stubs, ['Seller']);
    openAt('/complementary-orders');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(listReads()).toEqual(new Set());
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, and no table; Try again reads again.
  it('F-2: a read with no answer shows the message and Try again, which reads again', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/complementary-orders');
    const user = userEvent.setup();

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(screen.queryByRole('table')).toBeNull();

    answerApi(page(records));
    await user.click(main().getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(rowTexts()).toHaveLength(3));
  });
});
