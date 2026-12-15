import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '../../api/customers';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { offeredCustomerActions } from './CustomerScreen';

// Component tests of the Customer detail (US-50: AC-50.1, AC-50.3 entry, AC-50.4, AC-50.5, AC-50.6; AC-37.3, AC-37.4;
// F-5, F-11, F-12; design 16.19, 12.5, 12.11). The whole front end is drawn at /customers/4 (router, frame, session,
// the real request function); the API is a stubbed fetch, never a real network. The browser's modal dialog is the test
// stand-in of src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** Design 5.11's example, Deli Norte (#4), active, with notes on two lines. */
const deliNorte: Customer = {
  id: 4,
  name: 'Deli Norte',
  notes: 'Deliveries before 10:00,\nask for the kitchen.',
  isActive: true,
  createdAt: '2026-12-01T08:30:00Z',
  createdBy: { id: 'e41a0000-0000-0000-0000-000000000001', email: 'sofia.vidal@example.com' },
};

/** The same customer, deactivated. */
const inactiveDeliNorte: Customer = { ...deliNorte, isActive: false };

/** AC-50.5, AC-29.5: the API's refusal for a customer with sales orders. */
const hasSalesOrdersText = 'Deli Norte has sales orders and cannot be deleted. Deactivate it instead.';

/** A refusal as the API writes it (design 6). */
function refusal(status: number, code: string, detail: string): Response {
  return answer(status, { status, code, detail });
}

/**
 * What the stubbed API answers: the customer read, each change (deactivate, reactivate, delete) in turn, and the
 * Customers list that opens after a delete.
 */
interface Answers {
  readonly read: Customer | (() => Response);
  readonly changes?: (() => Response)[];
  readonly list?: readonly Customer[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const changeAnswers = [...(answers.changes ?? [])];
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/customers\/\d+$/.test(address)) {
      return typeof answers.read === 'function' ? answers.read() : answer(200, answers.read);
    }
    if (method === 'GET' && address.startsWith('/api/v1/customers?')) {
      const items = answers.list ?? [];
      return answer(200, { items, page: 1, pageSize: 50, totalCount: items.length });
    }
    const next = method !== 'GET' && address.startsWith('/api/v1/customers/') ? changeAnswers.shift() : undefined;
    if (next !== undefined) {
      return next();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API and opens `address`, waiting for the h1 `heading`. */
async function openCustomer(
  roles: readonly Role[],
  answers: Answers,
  heading: string | RegExp = 'Deli Norte (#4) Active',
  address = '/customers/4',
) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: heading });
  return view;
}

/** The customer requests that changed something, as "METHOD address body" (the sign-in's POST is not one). */
function changes(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/customers') && (init?.method ?? 'GET') !== 'GET')
    .map(([input, init]) => `${init?.method} ${String(input)} ${String(init?.body)}`);
}

/** The error message area's lines, in order (design 12.4), inside `scope`. */
function areaLines(scope: ParentNode): (string | null)[] {
  return [...scope.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

/** The Customer panel's facts, as "term: value" (design 16.19). */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

/** The title row's actions, as "text class", in order. */
function actionButtons(): string[] {
  const actions = screen.getByRole('main').querySelector('.page-head .actions');
  return [...(actions?.children ?? [])].map((e) => `${e.textContent} ${e.className}`);
}

const main = () => within(screen.getByRole('main'));
const dialog = () => screen.getByRole('dialog');

describe('Customer (US-50, design 16.19)', () => {
  // AC-50.1: "The detail adds the notes, shown as text with their line breaks kept." Design 16.19: back link "Back to
  // customers", title "Deli Norte (#4)" with its Active badge (also the document title, design 12.2), the facts Notes,
  // Created by and Created.
  it('AC-50.1: shows the customer with its badge, notes with line breaks kept, creator and time', async () => {
    await openCustomer(['Warehouse'], { read: deliNorte });

    await waitFor(() => expect(document.title).toBe(expectedTitle('Deli Norte (#4)')));
    expect(main().getByRole('link', { name: 'Back to customers' }).getAttribute('href')).toBe('/customers');
    expect(main().getByText('Active', { selector: 'h1 .badge' }).className).toBe('badge badge--done');
    expect(main().getByRole('heading', { level: 2, name: 'Customer' })).toBeTruthy();
    expect(facts()).toEqual([
      'Notes: Deliveries before 10:00,ask for the kitchen.',
      'Created by: sofia.vidal@example.com',
      `Created: ${formatLocalTime(deliNorte.createdAt)}`,
    ]);
    // Design 12.8: notes keep their line breaks, drawn as one `<br>`, and take the panel's full width.
    expect(document.querySelectorAll('.facts .wide dd br')).toHaveLength(1);
    expect(document.querySelector('.facts .wide dt')?.textContent).toBe('Notes');
  });

  // Design 16.19, 18.4: notes that are `null` show "No notes.". AC-37.3: a direction character in the name shows as its
  // marker in the title and the tab. F-10: a deactivated customer carries " (inactive)" after its id, and its badge
  // says Inactive.
  it('AC-50.1, AC-37.3: shows "No notes.", the marker of a direction character and an inactive customer', async () => {
    const disguised: Customer = { ...inactiveDeliNorte, id: 5, name: `Deli${rightToLeftOverride}etron`, notes: null };
    await openCustomer(['Seller'], { read: disguised }, 'Deli[U+202E]etron (#5) (inactive) Inactive', '/customers/5');

    expect(facts()[0]).toBe('Notes: No notes.');
    expect(main().getByText('Inactive', { selector: 'h1 .badge' }).className).toBe('badge badge--ended');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Deli[U+202E]etron (#5) (inactive)')));
  });

  // AC-50.3, AC-50.4, AC-50.5, F-11: Seller and Manager users see Edit customer, Deactivate customer (active) and
  // Delete customer, all secondary (design 16.19), with Refresh last (design 19). A user with several roles gets what
  // any of them allows (design 12.10). AC-50.6: "Warehouse users see no Add, Edit, Deactivate, Reactivate or Delete
  // control."
  it.each<[readonly Role[], boolean]>([
    [['Seller'], true],
    [['Manager'], true],
    [['Warehouse', 'Seller'], true],
    [['Warehouse'], false],
  ])('AC-50.3 to AC-50.6, F-11: a %s user on an active customer sees the changes: %s', async (roles, shown) => {
    await openCustomer(roles, { read: deliNorte });

    expect(actionButtons()).toEqual(
      shown
        ? [
            'Edit customer btn btn--secondary',
            'Deactivate customer btn btn--secondary',
            'Delete customer btn btn--secondary',
            'Refresh btn btn--secondary',
          ]
        : ['Refresh btn btn--secondary'],
    );
    if (shown) {
      expect(main().getByRole('link', { name: 'Edit customer' }).getAttribute('href')).toBe('/customers/4/edit');
    }
    expect(main().queryByRole('button', { name: 'Reactivate customer' })).toBeNull();
  });

  // AC-50.4, F-11: an inactive customer offers Reactivate customer in Deactivate's place; Warehouse still sees none.
  it.each<[Role, boolean]>([
    ['Seller', true],
    ['Manager', true],
    ['Warehouse', false],
  ])('AC-50.4, AC-50.6: a %s user on an inactive customer sees Reactivate: %s', async (role, shown) => {
    await openCustomer([role], { read: inactiveDeliNorte }, 'Deli Norte (#4) (inactive) Inactive');

    expect(actionButtons()).toEqual(
      shown
        ? [
            'Edit customer btn btn--secondary',
            'Reactivate customer btn btn--secondary',
            'Delete customer btn btn--secondary',
            'Refresh btn btn--secondary',
          ]
        : ['Refresh btn btn--secondary'],
    );
  });

  // F-11 for every role, as a pure function: Production cannot open the detail at all (the route table), but if it
  // could, it would get nothing either.
  it('F-11: offers the changes to Seller and Manager only, for every role', () => {
    const none = { edit: false, dialogs: [] };
    const all = { edit: true, dialogs: ['deactivate', 'delete'] };
    expect(offeredCustomerActions(deliNorte, ['Warehouse'])).toEqual(none);
    expect(offeredCustomerActions(deliNorte, ['Production'])).toEqual(none);
    expect(offeredCustomerActions(deliNorte, ['Seller'])).toEqual(all);
    expect(offeredCustomerActions(deliNorte, ['Manager'])).toEqual(all);
    expect(offeredCustomerActions(deliNorte, ['Production', 'Warehouse'])).toEqual(none);
    expect(offeredCustomerActions(inactiveDeliNorte, ['Manager'])).toEqual({ edit: true, dialogs: ['reactivate', 'delete'] });
  });

  // Design 12.1, 16.33: a Production user cannot open a customer, and nothing is requested for it.
  it('F-11: a Production user gets Not allowed and the customer is not requested', async () => {
    await signInAs(stubs, ['Production']);
    answerApi({ read: deliNorte });
    openAt('/customers/4');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(fetchStub.mock.calls.filter(([input]) => String(input).startsWith('/api/v1/customers'))).toEqual([]);
  });

  // AC-50.4: "Seller and Manager users see Deactivate on an active customer ..., with the F-5 dialog." Design 16.19,
  // 18.6: title "Deactivate customer Deli Norte (#4)?", the body, "Go back" (focused) and the red "Deactivate
  // customer". Go back sends nothing (F-5). Confirmed: `POST /customers/4/deactivate`, no body; the detail shows the
  // answer (F-4), now Inactive with Reactivate customer, and the banner "Customer Deli Norte (#4) is now Inactive.".
  it('AC-50.4: deactivates after the dialog and shows the customer as Inactive with the banner', async () => {
    await openCustomer(['Seller'], { read: deliNorte, changes: [() => answer(200, inactiveDeliNorte)] });
    const user = userEvent.setup();
    const deactivate = main().getByRole('button', { name: 'Deactivate customer' });

    await user.click(deactivate);
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Deactivate customer Deli Norte (#4)?');
    expect(
      within(dialog()).getByText(
        'New sales orders cannot name it. Its Created sales orders can still be shipped or cancelled. You can reactivate it later.',
      ),
    ).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(within(dialog()).getByRole('button', { name: 'Deactivate customer' }).className).toBe('btn btn--danger');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);

    await user.click(deactivate);
    await user.click(within(dialog()).getByRole('button', { name: 'Deactivate customer' }));

    await waitFor(() => expect(bannerText()).toBe('Customer Deli Norte (#4) is now Inactive.'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual(['POST /api/v1/customers/4/deactivate undefined']);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Deli Norte (#4) (inactive) Inactive');
    expect(main().getByRole('button', { name: 'Reactivate customer' })).toBeTruthy();
    expect(main().queryByRole('button', { name: 'Deactivate customer' })).toBeNull();
  });

  // AC-50.4: "... and Reactivate on an inactive one, each with the F-5 dialog." Design 16.19, 18.6: title "Reactivate
  // customer Deli Norte (#4) (inactive)?" (F-10 in dialogs), the body, and the green "Reactivate customer". Banner
  // "Customer Deli Norte (#4) is now Active.".
  it('AC-50.4: reactivates after the dialog and shows the customer as Active with the banner', async () => {
    await openCustomer(['Manager'], { read: inactiveDeliNorte, changes: [() => answer(200, deliNorte)] }, /Inactive$/);
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Reactivate customer' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Reactivate customer Deli Norte (#4) (inactive)?',
    );
    expect(within(dialog()).getByText('It can be chosen for new sales orders again. You can deactivate it later.')).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Reactivate customer' }).className).toBe('btn btn--primary');
    await user.click(within(dialog()).getByRole('button', { name: 'Reactivate customer' }));

    await waitFor(() => expect(bannerText()).toBe('Customer Deli Norte (#4) is now Active.'));
    expect(changes()).toEqual(['POST /api/v1/customers/4/reactivate undefined']);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Deli Norte (#4) Active');
    expect(main().getByRole('button', { name: 'Deactivate customer' })).toBeTruthy();
  });

  // AC-50.5: "Seller and Manager users see Delete, with the F-5 dialog. On success the list no longer shows the
  // customer." Design 16.19: title "Delete customer Deli Norte (#4)?", the body, the red "Delete customer"; success
  // (204): Customers opens with its history entry replaced and "Deleted customer Deli Norte (#4).".
  it('AC-50.5: deletes after the dialog; Customers opens without it, with the banner', async () => {
    await openCustomer(['Seller'], {
      read: deliNorte,
      changes: [() => new Response(null, { status: 204 })],
      list: [{ ...deliNorte, id: 7, name: 'Cafe Sur' }],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Delete customer' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Delete customer Deli Norte (#4)?');
    expect(
      within(dialog()).getByText('This cannot be undone. A customer with sales orders cannot be deleted; deactivate it instead.'),
    ).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Delete customer' }).className).toBe('btn btn--danger');

    const historyLength = window.history.length;
    await user.click(within(dialog()).getByRole('button', { name: 'Delete customer' }));

    await screen.findByRole('heading', { level: 1, name: 'Customers' });
    expect(changes()).toEqual(['DELETE /api/v1/customers/4 undefined']);
    expect(currentAddress()).toBe('/customers');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Deleted customer Deli Norte (#4).'));
    expect(screen.queryByRole('link', { name: 'Deli Norte (#4)' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Cafe Sur (#7)' })).toBeTruthy();
  });

  // AC-50.5: 'A customer with sales orders is refused with "Deli Norte has sales orders and cannot be deleted.
  // Deactivate it instead."' Design 12.5: the refusal shows in the dialog, which stays open; on Go back it is copied to
  // the screen, and the customer stays.
  it('AC-50.5: shows the sales orders refusal in the dialog, copies it to the screen on Go back, and the customer stays', async () => {
    const view = await openCustomer(['Manager'], {
      read: deliNorte,
      changes: [() => refusal(409, 'customer-has-sales-orders', hasSalesOrdersText)],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Delete customer' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Delete customer' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', hasSalesOrdersText]));
    expect(currentAddress()).toBe('/customers/4');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', hasSalesOrdersText]);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Deli Norte (#4) Active');
    expect(changes()).toEqual(['DELETE /api/v1/customers/4 undefined']);
  });

  // Design 12.4: "404 on an action (for example a customer deleted by someone else) is a refusal in the message area."
  // AC-50.6, F-1: shown in the dialog with the API's words; the detail keeps showing the customer as last read.
  it('AC-50.6: a deactivate refused with 404 is shown in the dialog as a refusal', async () => {
    await openCustomer(['Seller'], { read: deliNorte, changes: [() => refusal(404, 'not-found', 'Customer 4 not found.')] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Deactivate customer' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Deactivate customer' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', 'Customer 4 not found.']));
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Deli Norte (#4) Active');
  });

  // F-12, design 16.19 and 16.34: 'Not found: "Customer 3 not found." with "See all customers"', titled "Customer not
  // found".
  it('F-12: shows "Customer not found" with the API message and a link to every customer', async () => {
    await openCustomer(
      ['Warehouse'],
      { read: () => refusal(404, 'not-found', 'Customer 3 not found.') },
      'Customer not found',
      '/customers/3',
    );

    expect(screen.getByText('Customer 3 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all customers' }).getAttribute('href')).toBe('/customers');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Customer not found')));
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, no customer
  // and no actions.
  it('F-2: a read with no answer shows the message and Try again, and no customer', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/customers/4');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Customer (#4)');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelector('.facts')).toBeNull();
    expect(actionButtons()).toEqual(['Refresh btn btn--secondary']);
  });
});
