import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { offeredReturnActions } from './ReturnScreen';

// Component tests of the Return detail (US-48: AC-48.1, AC-48.3, AC-48.4; F-5, F-11, F-12, F-14; design 16.16, 12.5,
// 12.11). The whole front end is drawn at /returns/5 (router, frame, session, the real request function); the API is a
// stubbed fetch, never a real network. The browser's modal dialog is the test stand-in of
// src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/** A decimal exactly as the API writes it ("20.000"), so the screen receives what the API really sends. */
const exact = (text: string) => JSON.rawJSON(text);

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };
const jorge = { id: '8b1c', email: 'jorge.ibarra@example.com' };

const pendingEntry = { status: 'Pending', at: '2026-11-11T16:05:00Z', by: maria, note: null };

/** Design 5.9's example: return #5 of 20 kg of Cheese for order #9, Pending. */
const pending = {
  number: 5,
  itemId: 3,
  itemName: 'Cheese',
  unit: 'kg',
  quantity: exact('20.000'),
  reason: 'Order #9 cancelled,\ncheese not needed this week',
  orderNumber: 9,
  status: 'Pending',
  history: [pendingEntry],
};

/** The same, Received by the warehouse (AC-22.4). */
const received = {
  ...pending,
  status: 'Received',
  history: [pendingEntry, { status: 'Received', at: '2026-11-12T08:05:00Z', by: jorge, note: null }],
};

/** The same, Cancelled by a Manager (AC-22.5). */
const cancelled = {
  ...pending,
  status: 'Cancelled',
  history: [pendingEntry, { status: 'Cancelled', at: '2026-11-12T09:00:00Z', by: maria, note: null }],
};

/** A refusal as the API writes it (design 6). */
function refusal(status: number, code: string, detail: string): Response {
  return answer(status, { status, code, detail });
}

/** What the stubbed API answers: each read in turn (the last one repeats), and each receive or cancel in turn. */
interface Answers {
  readonly reads: readonly (object | (() => Response))[];
  readonly actions?: (() => Response)[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const reads = [...answers.reads];
  const actions = [...(answers.actions ?? [])];
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/returns\/\d+$/.test(address)) {
      const next = reads.length > 1 ? reads.shift() : reads[0];
      return typeof next === 'function' ? next() : answer(200, next);
    }
    const action = method === 'POST' && /^\/api\/v1\/returns\/\d+\/(receive|cancel)$/.test(address) ? actions.shift() : undefined;
    if (action !== undefined) {
      return action();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API and opens the return, waiting for its facts (or a message or 16.34). */
async function openRecord(roles: readonly Role[], answers: Answers, address = '/returns/5') {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await waitFor(() => expect(view.container.querySelector('.facts, .msg--error, .lead-text')).not.toBeNull());
  return view;
}

/** The return requests that changed something, as "METHOD address body". */
function changes(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/returns') && (init?.method ?? 'GET') !== 'GET')
    .map(([input, init]) => `${init?.method} ${String(input)} ${String(init?.body)}`);
}

/** The facts, as "term: value" (design 16.16). */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

/** The title row's controls after the title, as "text class" (design 16.16, 19: primary, secondary, Refresh). */
function titleRowActions(): string[] {
  const actions = screen.getByRole('main').querySelector('.page-head .actions');
  return [...(actions?.children ?? [])].map((control) => `${control.textContent} ${control.className}`);
}

/** The cells of the table captioned `caption`, row by row, the heading row first. */
function tableCells(caption: string): (string | null)[][] {
  const table = screen.getByRole('table', { name: caption });
  return within(table)
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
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
const subLine = () => document.querySelector('.page-head .sub')?.textContent;

describe('Return, what it shows (US-48, design 16.16)', () => {
  // AC-48.1: "The detail adds the history." Design 16.16: back link "Back to returns"; title "Return #5" and badge;
  // sub-line "20 kg of Cheese"; facts Material, Quantity, Reason, Order (link or "-"), Created by, Created; History
  // table (Status, Time, By).
  it('AC-48.1: shows a Pending return with its sub-line, facts and history', async () => {
    await openRecord(['Warehouse'], { reads: [pending] });

    expect(document.title).toBe(expectedTitle('Return #5'));
    expect(main().getByRole('link', { name: 'Back to returns' }).getAttribute('href')).toBe('/returns');
    expect(title()).toBe('Return #5 Pending');
    expect(main().getByRole('heading', { level: 1 }).querySelector('.badge')?.className).toBe('badge badge--waiting');
    expect(subLine()).toBe('20 kg of Cheese');
    expect(facts()).toEqual([
      'Material: Cheese',
      'Quantity: 20 kg',
      'Reason: Order #9 cancelled,cheese not needed this week',
      'Order: Order #9',
      'Created by: maria.lopez@example.com',
      `Created: ${formatLocalTime('2026-11-11T16:05:00Z')}`,
    ]);
    // Design 12.8: the reason keeps its line breaks.
    expect(document.querySelector('.facts .wide dd br')).not.toBeNull();
    expect(main().getByRole('link', { name: 'Order #9' }).getAttribute('href')).toBe('/production-orders/9');
    expect(tableCells('History of return #5')).toEqual([
      ['Status', 'Time', 'By'],
      ['Pending', formatLocalTime('2026-11-11T16:05:00Z'), 'maria.lopez@example.com'],
    ]);
  });

  // AC-48.1, design 16.16: "Order (link or "-")"; a Received return's history adds who received it and when, and the
  // creator stays the Pending entry's.
  it('AC-48.1: a Received return with no order shows "-" and the whole history', async () => {
    await openRecord(['Production'], { reads: [{ ...received, orderNumber: null }] });

    expect(title()).toBe('Return #5 Received');
    expect(facts()).toContain('Order: -none');
    expect(facts()).toContain('Created by: maria.lopez@example.com');
    expect(tableCells('History of return #5').slice(1)).toEqual([
      ['Pending', formatLocalTime('2026-11-11T16:05:00Z'), 'maria.lopez@example.com'],
      ['Received', formatLocalTime('2026-11-12T08:05:00Z'), 'jorge.ibarra@example.com'],
    ]);
  });

  // F-12, design 16.16 and 16.34: '"Return #9 not found." with "See all returns"', titled "Return not found".
  it('F-12: an unknown number shows "Return not found" with the API message and a link to the list', async () => {
    await openRecord(['Production'], { reads: [() => refusal(404, 'not-found', 'Return #9 not found.')] }, '/returns/9');

    expect(title()).toBe('Return not found');
    expect(main().getByText('Return #9 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all returns' }).getAttribute('href')).toBe('/returns');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Return not found')));
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, and no
  // return: no facts, no table, no actions.
  it('F-2: a read with no answer shows the message and Try again, and no return', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/returns/5');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(title()).toBe('Return #5');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelector('.facts, table, .page-head .sub')).toBeNull();
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });

  // F-14, design 12.6: Refresh reads the return again and shows it as it is now, here received by the warehouse
  // meanwhile, with no actions left.
  it('F-14: Refresh shows the return as it is now', async () => {
    await openRecord(['Manager'], { reads: [pending] });
    const user = userEvent.setup();
    expect(titleRowActions()[0]).toBe('Receive btn btn--primary');
    answerApi({ reads: [received] });

    await user.click(main().getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(title()).toBe('Return #5 Received'));
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });
});

/** Each status as the API sends it, with its return (design 5.9). */
const returnsByStatus = { Pending: pending, Received: received, Cancelled: cancelled } as const;

describe('Return actions (F-11, AC-48.3)', () => {
  // AC-48.3: "On a Pending return, Warehouse and Manager users see Receive; Manager users also see Cancel return."
  // Design 16.16: "Pending only: 'Receive' (primary, W and M), 'Cancel return' (secondary, M)." Design 12.10: a user
  // with several roles gets every action any of them allows. Every role that may open the screen, with each status.
  it.each<[keyof typeof returnsByStatus, Role[], string[]]>([
    ['Pending', ['Warehouse'], ['Receive btn btn--primary']],
    ['Pending', ['Production'], []],
    ['Pending', ['Manager'], ['Receive btn btn--primary', 'Cancel return btn btn--secondary']],
    ['Pending', ['Warehouse', 'Production'], ['Receive btn btn--primary']],
    ['Pending', ['Production', 'Manager'], ['Receive btn btn--primary', 'Cancel return btn btn--secondary']],
    ['Received', ['Warehouse'], []],
    ['Received', ['Production'], []],
    ['Received', ['Manager'], []],
    ['Cancelled', ['Warehouse'], []],
    ['Cancelled', ['Production'], []],
    ['Cancelled', ['Manager'], []],
  ])('AC-48.3, F-11: a %s return offers %j users exactly %j', async (status, roles, expected) => {
    await openRecord(roles, { reads: [returnsByStatus[status]] });

    expect(titleRowActions()).toEqual([...expected, 'Refresh btn btn--secondary']);
  });

  // F-11, design 12.10: the function the title row uses offers nothing the roles or the status do not allow.
  it('F-11: offers no action that the roles or the status do not allow', () => {
    expect(offeredReturnActions('Pending', [])).toEqual({ primary: null, secondary: [] });
    expect(offeredReturnActions('Pending', ['Seller'])).toEqual({ primary: null, secondary: [] });
    expect(offeredReturnActions('Pending', ['Warehouse'])).toEqual({ primary: 'receive', secondary: [] });
    expect(offeredReturnActions('Pending', ['Manager'])).toEqual({ primary: 'receive', secondary: ['cancel'] });
    expect(offeredReturnActions('Received', ['Warehouse', 'Production', 'Manager'])).toEqual({ primary: null, secondary: [] });
  });

  // F-11, AC-36.2, design 12.1 and 12.10: a Seller may not open returns (AC-30.6): "Not allowed", nothing requested.
  it('F-11: a Seller sees Not allowed and nothing is requested', async () => {
    await signInAs(stubs, ['Seller']);
    openAt('/returns/5');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(fetchStub).toHaveBeenCalledOnce();
  });
});

describe('Receive and cancel (US-48, design 16.16)', () => {
  // AC-48.3: "Each asks for confirmation (F-5)." Design 16.16, 18.6: "Receive return #5 of 20 kg of Cheese?", "Record
  // this when the material is back in the Warehouse. This cannot be undone.", "Go back" and the green "Receive return";
  // with no field, focus is on Go back (design 12.5). F-5: Go back sends nothing. On success the detail shows Received
  // and "Return #5 is now Received." (design 18.5).
  it('AC-48.3: receives through the dialog; the return shows Received with the banner', async () => {
    await openRecord(['Warehouse'], { reads: [pending], actions: [() => answer(200, received)] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Receive' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Receive return #5 of 20 kg of Cheese?');
    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe(
      'Record this when the material is back in the Warehouse. This cannot be undone.',
    );
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(within(dialog()).getByRole('button', { name: 'Receive return' }).className).toBe('btn btn--primary');

    // F-5: Go back sends nothing.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);

    await user.click(main().getByRole('button', { name: 'Receive' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Receive return' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(changes()).toEqual(['POST /api/v1/returns/5/receive undefined']);
    expect(title()).toBe('Return #5 Received');
    expect(bannerText()).toBe('Return #5 is now Received.');
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
    // F-4: the return as the API returned it, history included.
    expect(tableCells('History of return #5').slice(1).map((row) => row[0])).toEqual(['Pending', 'Received']);
    expect(currentAddress()).toBe('/returns/5');
  });

  // AC-48.3: "Manager users also see Cancel return." Design 16.16, 18.6: "Cancel return #5 of 20 kg of Cheese?", "The
  // 20 kg becomes free leftover again. This cannot be undone.", "Go back" and the red "Cancel return". On success the
  // detail shows Cancelled and "Return #5 is now Cancelled.".
  it('AC-48.3: cancels through the dialog; the return shows Cancelled with the banner', async () => {
    await openRecord(['Manager'], { reads: [pending], actions: [() => answer(200, cancelled)] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel return' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Cancel return #5 of 20 kg of Cheese?');
    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe(
      'The 20 kg becomes free leftover again. This cannot be undone.',
    );
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(within(dialog()).getByRole('button', { name: 'Cancel return' }).className).toBe('btn btn--danger');

    await user.click(within(dialog()).getByRole('button', { name: 'Cancel return' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(changes()).toEqual(['POST /api/v1/returns/5/cancel undefined']);
    expect(title()).toBe('Return #5 Cancelled');
    expect(bannerText()).toBe('Return #5 is now Cancelled.');
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });

  // F-5: Escape closes the dialog and sends nothing.
  it('F-5: Escape closes the cancel dialog and sends nothing', async () => {
    await openRecord(['Manager'], { reads: [pending] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel return' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);
    expect(title()).toBe('Return #5 Pending');
  });

  // AC-48.4: "a return that is no longer Pending (AC-22.5)". Design 16.16, 12.5: the refusal shows in the dialog after
  // "Nothing was changed.", word for word; on Go back it is copied to the screen, and the return is not reloaded by
  // itself. Opening a dialog again clears the copied message.
  it('AC-48.4: a return no longer Pending is refused in the dialog and the message is kept on Go back', async () => {
    const message = 'Return #5 is Received. Only a Pending return can be received or cancelled.';
    const view = await openRecord(['Manager'], { reads: [pending], actions: [() => refusal(409, 'not-pending', message)] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel return' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel return' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', message]);
    expect(title()).toBe('Return #5 Pending');
    expect(bannerText()).toBeNull();

    await user.click(main().getByRole('button', { name: 'Receive' }));
    expect([...view.container.querySelectorAll('.msg--error')].filter((area) => area.closest('dialog') === null)).toEqual([]);
  });

  // AC-48.4, design 16.16: "Not enough stock: Cheese in Production storage has 12 kg. Cancel this return or adjust the
  // stock first." (receiving after production storage was adjusted down, design 9 Q2), word for word in the dialog.
  it('AC-48.4: a receive refused for lack of production storage stock is shown word for word', async () => {
    const message = 'Not enough stock: Cheese in Production storage has 12 kg. Cancel this return or adjust the stock first.';
    await openRecord(['Warehouse'], { reads: [pending], actions: [() => refusal(409, 'insufficient-stock', message)] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Receive' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Receive return' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));
    expect(title()).toBe('Return #5 Pending');
  });
});
