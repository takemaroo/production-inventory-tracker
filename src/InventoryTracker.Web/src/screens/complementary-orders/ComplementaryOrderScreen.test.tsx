import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { offeredComplementaryActions } from './ComplementaryOrderScreen';

// Component tests of the Complementary order detail (US-46: AC-46.1 to AC-46.3; US-47 entry; F-11, F-12, F-14; design
// 16.12, 12.5, 12.11; decisions #198, #214). The whole front end is drawn at /complementary-orders/3 (router, frame,
// session, the real request function); the API is a stubbed fetch, never a real network. The browser's modal dialog is
// the test stand-in of src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/**
 * A decimal exactly as the API writes it ("19.600"): JSON.rawJSON makes JSON.stringify write the text as that bare
 * number, so the screen receives what the API really sends (architecture 16, "Exact decimals").
 */
const exact = (text: string) => JSON.rawJSON(text);

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };
const jorge = { id: '8b1c', email: 'jorge.ibarra@example.com' };
const lucia = { id: 'c3d9', email: 'lucia.mendez@example.com' };

const requestedEntry = { status: 'PendingApproval', at: '2026-11-11T11:20:00Z', by: lucia, note: null };
const approvedEntry = { status: 'Approved', at: '2026-11-11T11:30:00Z', by: maria, note: null };

/** Design 5.8's example line: 20 kg of Cheese, accepted 19.6 to 20.4 kg while PendingApproval or Approved. */
const cheeseLine = {
  itemId: 3,
  itemName: 'Cheese',
  unit: 'kg',
  requestedAmount: exact('20.000'),
  sendRangeMin: exact('19.600'),
  sendRangeMax: exact('20.400'),
  sentQuantity: null,
};

/** A second line, for the approve dialog's list of materials. */
const starchLine = {
  itemId: 5,
  itemName: 'Potato starch',
  unit: 'kg',
  requestedAmount: exact('2.500'),
  sendRangeMin: exact('2.450'),
  sendRangeMax: exact('2.550'),
  sentQuantity: null,
};

/** The fields a decision or a send does not change (design 5.8). */
const head = {
  number: 3,
  orderNumber: 12,
  reason: 'Hopper spill at start of run',
  requestedAt: '2026-11-11T11:20:00Z',
  requestedBy: lucia,
};

/** Design 5.8's example: complementary order #3 for order #12, PendingApproval. */
const pending = {
  ...head,
  status: 'PendingApproval',
  decisionNote: null,
  cancellationNote: null,
  lines: [cheeseLine],
  history: [requestedEntry],
};

/** The same, Approved (AC-17.1): the range is still sent. */
const approved = { ...pending, status: 'Approved', history: [requestedEntry, approvedEntry] };

/** The same, Sent (AC-18.1): 20 kg sent, so the range is no longer sent (design 5.8). */
const sent = {
  ...pending,
  status: 'Sent',
  lines: [{ ...cheeseLine, sendRangeMin: null, sendRangeMax: null, sentQuantity: exact('20.000') }],
  history: [requestedEntry, approvedEntry, { status: 'Sent', at: '2026-11-11T12:00:00Z', by: jorge, note: null }],
};

/** Rejected with a note (AC-17.2), the note also in the history. */
function rejected(note: string | null) {
  return {
    ...pending,
    status: 'Rejected',
    decisionNote: note,
    lines: [{ ...cheeseLine, sendRangeMin: null, sendRangeMax: null }],
    history: [requestedEntry, { status: 'Rejected', at: '2026-11-11T11:30:00Z', by: maria, note }],
  };
}

/** Cancelled because its parent order was completed (AC-19.6). */
const cancelled = {
  ...pending,
  status: 'Cancelled',
  cancellationNote: 'Parent order completed',
  lines: [{ ...cheeseLine, sendRangeMin: null, sendRangeMax: null }],
  history: [requestedEntry, { status: 'Cancelled', at: '2026-11-11T15:40:00Z', by: maria, note: 'Parent order completed' }],
};

/** The parent order, as much as the sub-line uses (design 5.7): its finished product's name. */
const parentOrder = { number: 12, finishedProductName: 'Shredded cheese 1 kg bag' };

/** A refusal as the API writes it (design 6), with field messages when given. */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What the stubbed API answers: each read in turn (the last one repeats), the parent order, and each decision in turn. */
interface Answers {
  readonly reads: readonly (object | (() => Response))[];
  readonly parent?: object | (() => Response);
  readonly decisions?: (() => Response)[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const reads = [...answers.reads];
  const decisions = [...(answers.decisions ?? [])];
  const parent = answers.parent ?? parentOrder;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/complementary-orders\/\d+$/.test(address)) {
      const next = reads.length > 1 ? reads.shift() : reads[0];
      return typeof next === 'function' ? next() : answer(200, next);
    }
    if (method === 'GET' && address === '/api/v1/production-orders/12') {
      return typeof parent === 'function' ? parent() : answer(200, parent);
    }
    const decision =
      method === 'POST' && /^\/api\/v1\/complementary-orders\/\d+\/(approve|reject)$/.test(address) ? decisions.shift() : undefined;
    if (decision !== undefined) {
      return decision();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API and opens the record, waiting for its facts (or a message or 16.34). */
async function openRecord(roles: readonly Role[], answers: Answers, address = '/complementary-orders/3') {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await waitFor(() => expect(view.container.querySelector('.facts, .msg--error, .lead-text')).not.toBeNull());
  return view;
}

/** The complementary order requests that changed something, as "METHOD address body". */
function changes(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/complementary-orders') && (init?.method ?? 'GET') !== 'GET')
    .map(([input, init]) => `${init?.method} ${String(input)} ${String(init?.body)}`);
}

/** The Request panel's facts, as "term: value" (design 16.12). */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

/** The title row's controls after the title, as "text class" (design 16.12, 19: primary, secondary, Refresh). */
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

describe('Complementary order, what it shows (US-46, design 16.12)', () => {
  // AC-46.1: "The detail adds the reason, the accepted send range per line while PendingApproval or Approved, the sent
  // quantity once Sent, the rejection or cancellation note, and the history." Design 16.12: back link, title
  // "Complementary order #3" and badge, sub-line "Extra material for order #12, Shredded cheese 1 kg bag" (the order a
  // link), Request panel (Production order link, Requested by, Requested, Reason), Materials (Material, Unit, Requested,
  // Accepted send range, Sent "-"), History as 16.7.
  it('AC-46.1: shows a PendingApproval record with its sub-line, request, range and history', async () => {
    await openRecord(['Warehouse'], { reads: [pending] });

    expect(document.title).toBe(expectedTitle('Complementary order #3'));
    expect(main().getByRole('link', { name: 'Back to complementary orders' }).getAttribute('href')).toBe('/complementary-orders');
    expect(title()).toBe('Complementary order #3 PendingApproval');
    expect(main().getByRole('heading', { level: 1 }).querySelector('.badge')?.className).toBe('badge badge--waiting');
    expect(subLine()).toBe('Extra material for order #12, Shredded cheese 1 kg bag');
    expect(document.querySelector('.page-head .sub a')?.getAttribute('href')).toBe('/production-orders/12');
    expect(facts()).toEqual([
      'Production order: Order #12',
      'Requested by: lucia.mendez@example.com',
      `Requested: ${formatLocalTime('2026-11-11T11:20:00Z')}`,
      'Reason: Hopper spill at start of run',
    ]);
    expect(main().getByRole('link', { name: 'Order #12' }).getAttribute('href')).toBe('/production-orders/12');
    expect(tableCells('Materials requested on complementary order #3')).toEqual([
      ['Material', 'Unit', 'Requested', 'Accepted send range', 'Sent'],
      ['Cheese', 'kg', '20 kg', '19.6 to 20.4 kg', '-none'],
    ]);
    expect(tableCells('History of complementary order #3')).toEqual([
      ['Status', 'Time', 'By', 'Note'],
      ['PendingApproval', formatLocalTime('2026-11-11T11:20:00Z'), 'lucia.mendez@example.com', '-none'],
    ]);
  });

  // AC-46.1, design 5.8 and 16.12: once Sent, the range is no longer sent ("-") and the sent quantity shows.
  it('AC-46.1: a Sent record shows the sent quantity and no range', async () => {
    await openRecord(['Production'], { reads: [sent] });

    expect(title()).toBe('Complementary order #3 Sent');
    expect(tableCells('Materials requested on complementary order #3')[1]).toEqual(['Cheese', 'kg', '20 kg', '-none', '20 kg']);
    expect(tableCells('History of complementary order #3').slice(1).map((row) => row[0])).toEqual([
      'PendingApproval',
      'Approved',
      'Sent',
    ]);
  });

  // AC-46.1, design 16.12: "and when set, Rejection note (`decisionNote`) or Cancellation note". Design 12.8: notes keep
  // their line breaks.
  it('AC-46.1: a Rejected record shows its rejection note, with its line breaks', async () => {
    await openRecord(['Manager'], { reads: [rejected('Use the spare\nfrom order #11')] });

    expect(facts().at(-1)).toBe('Rejection note: Use the sparefrom order #11');
    expect(document.querySelector('.facts .wide:last-child dd br')).not.toBeNull();
    expect(tableCells('Materials requested on complementary order #3')[1]?.[3]).toBe('-none');
  });

  it('AC-46.1: a Cancelled record shows its cancellation note', async () => {
    await openRecord(['Warehouse'], { reads: [cancelled] });

    expect(facts().at(-1)).toBe('Cancellation note: Parent order completed');
    expect(facts().some((fact) => fact.startsWith('Rejection note'))).toBe(false);
  });

  // Design 16.12: the notes appear only when set, so a record without either shows neither.
  it('AC-46.1: a record with no note shows neither note', async () => {
    await openRecord(['Manager'], { reads: [rejected(null)] });

    expect(facts().map((fact) => fact.split(':')[0])).toEqual(['Production order', 'Requested by', 'Requested', 'Reason']);
  });

  // Design 16.12, decision #214: "if that read fails the sub-line is 'Extra material for order #12'"; the screen still
  // opens with everything else.
  it('decision #214: when the parent order cannot be read, the sub-line names the order only', async () => {
    await openRecord(['Manager'], { reads: [pending], parent: () => refusal(500, 'internal', 'Something went wrong.') });

    expect(subLine()).toBe('Extra material for order #12');
    expect(document.querySelector('.page-head .sub a')?.getAttribute('href')).toBe('/production-orders/12');
    expect(areaLines(document)).toEqual([]);
    expect(titleRowActions()).toEqual(['Approve btn btn--primary', 'Reject btn btn--secondary', 'Refresh btn btn--secondary']);
  });

  // F-12, design 16.12 and 16.34: '"Complementary order #9 not found." with "See all complementary orders"', titled
  // "Complementary order not found". The parent order is not read.
  it('F-12: an unknown number shows "Complementary order not found" with the API message and a link to the list', async () => {
    await openRecord(
      ['Production'],
      { reads: [() => refusal(404, 'not-found', 'Complementary order #9 not found.')] },
      '/complementary-orders/9',
    );

    expect(title()).toBe('Complementary order not found');
    expect(main().getByText('Complementary order #9 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all complementary orders' }).getAttribute('href')).toBe('/complementary-orders');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Complementary order not found')));
    expect(fetchStub.mock.calls.some(([input]) => String(input).startsWith('/api/v1/production-orders'))).toBe(false);
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, and no
  // record: no facts, no tables, no actions.
  it('F-2: a read with no answer shows the message and Try again, and no record', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/complementary-orders/3');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(title()).toBe('Complementary order #3');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelector('.facts, table, .page-head .sub')).toBeNull();
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });

  // F-14, design 12.6: Refresh reads the record (and the parent) again and shows it as it is now, here approved by
  // another Manager meanwhile, with the actions of its new status.
  it('F-14: Refresh shows the record as it is now', async () => {
    await openRecord(['Manager'], { reads: [pending] });
    const user = userEvent.setup();
    expect(titleRowActions()[0]).toBe('Approve btn btn--primary');
    answerApi({ reads: [approved] });

    await user.click(main().getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(title()).toBe('Complementary order #3 Approved'));
    expect(titleRowActions()).toEqual(['Send material btn btn--primary', 'Refresh btn btn--secondary']);
  });
});

/** Each status as the API sends it, with its record (design 5.8). */
const recordsByStatus = {
  PendingApproval: pending,
  Approved: approved,
  Rejected: rejected('No'),
  Sent: sent,
  Cancelled: cancelled,
} as const;

describe('Complementary order actions (F-11, AC-46.2)', () => {
  // AC-46.2: "On a PendingApproval complementary order, a Manager sees Approve and Reject." Design 16.12: "Approved and
  // W or M: 'Send material' (primary, opens 16.13). Otherwise none. Refresh." Design 12.10: a user with several roles
  // gets every action any of them allows. Every role that may open the screen (W, P, M) is here, with each status.
  it.each<[keyof typeof recordsByStatus, Role[], string[]]>([
    ['PendingApproval', ['Warehouse'], []],
    ['PendingApproval', ['Production'], []],
    ['PendingApproval', ['Manager'], ['Approve btn btn--primary', 'Reject btn btn--secondary']],
    ['PendingApproval', ['Warehouse', 'Production'], []],
    ['Approved', ['Warehouse'], ['Send material btn btn--primary']],
    ['Approved', ['Production'], []],
    ['Approved', ['Manager'], ['Send material btn btn--primary']],
    ['Approved', ['Warehouse', 'Production'], ['Send material btn btn--primary']],
    ['Rejected', ['Warehouse'], []],
    ['Rejected', ['Production'], []],
    ['Rejected', ['Manager'], []],
    ['Sent', ['Warehouse'], []],
    ['Sent', ['Production'], []],
    ['Sent', ['Manager'], []],
    ['Cancelled', ['Warehouse'], []],
    ['Cancelled', ['Production'], []],
    ['Cancelled', ['Manager'], []],
  ])('AC-46.2, F-11: a %s record offers %j users exactly %j', async (status, roles, expected) => {
    await openRecord(roles, { reads: [recordsByStatus[status]] });

    expect(titleRowActions()).toEqual([...expected, 'Refresh btn btn--secondary']);
  });

  // Design 16.12, 12.1: Send material opens the Send complementary order form at the record's address.
  it('AC-47.1 entry: Send material opens /complementary-orders/3/send', async () => {
    await openRecord(['Warehouse'], { reads: [approved] });

    expect(main().getByRole('link', { name: 'Send material' }).getAttribute('href')).toBe('/complementary-orders/3/send');
  });

  // F-11, design 12.10: the function the title row uses offers nothing the roles do not allow, whatever the status: no
  // roles, Seller only (who cannot open this screen at all), and a final status for every role.
  it('F-11: offers no action that the roles or the status do not allow', () => {
    expect(offeredComplementaryActions(3, 'PendingApproval', [])).toEqual({ primary: null, secondary: [] });
    expect(offeredComplementaryActions(3, 'PendingApproval', ['Seller'])).toEqual({ primary: null, secondary: [] });
    expect(offeredComplementaryActions(3, 'Approved', ['Seller'])).toEqual({ primary: null, secondary: [] });
    expect(offeredComplementaryActions(3, 'PendingApproval', ['Manager'])).toEqual({ primary: 'approve', secondary: ['reject'] });
    expect(offeredComplementaryActions(3, 'Sent', ['Warehouse', 'Production', 'Manager'])).toEqual({ primary: null, secondary: [] });
  });

  // F-11, AC-36.2, design 12.1 and 12.10: a Seller may not open complementary orders (decision #147): "Not allowed", and
  // no request for the record or its parent.
  it('F-11: a Seller sees Not allowed and nothing is requested', async () => {
    await signInAs(stubs, ['Seller']);
    openAt('/complementary-orders/3');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(fetchStub).toHaveBeenCalledOnce();
  });
});

describe('Approve and reject (US-46, design 16.12)', () => {
  // AC-46.2, decision #198, design 16.12 and 18.6: Approve opens a dialog: "Approve complementary order #3 for order
  // #12?", "The Warehouse can then send Cheese 20 kg, Potato starch 2.5 kg. This cannot be undone." (materials as in the
  // list), "Go back" and the green "Approve"; with no field, focus is on Go back (design 12.5). F-5: Go back sends
  // nothing. On success the detail shows Approved, the banner "Complementary order #3 is now Approved." (design 18.5),
  // and the Manager's actions of an Approved record.
  it('AC-46.2: approves through the dialog; the record shows Approved with the banner', async () => {
    const twoLines = { ...pending, lines: [cheeseLine, starchLine] };
    const approvedTwoLines = { ...approved, lines: [cheeseLine, starchLine] };
    await openRecord(['Manager'], { reads: [twoLines], decisions: [() => answer(200, approvedTwoLines)] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Approve' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Approve complementary order #3 for order #12?');
    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe(
      'The Warehouse can then send Cheese 20 kg, Potato starch 2.5 kg. This cannot be undone.',
    );
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(within(dialog()).getByRole('button', { name: 'Approve' }).className).toBe('btn btn--primary');
    expect(within(dialog()).queryByRole('textbox')).toBeNull();

    // F-5: Go back sends nothing.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);

    await user.click(main().getByRole('button', { name: 'Approve' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(changes()).toEqual(['POST /api/v1/complementary-orders/3/approve undefined']);
    expect(title()).toBe('Complementary order #3 Approved');
    expect(bannerText()).toBe('Complementary order #3 is now Approved.');
    expect(titleRowActions()).toEqual(['Send material btn btn--primary', 'Refresh btn btn--secondary']);
    // F-4: the record as the API returned it, and the sub-line keeps the product of the last read.
    expect(tableCells('History of complementary order #3').slice(1).map((row) => row[0])).toEqual(['PendingApproval', 'Approved']);
    expect(subLine()).toBe('Extra material for order #12, Shredded cheese 1 kg bag');
    expect(currentAddress()).toBe('/complementary-orders/3');
  });

  // AC-46.2: "Reject opens the F-5 dialog with an optional note. On success the detail shows ... Rejected with the
  // note." Design 16.12, 18.6: "Reject complementary order #3 for order #12?", "A rejected request can never be sent.
  // This cannot be undone.", "Note (optional)" (textarea, hint), "Go back" and the red "Reject"; focus on the note.
  it('AC-46.2: rejects with a note; the record shows Rejected with the note and the banner', async () => {
    const note = 'Use spare';
    await openRecord(['Manager'], { reads: [pending], decisions: [() => answer(200, rejected(note))] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Reject' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Reject complementary order #3 for order #12?');
    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe(
      'A rejected request can never be sent. This cannot be undone.',
    );
    const field = within(dialog()).getByLabelText<HTMLTextAreaElement>('Note (optional)');
    expect(field.tagName).toBe('TEXTAREA');
    expect(document.activeElement).toBe(field);
    expect(within(dialog()).getByText('Up to 500 characters. Shown on the complementary order.')).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Reject' }).className).toBe('btn btn--danger');

    await user.type(field, note);
    await user.click(within(dialog()).getByRole('button', { name: 'Reject' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(changes()).toEqual([`POST /api/v1/complementary-orders/3/reject {"note":"${note}"}`]);
    expect(title()).toBe('Complementary order #3 Rejected');
    expect(facts()).toContain(`Rejection note: ${note}`);
    expect(bannerText()).toBe('Complementary order #3 is now Rejected.');
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });

  // AC-46.2, design 16.12: the note is optional and "omitted when empty"; a note of spaces only is empty too (design
  // 2.6), so the body is {}.
  it('AC-46.2: rejects without a note when the note is blank', async () => {
    await openRecord(['Manager'], { reads: [pending], decisions: [() => answer(200, rejected(null))] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Reject' }));
    await user.type(within(dialog()).getByLabelText('Note (optional)'), '  ');
    await user.click(within(dialog()).getByRole('button', { name: 'Reject' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(changes()).toEqual(['POST /api/v1/complementary-orders/3/reject {}']);
    expect(bannerText()).toBe('Complementary order #3 is now Rejected.');
  });

  // AC-46.3: "A complementary order already decided or cancelled in the meantime follows F-1 (AC-17.3)." Design 16.12,
  // 12.5: the refusal shows in the dialog after "Nothing was changed.", the note stays; on Go back it is copied to the
  // screen, and the record is not reloaded by itself.
  it('AC-46.3: shows a refusal in the dialog with the note kept, and copies it to the screen on Go back', async () => {
    const message = 'Complementary order #3 is Approved. Only a PendingApproval complementary order can be approved or rejected.';
    const view = await openRecord(['Manager'], {
      reads: [pending],
      decisions: [() => refusal(409, 'not-pending-approval', message)],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Reject' }));
    await user.type(within(dialog()).getByLabelText('Note (optional)'), 'No');
    await user.click(within(dialog()).getByRole('button', { name: 'Reject' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));
    expect(within(dialog()).getByLabelText<HTMLTextAreaElement>('Note (optional)').value).toBe('No');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', message]);
    expect(title()).toBe('Complementary order #3 PendingApproval');
    expect(bannerText()).toBeNull();
  });

  // AC-46.3 for Approve, here a record cancelled meanwhile (its parent order completed): the API's words in the dialog.
  // Opening a dialog again clears the copied message (design 12.5).
  it('AC-46.3: an approve refused because the record was cancelled meanwhile is shown word for word', async () => {
    const message = 'Complementary order #3 is Cancelled. Only a PendingApproval complementary order can be approved or rejected.';
    const view = await openRecord(['Manager'], {
      reads: [pending],
      decisions: [() => refusal(409, 'not-pending-approval', message)],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Approve' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', message]);
    await user.click(main().getByRole('button', { name: 'Reject' }));
    expect([...view.container.querySelectorAll('.msg--error')].filter((area) => area.closest('dialog') === null)).toEqual([]);
  });

  // AC-46.3, F-1, design 12.4: a refusal with a field message for `note` puts it under the field too, word for word.
  it('AC-46.3: puts the API\'s note message under the field', async () => {
    const message = 'Note must be 500 characters or fewer.';
    await openRecord(['Manager'], {
      reads: [pending],
      decisions: [() => refusal(400, 'validation', message, { note: [message] })],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Reject' }));
    await user.type(within(dialog()).getByLabelText('Note (optional)'), 'x');
    await user.click(within(dialog()).getByRole('button', { name: 'Reject' }));

    await waitFor(() => expect(dialog().querySelector('#note-error')?.textContent).toBe(message));
    expect(within(dialog()).getByLabelText('Note (optional)').getAttribute('aria-invalid')).toBe('true');
    expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]);
  });
});
