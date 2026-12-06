import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Production orders list (US-40: AC-40.1; US-41 entry; F-6, F-11; design 16.5, 12.6). The whole
// front end is drawn at /production-orders (router, frame, session, the real request function); the API is a stubbed
// fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** One row as the API sends it (design 5.7, the summary). A quantity with decimals arrives as exact text. */
function summary(number: number, status: string, ordered: number | string, produced: number | null, changedAt: string) {
  return {
    number,
    finishedProductId: 7,
    finishedProductName: 'Shredded cheese 1 kg bag',
    unit: 'Bag',
    orderedQuantity: ordered,
    status,
    createdAt: '2026-11-25T08:00:00Z',
    statusChangedAt: changedAt,
    producedQuantity: produced,
  };
}

/** Design 16.5 and the mockup: three orders, newest first as the API sends them. */
const orders = [
  summary(13, 'Created', 400, null, '2026-11-25T08:00:00Z'),
  summary(12, 'InProduction', 1000, null, '2026-11-25T10:02:00Z'),
  summary(11, 'Completed', 500, 1001, '2026-11-25T15:10:00Z'),
];

/** The API's page envelope (design 2.5). */
function page(rows: readonly object[], totalCount = rows.length) {
  return { items: rows, page: 1, pageSize: 50, totalCount };
}

/** Answers each `GET /production-orders?...` with `body`. Any other request fails the test. */
function answerApi(body: unknown) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/production-orders?')) {
      return answer(200, body);
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API, opens `address` and waits for the list's rows or its empty sentence. */
async function openList(roles: readonly Role[], body: unknown, address = '/production-orders') {
  await signInAs(stubs, roles);
  answerApi(body);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Production orders' });
  await waitFor(() => expect(view.container.querySelector('table, .lead-text')).not.toBeNull());
  return view;
}

/** The order list requests sent after the sign-in, as their addresses, without repeats (StrictMode reads twice). */
function listReads(): Set<string> {
  return new Set(
    fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith('/api/v1/production-orders')),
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

const main = () => within(screen.getByRole('main'));

describe('Production orders (US-40, design 16.5)', () => {
  // AC-40.1: "The list shows, per order: number, finished product, ordered quantity with unit, status, created time,
  // time of the latest status change and produced quantity." Design 16.5: columns Order ("Order #12", link), Finished
  // product, Ordered ("1,000 Bag"), Status (badge), Created, Status changed, Produced ("1,001 Bag", or "-"); `GET
  // /production-orders?page=...&pageSize=50` (F-6). The count line names the total (design 12.6).
  it('AC-40.1: lists each order with its number as a link, product, quantities, status and times', async () => {
    const view = await openList(['Warehouse'], page(orders, 3));

    expect(document.title).toBe(expectedTitle('Production orders'));
    expect(listReads()).toEqual(new Set(['/api/v1/production-orders?page=1&pageSize=50']));
    expect(view.container.querySelector('.list-meta')?.textContent).toBe('3 production orders');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Order',
      'Finished product',
      'Ordered',
      'Status',
      'Created',
      'Status changed',
      'Produced',
    ]);
    const created = formatLocalTime('2026-11-25T08:00:00Z');
    expect(rowTexts()).toEqual([
      ['Order #13', 'Shredded cheese 1 kg bag', '400 Bag', 'Created', created, created, '-none'],
      ['Order #12', 'Shredded cheese 1 kg bag', '1,000 Bag', 'InProduction', created, formatLocalTime('2026-11-25T10:02:00Z'), '-none'],
      ['Order #11', 'Shredded cheese 1 kg bag', '500 Bag', 'Completed', created, formatLocalTime('2026-11-25T15:10:00Z'), '1,001 Bag'],
    ]);
    expect(screen.getByRole('link', { name: 'Order #12' }).getAttribute('href')).toBe('/production-orders/12');
    // Design 17.6: each status on its tint.
    expect([...document.querySelectorAll('tbody .badge')].map((badge) => badge.className)).toEqual([
      'badge badge--waiting',
      'badge badge--active',
      'badge badge--done',
    ]);
    expect(screen.getByRole('table', { name: 'Production orders, 3 production orders' })).toBeTruthy();
  });

  // F-7: a quantity with decimals is printed from the API's exact text, at most 3 decimals and trailing zeros removed.
  it('AC-40.1, F-7: prints quantities with decimals exactly', async () => {
    await openList(['Production'], page([summary(9, 'Completed', '1000.500', null, '2026-11-25T08:00:00Z')]));

    expect(rowTexts()[0]?.[2]).toBe('1,000.5 Bag');
  });

  // AC-40.1: "It can be filtered by status (all, Created, InProduction, Completed, Cancelled)." Design 16.5: "Status"
  // as `status`; design 12.6: nothing is read until Apply filters, which shows page 1 with the filter in the address.
  it('AC-40.1: filters by status with Apply filters, into the address, from page 1', async () => {
    await openList(['Manager'], page(orders), '/production-orders?page=2');
    const user = userEvent.setup();
    const status = screen.getByLabelText<HTMLSelectElement>('Status');

    expect([...status.options].map((option) => option.textContent)).toEqual([
      'All statuses',
      'Created',
      'InProduction',
      'Completed',
      'Cancelled',
    ]);
    expect(status.getAttribute('name')).toBe('status');
    await user.selectOptions(status, 'InProduction');
    expect(listReads()).toEqual(new Set(['/api/v1/production-orders?page=2&pageSize=50']));

    await user.click(main().getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(currentAddress()).toBe('/production-orders?status=InProduction'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/production-orders?status=InProduction&page=1&pageSize=50'));
  });

  // Design 12.1: a status the list does not know (here in the wrong letter case) counts as not set, and is not sent.
  it('AC-40.1: reads only the status values it knows from the address', async () => {
    await openList(['Production'], page(orders), '/production-orders?status=created');

    expect(listReads()).toEqual(new Set(['/api/v1/production-orders?page=1&pageSize=50']));
    expect(screen.getByLabelText<HTMLSelectElement>('Status').value).toBe('');
  });

  // Design 16.5, 18.4: 'Empty: "No production orders yet." (a Manager also sees "Create one with New production
  // order."); filtered, "No production orders match these filters."'
  it.each<[Role, string]>([
    ['Manager', 'No production orders yet. Create one with New production order.'],
    ['Warehouse', 'No production orders yet.'],
    ['Production', 'No production orders yet.'],
  ])('AC-40.1: with no orders, a %s user reads "%s"', async (role, sentence) => {
    await openList([role], page([]));

    expect(main().getByText(sentence)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC-40.1: with a filter set and no match, says "No production orders match these filters."', async () => {
    await openList(['Manager'], page([]), '/production-orders?status=Cancelled');

    expect(main().getByText('No production orders match these filters.')).toBeTruthy();
  });

  // AC-41.1, F-11, design 16.5: "New production order" (primary, Manager only), before Refresh, opens /production-
  // orders/new. Warehouse and Production users may not create orders (PRD 4.2), so they see Refresh only.
  it.each<[Role[], string[]]>([
    [['Manager'], ['New production order btn btn--primary', 'Refresh btn btn--secondary']],
    [['Warehouse'], ['Refresh btn btn--secondary']],
    [['Production'], ['Refresh btn btn--secondary']],
    [['Warehouse', 'Production'], ['Refresh btn btn--secondary']],
  ])('AC-41.1, F-11: %j users see %j', async (roles, expected) => {
    await openList(roles, page(orders));

    expect(titleRowActions()).toEqual(expected);
    expect(main().queryByRole('link', { name: 'New production order' })?.getAttribute('href') ?? null).toBe(
      roles.includes('Manager') ? '/production-orders/new' : null,
    );
  });

  // F-6, design 12.6: 132 orders are three pages of 50; page 1 shows "Page 1 of 3" and Next page, which keeps the filter.
  it('F-6: shows the pager for more than one page, keeping the filter', async () => {
    await openList(['Warehouse'], page(orders, 132), '/production-orders?status=Completed');

    expect(main().getByText('Page 1 of 3')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/production-orders?status=Completed&page=2');
    expect(main().queryByRole('link', { name: 'Previous page' })).toBeNull();
  });
});
