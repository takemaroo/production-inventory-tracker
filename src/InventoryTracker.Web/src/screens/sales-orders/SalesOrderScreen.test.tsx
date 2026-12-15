import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { offeredSalesOrderActions } from './SalesOrderScreen';

// Component tests of the Sales order detail (US-51: AC-51.2, AC-51.3; US-54: AC-54.1, AC-54.2; F-11, F-12, F-14;
// design 16.23, 12.5, 12.11). The whole front end is drawn at /sales-orders/2 (router, frame, session, the real request
// function); the API is a stubbed fetch, never a real network. The browser's modal dialog is the test stand-in of
// src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/** A decimal exactly as the API writes it ("500.000"), so the screen receives what the API really sends. */
const exact = (text: string) => JSON.rawJSON(text);

const sofia = { id: 'e41a', email: 'sofia.vidal@example.com' };
const jorge = { id: '8b1c', email: 'jorge.ibarra@example.com' };

const createdEntry = { status: 'Created', at: '2026-12-01T09:00:00Z', by: sofia, note: null };

/**
 * Design 5.12's detail: sales order #2 for Cafe Sur (#7), Created, with two lines in the order they were entered (a
 * finished product, then a raw material: any item can be sold, AC-24.8).
 */
const createdOrder = {
  number: 2,
  customer: { id: 7, name: 'Cafe Sur', isActive: true },
  customerReference: 'PO-2291',
  status: 'Created',
  createdAt: '2026-12-01T09:00:00Z',
  createdBy: sofia,
  shipmentNote: null,
  cancellationReason: null,
  lines: [
    { itemId: 7, itemName: 'Shredded cheese 1 kg bag', itemType: 'FinishedProduct', unit: 'Bag', quantity: exact('500.000') },
    { itemId: 3, itemName: 'Cheese', itemType: 'RawMaterial', unit: 'kg', quantity: exact('1015.500') },
  ],
  history: [createdEntry],
};

/** Design 5.12: the same order shipped by Jorge with a note, its customer deactivated since (AC-26.13, AC-29.3). */
const shippedOrder = {
  ...createdOrder,
  customer: { id: 7, name: 'Cafe Sur', isActive: false },
  customerReference: null,
  status: 'Shipped',
  shipmentNote: 'Delivery note 8812',
  history: [createdEntry, { status: 'Shipped', at: '2026-12-02T09:15:00Z', by: jorge, note: 'Delivery note 8812' }],
};

/** The same order cancelled by Sofia with a two-line reason (AC-27.1). */
function cancelledOrder(reason = 'Customer changed\nthe order to 400 bags') {
  return {
    ...createdOrder,
    status: 'Cancelled',
    cancellationReason: reason,
    history: [createdEntry, { status: 'Cancelled', at: '2026-12-01T10:00:00Z', by: sofia, note: reason }],
  };
}

/** A refusal as the API writes it (design 6), with field messages when given. */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What the stubbed API answers: each read in turn (the last one repeats), and each cancel in turn. */
interface Answers {
  readonly reads: readonly (object | (() => Response))[];
  readonly cancels?: (() => Response)[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const reads = [...answers.reads];
  const cancels = [...(answers.cancels ?? [])];
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/sales-orders\/\d+$/.test(address)) {
      const next = reads.length > 1 ? reads.shift() : reads[0];
      return typeof next === 'function' ? next() : answer(200, next);
    }
    const cancel = method === 'POST' && /^\/api\/v1\/sales-orders\/\d+\/cancel$/.test(address) ? cancels.shift() : undefined;
    if (cancel !== undefined) {
      return cancel();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API and opens the sales order, waiting for its facts (or the failure). */
async function openOrder(roles: readonly Role[], answers: Answers, address = '/sales-orders/2') {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await waitFor(() => expect(view.container.querySelector('.facts, .msg--error, .lead-text')).not.toBeNull());
  return view;
}

/** The sales order requests that changed something, as "METHOD address body" (the sign-in's POST is not one). */
function changes(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/sales-orders') && (init?.method ?? 'GET') !== 'GET')
    .map(([input, init]) => `${init?.method} ${String(input)} ${String(init?.body)}`);
}

/** The facts panel, as "term: value" (design 16.23). The hidden "none" behind each "-" is part of the text. */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

/** The title row's controls after the title, as "text class" (design 16.23, 19: primary, secondary, Refresh). */
function titleRowActions(): string[] {
  const actions = screen.getByRole('main').querySelector('.page-head .actions');
  return [...(actions?.children ?? [])].map((control) => `${control.textContent} ${control.className}`);
}

/** The cells of the table captioned `caption`, row by row, the heading row first. */
function tableCells(caption: string): (string | null)[][] {
  const table = screen.getByRole('table', { name: caption });
  return within(table)
    .getAllByRole('row')
    .map((tableRow) => [...tableRow.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

/** The error message area's lines, in order (design 12.4), inside `scope`. */
function areaLines(scope: ParentNode): (string | null)[] {
  return [...scope.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The confirmation banner's sentence (design 18.5); null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

const main = () => within(screen.getByRole('main'));
const dialog = () => screen.getByRole('dialog');
const title = () => main().getByRole('heading', { level: 1 }).textContent;

describe('Sales order, facts, lines and history (US-51, design 16.23)', () => {
  // AC-51.2: "The detail shows every value of AC-25.2: number, customer with id and active status, customer reference,
  // status, shipment note, cancellation reason, per line the item, item type, unit and quantity in the order entered,
  // and the history (status, time, user's email, note)." Design 16.23: back link, title "Sales order #2" and badge;
  // facts Customer ("Cafe Sur (#7)", a link to the customer), Customer reference, Created (time and email), Shipped
  // ("-" until shipped), Shipment note, Cancellation reason; Lines: Item, Type, Unit, Quantity ("500 Bag").
  it('AC-51.2: shows a Created sales order with its facts, lines in the order entered, and history', async () => {
    await openOrder(['Warehouse'], { reads: [createdOrder] });

    expect(title()).toBe('Sales order #2 Created');
    expect(document.title).toBe(expectedTitle('Sales order #2'));
    expect(main().getByRole('link', { name: 'Back to sales orders' }).getAttribute('href')).toBe('/sales-orders');
    expect(main().getByRole('heading', { level: 2, name: 'Sales order' })).toBeTruthy();
    const created = formatLocalTime('2026-12-01T09:00:00Z');
    expect(facts()).toEqual([
      'Customer: Cafe Sur (#7)',
      'Customer reference: PO-2291',
      `Created: ${created} by ${sofia.email}`,
      'Shipped: -none',
      'Shipment note: -none',
      'Cancellation reason: -none',
    ]);
    expect(main().getByRole('link', { name: 'Cafe Sur (#7)' }).getAttribute('href')).toBe('/customers/7');
    expect(tableCells('Lines of sales order #2')).toEqual([
      ['Item', 'Type', 'Unit', 'Quantity'],
      ['Shredded cheese 1 kg bag', 'Finished product', 'Bag', '500 Bag'],
      ['Cheese', 'Raw material', 'kg', '1,015.5 kg'],
    ]);
    expect(tableCells('History of sales order #2')).toEqual([
      ['Status', 'Time', 'By', 'Note'],
      ['Created', created, sofia.email, '-none'],
    ]);
  });

  // AC-51.2, AC-53.1's result on the detail: a Shipped order shows who shipped it and when (the Shipped history entry,
  // design 5.12) and the shipment note. F-10, AC-29.3: a customer deactivated since shows " (inactive)" after its id.
  it('AC-51.2: a Shipped order shows who shipped it, when, the note, and its customer marked inactive', async () => {
    await openOrder(['Seller'], { reads: [shippedOrder] });

    const shipped = formatLocalTime('2026-12-02T09:15:00Z');
    expect(title()).toBe('Sales order #2 Shipped');
    expect(facts()).toEqual([
      'Customer: Cafe Sur (#7) (inactive)',
      'Customer reference: -none',
      `Created: ${formatLocalTime('2026-12-01T09:00:00Z')} by ${sofia.email}`,
      `Shipped: ${shipped} by ${jorge.email}`,
      'Shipment note: Delivery note 8812',
      'Cancellation reason: -none',
    ]);
    expect(tableCells('History of sales order #2').at(-1)).toEqual(['Shipped', shipped, jorge.email, 'Delivery note 8812']);
  });

  // AC-51.2, AC-54.1: a Cancelled order shows its cancellation reason, with its line breaks (design 12.8), full width.
  it('AC-51.2: a Cancelled order shows its cancellation reason with its line breaks', async () => {
    await openOrder(['Manager'], { reads: [cancelledOrder()] });

    expect(facts().at(-1)).toBe('Cancellation reason: Customer changedthe order to 400 bags');
    expect(document.querySelector('.facts .wide:last-child dd br')).not.toBeNull();
    expect(facts()[3]).toBe('Shipped: -none');
  });

  // AC-51.3, F-12, design 16.23 and 16.34: '"Sales order #99 not found." with "See all sales orders"', titled "Sales
  // order not found".
  it('AC-51.3: an unknown number shows "Sales order not found" with the API message and a link to the list', async () => {
    await openOrder(['Seller'], { reads: [() => refusal(404, 'not-found', 'Sales order #99 not found.')] }, '/sales-orders/99');

    expect(title()).toBe('Sales order not found');
    expect(main().getByText('Sales order #99 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all sales orders' }).getAttribute('href')).toBe('/sales-orders');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Sales order not found')));
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, and no
  // order: no facts, no tables and no actions.
  it('F-2: a read with no answer shows the message and Try again, and no order', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/sales-orders/2');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(title()).toBe('Sales order #2');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelector('.facts, table')).toBeNull();
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });

  // F-14, design 12.6: Refresh reads the sales order again and shows it as it is now (here shipped by someone else
  // meanwhile), with the actions of its new status (none).
  it('F-14: Refresh shows the sales order as it is now', async () => {
    await openOrder(['Manager'], { reads: [createdOrder] });
    const user = userEvent.setup();
    expect(titleRowActions()[0]).toBe('Ship btn btn--primary');
    // From now on the API answers with the order shipped. (Not queued behind the first answer: StrictMode reads twice
    // when the screen opens, which would use up a queued answer.)
    answerApi({ reads: [shippedOrder] });

    await user.click(main().getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(title()).toBe('Sales order #2 Shipped'));
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });
});

/** Each status as the API sends it (design 5.12). */
const ordersByStatus = { Created: createdOrder, Shipped: shippedOrder, Cancelled: cancelledOrder() } as const;

describe('Sales order actions (F-11, AC-51.3)', () => {
  // AC-51.3: "Following F-11, a Created sales order offers Ship (Warehouse, Manager) and Cancel (Seller, Manager).
  // Shipped and Cancelled sales orders offer no action." Design 16.23, 19: "Ship" (primary) first, then "Cancel sales
  // order" (secondary), Refresh always and last. Design 12.10: a user with several roles gets every action any of them
  // allows. Every role that may open the detail (W, M, S), alone and in pairs, on every status.
  it.each<[keyof typeof ordersByStatus, Role[], string[]]>([
    ['Created', ['Warehouse'], ['Ship btn btn--primary']],
    ['Created', ['Seller'], ['Cancel sales order btn btn--secondary']],
    ['Created', ['Manager'], ['Ship btn btn--primary', 'Cancel sales order btn btn--secondary']],
    ['Created', ['Warehouse', 'Seller'], ['Ship btn btn--primary', 'Cancel sales order btn btn--secondary']],
    ['Created', ['Production', 'Seller'], ['Cancel sales order btn btn--secondary']],
    ['Shipped', ['Warehouse'], []],
    ['Shipped', ['Seller'], []],
    ['Shipped', ['Manager'], []],
    ['Shipped', ['Warehouse', 'Seller'], []],
    ['Cancelled', ['Warehouse'], []],
    ['Cancelled', ['Seller'], []],
    ['Cancelled', ['Manager'], []],
    ['Cancelled', ['Warehouse', 'Seller'], []],
  ])('AC-51.3: a %s sales order offers %j users exactly %j', async (status, roles, expected) => {
    await openOrder(roles, { reads: [ordersByStatus[status]] });

    expect(titleRowActions()).toEqual([...expected, 'Refresh btn btn--secondary']);
  });

  // F-11, design 12.10: a control none of the user's roles allows is not offered, whatever the status. Proven on the
  // function the title row uses, for roles that allow no sales order action (none, Production only).
  it('F-11: offers no action that the roles or the status do not allow', () => {
    expect(offeredSalesOrderActions('Created', [])).toEqual([]);
    expect(offeredSalesOrderActions('Created', ['Production'])).toEqual([]);
    expect(offeredSalesOrderActions('Created', ['Manager'])).toEqual(['ship', 'cancel']);
    expect(offeredSalesOrderActions('Shipped', ['Warehouse', 'Manager', 'Seller'])).toEqual([]);
  });

  // F-11, AC-36.2, design 12.1: a Production user may not open sales orders, so the detail is "Not allowed" and its
  // data is not requested.
  it('F-11: a Production user sees Not allowed and the sales order is not requested', async () => {
    await signInAs(stubs, ['Production']);
    openAt('/sales-orders/2');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(fetchStub.mock.calls.some(([input]) => String(input).startsWith('/api/v1/sales-orders'))).toBe(false);
  });
});

describe('Cancel sales order (US-54, design 16.23)', () => {
  // AC-54.1: "On a Created sales order, Cancel opens the F-5 dialog with a required reason. A blank reason shows
  // 'Reason is required.' in the dialog and sends nothing. On success the detail shows Cancelled with the reason."
  // Design 16.23, 18.6: title "Cancel sales order #2 for Cafe Sur (#7)?", body "This cannot be undone.", "Reason"
  // (textarea, required, hint), "Go back" and the red "Cancel sales order"; focus on the reason (design 12.5). F-5: Go
  // back sends nothing. Design 18.5: banner "Sales order #2 is now Cancelled.".
  it('AC-54.1: refuses a blank reason, then cancels with the reason; the order shows Cancelled', async () => {
    // Short, so typing it stays quick when the machine is busy (each key is a simulated key press).
    const reason = 'Withdrawn';
    await openOrder(['Seller'], { reads: [createdOrder], cancels: [() => answer(200, cancelledOrder(reason))] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel sales order' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Cancel sales order #2 for Cafe Sur (#7)?');
    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe('This cannot be undone.');
    const field = within(dialog()).getByLabelText<HTMLTextAreaElement>('Reason');
    expect(field.tagName).toBe('TEXTAREA');
    expect(document.activeElement).toBe(field);
    expect(within(dialog()).getByText('Up to 500 characters. Shown in the sales order history.')).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Cancel sales order' }).className).toBe('btn btn--danger');

    // F-5: Go back sends nothing.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);

    // AC-54.1: a blank reason (only spaces) is refused in the dialog, under the field and in its message area.
    await user.click(main().getByRole('button', { name: 'Cancel sales order' }));
    await user.type(within(dialog()).getByLabelText('Reason'), '  ');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel sales order' }));
    expect(areaLines(dialog())).toEqual(['Reason is required.']);
    expect(dialog().querySelector('#reason-error')?.textContent).toBe('Reason is required.');
    expect(within(dialog()).getByLabelText('Reason').getAttribute('aria-invalid')).toBe('true');
    expect(changes()).toEqual([]);

    await user.clear(within(dialog()).getByLabelText('Reason'));
    await user.type(within(dialog()).getByLabelText('Reason'), reason);
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel sales order' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(changes()).toEqual([`POST /api/v1/sales-orders/2/cancel {"reason":"${reason}"}`]);
    expect(title()).toBe('Sales order #2 Cancelled');
    expect(facts()).toContain(`Cancellation reason: ${reason}`);
    expect(bannerText()).toBe('Sales order #2 is now Cancelled.');
    // AC-51.3: a Cancelled sales order offers no action; F-4: the record as the API returned it.
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
    expect(tableCells('History of sales order #2').at(-1)?.[3]).toBe(reason);
    expect(currentAddress()).toBe('/sales-orders/2');
  });

  // AC-54.1, F-10, AC-29.4: a deactivated customer's Created sales order can still be cancelled; the dialog names the
  // customer with " (inactive)", as everywhere (decision #337 a).
  it('AC-54.1: the dialog names an inactive customer with " (inactive)"', async () => {
    await openOrder(['Manager'], { reads: [{ ...createdOrder, customer: { id: 7, name: 'Cafe Sur', isActive: false } }] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel sales order' }));

    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Cancel sales order #2 for Cafe Sur (#7) (inactive)?',
    );
  });

  // AC-54.2: "Refusals follow F-1, for example 'This sales order has been shipped and cannot be cancelled.' (AC-27.2)."
  // Design 16.23, 12.5: the refusal shows in the dialog after "Nothing was changed.", the reason stays; on Go back it is
  // copied to the screen, and the sales order is not reloaded by itself.
  it('AC-54.2: shows a refusal in the dialog with the reason kept, and copies it to the screen on Go back', async () => {
    const message = 'This sales order has been shipped and cannot be cancelled.';
    const view = await openOrder(['Seller'], {
      reads: [createdOrder],
      cancels: [() => refusal(409, 'already-shipped', message)],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel sales order' }));
    await user.type(within(dialog()).getByLabelText('Reason'), 'No');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel sales order' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));
    expect(within(dialog()).getByLabelText<HTMLTextAreaElement>('Reason').value).toBe('No');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', message]);
    expect(title()).toBe('Sales order #2 Created');
    expect(bannerText()).toBeNull();
  });

  // AC-54.2, F-1, design 12.4: a refusal with a field message for `reason` puts it under the field too, word for word.
  it('AC-54.2: puts the API\'s reason message under the field', async () => {
    const message = 'Reason must be 500 characters or fewer.';
    await openOrder(['Manager'], {
      reads: [createdOrder],
      cancels: [() => refusal(400, 'validation', message, { reason: [message] })],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel sales order' }));
    await user.type(within(dialog()).getByLabelText('Reason'), 'x');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel sales order' }));

    await waitFor(() => expect(dialog().querySelector('#reason-error')?.textContent).toBe(message));
    expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]);
  });

  // F-5, design 12.5: each time the dialog opens, the reason starts empty (a reason typed and then left with Go back is
  // not sent later by mistake).
  it('AC-54.1: the reason starts empty each time the dialog opens', async () => {
    await openOrder(['Seller'], { reads: [createdOrder] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel sales order' }));
    await user.type(within(dialog()).getByLabelText('Reason'), 'Typed');
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    await user.click(main().getByRole('button', { name: 'Cancel sales order' }));

    expect(within(dialog()).getByLabelText<HTMLTextAreaElement>('Reason').value).toBe('');
  });
});
