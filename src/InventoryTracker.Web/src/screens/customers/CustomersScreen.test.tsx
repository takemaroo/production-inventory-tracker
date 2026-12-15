import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '../../api/customers';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Customers list (US-50: AC-50.1, AC-50.2 entry, AC-50.6; AC-37.4; F-6, F-11; design 16.18,
// 12.6, 18.4). The whole front end is drawn at /customers (router, frame, session, the real request function); the API
// is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** Design 5.11's person: who created the customers. */
const sofia = { id: 'e41a0000-0000-0000-0000-000000000001', email: 'sofia.vidal@example.com' };

/** Design 5.11's example, Deli Norte (#4), active. */
const deliNorte: Customer = {
  id: 4,
  name: 'Deli Norte',
  notes: 'Deliveries before 10:00, ask for the kitchen.',
  isActive: true,
  createdAt: '2026-12-01T08:30:00Z',
  createdBy: sofia,
};

/**
 * AC-37.4's look-alike: "Deli Norte" with a Cyrillic small letter o (U+043E) in place of the second Latin "o", built
 * from its code point so the test file itself holds only plain letters.
 */
const lookAlikeName = `Deli N${String.fromCodePoint(0x043e)}rte`;
const lookAlike: Customer = { ...deliNorte, id: 9, name: lookAlikeName, notes: null, createdAt: '2026-12-02T10:00:00Z' };

/** Design 12.8's example of a deactivated customer, Cafe Sur (#7). */
const cafeSur: Customer = { ...deliNorte, id: 7, name: 'Cafe Sur', notes: null, isActive: false };

/** Answers every `GET /customers?...` with these customers as one page; any other request fails. */
function answerList(customers: readonly Customer[], totalCount = customers.length) {
  fetchStub.mockImplementation(async (input) => {
    const address = String(input);
    if (address.startsWith('/api/v1/customers?')) {
      return answer(200, { items: customers, page: 1, pageSize: 50, totalCount });
    }
    throw new Error(`Unexpected request ${address}`);
  });
}

/** Signs in with `roles`, answers the list, opens `address` and waits for the title. */
async function openList(roles: readonly Role[], customers: readonly Customer[], address = '/customers') {
  await signInAs(stubs, roles);
  answerList(customers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Customers' });
  return view;
}

/** The customer list reads sent, as addresses. StrictMode may send the first one twice, so tests use a set. */
function listReads(): Set<string> {
  return new Set(
    fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith('/api/v1/customers')),
  );
}

/** The table's cells, row by row, the heading row first. */
function cells(): (string | null)[][] {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

const main = () => within(screen.getByRole('main'));

describe('Customers (US-50, design 16.18)', () => {
  // AC-50.1: "The Customers list (Warehouse, Manager, Seller) shows, per customer: name with id (F-10), 'Active' or
  // 'Inactive' in words, created by and created time." Design 16.18: columns Customer (a link), Status (a badge),
  // Created by, Created; the count line; `GET /customers?page=1&pageSize=50`, every customer to start (row 87).
  it('AC-50.1: lists each customer with its name and id, status in words, creator and time', async () => {
    await openList(['Seller'], [lookAlike, cafeSur, deliNorte]);
    await screen.findByRole('table');

    expect(document.title).toBe(expectedTitle('Customers'));
    expect(listReads()).toEqual(new Set(['/api/v1/customers?page=1&pageSize=50']));
    expect(main().getByText('3 customers')).toBeTruthy();
    expect(cells()).toEqual([
      ['Customer', 'Status', 'Created by', 'Created'],
      [`${lookAlikeName} (#9)`, 'Active', 'sofia.vidal@example.com', formatLocalTime(lookAlike.createdAt)],
      // F-10, design 12.8: a deactivated customer carries " (inactive)" after its id.
      ['Cafe Sur (#7) (inactive)', 'Inactive', 'sofia.vidal@example.com', formatLocalTime(cafeSur.createdAt)],
      ['Deli Norte (#4)', 'Active', 'sofia.vidal@example.com', formatLocalTime(deliNorte.createdAt)],
    ]);
    // Design 17.6: the status is a badge with the design's tint.
    expect(main().getByText('Inactive', { selector: '.badge' }).className).toBe('badge badge--ended');
    expect(main().getAllByText('Active', { selector: '.badge' })[0]?.className).toBe('badge badge--done');
    expect(main().getByRole('link', { name: 'Deli Norte (#4)' }).getAttribute('href')).toBe('/customers/4');
    // Design 16.18 has no Notes column: notes are read on the detail only.
    expect(screen.queryByText(deliNorte.notes ?? '')).toBeNull();
  });

  // AC-37.4: "Customers and items are shown with their ids as F-10 says. Example: customers 'Deli Norte' (#4) and
  // 'Deli Norte' with a Cyrillic 'o' (#9) ..." (U+043E in the PRD). Both rows show their own id, whole, after the name,
  // so they can be told apart, and each links to its own record.
  it('AC-37.4: shows two look-alike customers each with its own id', async () => {
    await openList(['Warehouse'], [lookAlike, deliNorte]);

    const latin = await main().findByRole('link', { name: 'Deli Norte (#4)' });
    const cyrillic = main().getByRole('link', { name: `${lookAlikeName} (#9)` });
    expect(latin.getAttribute('href')).toBe('/customers/4');
    expect(cyrillic.getAttribute('href')).toBe('/customers/9');
    // Design 12.8: the id sits in its own `num` element after the isolated name, so it never wraps apart or is cut.
    expect(latin.querySelector('bdi')?.textContent).toBe('Deli Norte');
    expect(latin.querySelector('.num')?.textContent).toBe('(#4)');
    expect(cyrillic.querySelector('.num')?.textContent).toBe('(#9)');
  });

  // AC-50.1: "It can be filtered by active, inactive or all (all to start with)." Design 16.18: "Status" (All customers,
  // Active, Inactive) as `isActive`; design 12.6: applied with Apply filters, into the address, page 1.
  it('AC-50.1: filters by status with Apply filters, in the address and the request', async () => {
    await openList(['Manager'], [deliNorte]);
    const user = userEvent.setup();
    const status = main().getByRole<HTMLSelectElement>('combobox', { name: 'Status' });

    expect([...status.options].map((option) => option.text)).toEqual(['All customers', 'Active', 'Inactive']);
    expect(status.value).toBe('');

    await user.selectOptions(status, 'Inactive');
    // Decision #201: nothing is requested until Apply filters.
    expect(listReads()).toEqual(new Set(['/api/v1/customers?page=1&pageSize=50']));
    await user.click(main().getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(currentAddress()).toBe('/customers?isActive=false'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/customers?isActive=false&page=1&pageSize=50'));

    await user.selectOptions(status, 'Active');
    await user.click(main().getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(currentAddress()).toBe('/customers?isActive=true'));
    await waitFor(() => expect(listReads()).toContain('/api/v1/customers?isActive=true&page=1&pageSize=50'));
  });

  // Design 12.1: the list reads only the values it knows. "isActive=yes" is not one, so it is All customers, and the
  // API is asked for every customer.
  it('design 12.1: an unknown status in the address is treated as not set', async () => {
    await openList(['Seller'], [deliNorte], '/customers?isActive=yes');
    await screen.findByRole('table');

    expect(main().getByRole<HTMLSelectElement>('combobox', { name: 'Status' }).value).toBe('');
    expect(listReads()).toEqual(new Set(['/api/v1/customers?page=1&pageSize=50']));
  });

  // AC-50.2, F-11: Seller and Manager users see Add customer (primary, before Refresh); a user with several roles gets
  // it when any of them allows it (design 12.10). AC-50.6: "Warehouse users see no Add ... control."
  it.each<[readonly Role[], boolean]>([
    [['Seller'], true],
    [['Manager'], true],
    [['Warehouse', 'Seller'], true],
    [['Warehouse'], false],
  ])('AC-50.2, AC-50.6: a %s user sees Add customer: %s', async (roles, shown) => {
    await openList(roles, [deliNorte]);
    await screen.findByRole('table');

    const actions = screen.getByRole('main').querySelector('.page-head .actions');
    const expected = shown ? ['Add customer btn btn--primary', 'Refresh btn btn--secondary'] : ['Refresh btn btn--secondary'];
    expect([...(actions?.children ?? [])].map((e) => `${e.textContent} ${e.className}`)).toEqual(expected);
    if (shown) {
      expect(main().getByRole('link', { name: 'Add customer' }).getAttribute('href')).toBe('/customers/new');
    }
  });

  // Design 12.1, 16.33 (F-11): Production users cannot open Customers at all, and nothing is requested for it.
  it('F-11: a Production user gets Not allowed and no customer is requested', async () => {
    await signInAs(stubs, ['Production']);
    answerList([deliNorte]);
    openAt('/customers');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(listReads()).toEqual(new Set());
  });

  // Design 16.18, 18.4: "No customers yet." (Manager and Seller also see "Add the first one with Add customer.").
  it.each<[Role, string]>([
    ['Manager', 'No customers yet. Add the first one with Add customer.'],
    ['Seller', 'No customers yet. Add the first one with Add customer.'],
    ['Warehouse', 'No customers yet.'],
  ])('design 16.18: with no customers, a %s user reads "%s"', async (role, sentence) => {
    await openList([role], []);

    expect((await main().findByText(sentence)).tagName).toBe('P');
    expect(screen.queryByRole('table')).toBeNull();
  });

  // Design 16.18, 18.4: with a filter set and nothing found, "No customers match these filters.".
  it('design 16.18: with a filter set and no customer, says none match', async () => {
    await openList(['Seller'], [], '/customers?isActive=false');

    expect(await main().findByText('No customers match these filters.')).toBeTruthy();
  });

  // F-6, design 12.6: 50 rows to a page; with more, the pager offers the next page, keeping the filter.
  it('F-6: shows the pager with the filter kept in the next page link', async () => {
    await signInAs(stubs, ['Seller']);
    answerList([deliNorte], 51);
    openAt('/customers?isActive=true');

    expect(await main().findByText('Page 1 of 2')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/customers?isActive=true&page=2');
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, and no table.
  it('F-2: a list read with no answer shows the message and Try again', async () => {
    await signInAs(stubs, ['Seller']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/customers');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
