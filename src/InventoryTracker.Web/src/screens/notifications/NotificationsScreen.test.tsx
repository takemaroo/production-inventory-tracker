import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatLocalTime } from '../../format/times';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Notifications screen (US-49: AC-49.1, AC-49.2; F-3, F-6; design 16.17, 12.4, 12.6, 13). The
// whole front end is drawn at /notifications (router, frame with the count, session, the real request function); the
// API is a stubbed fetch, never a real network. The count itself is tested in ./notificationCount.test.tsx.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** One notification as the API sends it (design 5.10). */
function notification(
  id: number,
  type: string,
  orderNumber: number | null,
  complementaryOrderNumber: number | null,
  message: string,
  isRead = false,
) {
  return { id, type, orderNumber, complementaryOrderNumber, createdAt: '2026-11-25T13:00:00Z', message, isRead, data: {} };
}

/** AC-49.4's two (order #12 completed as in example A), a complementary order waiting, and an older read one. */
const rows = [
  notification(42, 'OutputVariance', 12, null, 'Order #12: produced 1,001 Bag, ordered 1,000 Bag. Difference +1 Bag (+0.10%).'),
  notification(41, 'LeftoverAtCompletion', 12, null, 'Order #12 was completed with leftover in production storage: Cheese 4 kg. Reason: "Last bag line jammed"'),
  notification(40, 'ComplementaryAwaitingApproval', 12, 3, 'Complementary order #3 for order #12 is waiting for approval. <b>lucia</b> requested Cheese 20 kg.'),
  notification(39, 'UsageVariance', 11, null, 'Order #11, Cheese: used 1,030 kg.', true),
];

/** The API's page envelope (design 2.5). */
function page(items: readonly object[], totalCount = items.length) {
  return { items, page: 1, pageSize: 50, totalCount };
}

const countAddress = '/api/v1/notifications?unreadOnly=true&page=1&pageSize=1';

/** What the stubbed API holds; a test changes it to answer differently. */
interface Api {
  list: object;
  count: number;
  /** The answer to a POST, by path, or 204 when not given. */
  post: Record<string, () => Response>;
}

/**
 * Answers the count, the list and the two marks from `api`. Any other request fails the test (a thrown error is "no
 * answer" to the screen, which a test would see).
 */
function answerApi(api: Api) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address === countAddress) {
      return answer(200, { items: [], page: 1, pageSize: 1, totalCount: api.count });
    }
    if (method === 'GET' && address.startsWith('/api/v1/notifications?')) {
      return answer(200, api.list);
    }
    if (method === 'POST' && address.startsWith('/api/v1/notifications/')) {
      return api.post[address]?.() ?? new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in as a Manager, answers the API, opens `address` and waits for the list's rows or its empty sentence. */
async function openList(api: Api, address = '/notifications') {
  await signInAs(stubs, ['Manager']);
  answerApi(api);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Notifications' });
  await waitFor(() => expect(view.container.querySelector('table, .lead-text')).not.toBeNull());
  return view;
}

/** Every request after the sign-in, as "METHOD address". */
function requests(): string[] {
  return fetchStub.mock.calls.slice(1).map(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}`);
}

/** The list reads (not the count), without repeats (StrictMode reads twice). */
function listReads(): Set<string> {
  return new Set(requests().filter((r) => r.startsWith('GET /api/v1/notifications?') && !r.endsWith(countAddress)));
}

/** The table's rows below its heading row, each as its cells' text. */
function rowTexts(): string[][] {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? ''));
}

/** The State cell (the sixth) of each row. */
function states(): string[] {
  return rowTexts().map((cells) => cells[5] ?? '');
}

/** The Mark read cell's text: the visible words, then the visually hidden name (one text, see the screen). */
const markCell = (id: number) => `Mark readMark read: notification ${id}`;

const main = () => within(screen.getByRole('main'));
const header = () => within(screen.getByRole('banner'));

describe('AC-49.1: the list (design 16.17)', () => {
  // AC-49.1: "per notification: type, order number (a link) and complementary order number (a link) where present,
  // time, message (as text, US-37), and 'Unread' or 'Read' in words." Design 16.17: the type in words (decision #206),
  // "-" where there is no order, the message as text, the State badge, Mark read on an unread row. F-6: one page of 50.
  it('AC-49.1: lists each notification with its type, links, time, message and state', async () => {
    const view = await openList({ list: page(rows), count: 3, post: {} });

    expect(document.title).toBe(expectedTitle('Notifications'));
    expect(listReads()).toEqual(new Set(['GET /api/v1/notifications?unreadOnly=false&page=1&pageSize=50']));
    expect(view.container.querySelector('.list-meta')?.textContent).toBe('4 notifications');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Type',
      'Order',
      'Complementary order',
      'Time',
      'Message',
      'State',
      'Mark read',
    ]);
    // Decision #336: the last heading is read, not shown (the buttons name themselves).
    expect(within(screen.getByRole('table')).getAllByRole('columnheader')[6]?.querySelector('span.vh')).not.toBeNull();
    const time = formatLocalTime('2026-11-25T13:00:00Z');
    expect(rowTexts()).toEqual([
      ['Output variance', 'order #12', '-none', time, rows[0]!.message, 'Unread', markCell(42)],
      ['Leftover at completion', 'order #12', '-none', time, rows[1]!.message, 'Unread', markCell(41)],
      ['Complementary awaiting approval', 'order #12', '#3', time, rows[2]!.message, 'Unread', markCell(40)],
      ['Usage variance', 'order #11', '-none', time, rows[3]!.message, 'Read', ''],
    ]);
    // AC-49.1: the order numbers are links; the rows themselves are not (design 16.17).
    expect(main().getAllByRole('link', { name: 'order #12' })[0]?.getAttribute('href')).toBe('/production-orders/12');
    expect(main().getByRole('link', { name: '#3' }).getAttribute('href')).toBe('/complementary-orders/3');
    expect(screen.getByRole('table').querySelector('.row-link, tr.row')).toBeNull();
    // AC-37.1, design 12.8: the message is text; "<b>" is shown, never made bold.
    expect(screen.getByRole('table').querySelector('b')).toBeNull();
    // Design 17.6, 19: the state in words on its tint.
    expect(main().getAllByText('Unread')[0]?.className).toBe('badge badge--waiting');
    expect(main().getByText('Read').className).toBe('badge badge--ended');
  });

  // Decision #206, design 16.17: the fifth type in words, and a notification with no order shows "-".
  it('AC-49.1: shows "Order cancelled with material" and "-" where there is no order', async () => {
    await openList({ list: page([notification(7, 'OrderCancelledWithMaterial', null, null, 'Order #9 was cancelled.')]), count: 1, post: {} });

    expect(rowTexts()).toEqual([
      ['Order cancelled with material', '-none', '-none', formatLocalTime('2026-11-25T13:00:00Z'), 'Order #9 was cancelled.', 'Unread', markCell(7)],
    ]);
  });

  // Design 16.17: Mark read's name starts with its visible words and adds the row (label in name).
  it('names each Mark read button after its row', async () => {
    await openList({ list: page(rows), count: 3, post: {} });

    // Shown: "Mark read" alone, hidden from assistive technology; read: the one visually hidden text (see the screen
    // for why the name is not built from two pieces). The real browser's name is checked in e2e/notifications.spec.ts.
    const button = main().getByRole('button', { name: 'Mark read: notification 41' });
    expect(button.querySelector('[aria-hidden="true"]')?.textContent).toBe('Mark read');
    expect(button.querySelector('.vh')?.textContent).toBe('Mark read: notification 41');
  });

  // AC-49.1: "It can be filtered to unread only." Design 16.17: "Show" as `unreadOnly=true`, applied with the button
  // (decision #201), into the address (design 12.1).
  it('AC-49.1: filters to unread only with Show and Apply filters', async () => {
    await openList({ list: page(rows), count: 3, post: {} });
    const user = userEvent.setup();

    await user.selectOptions(main().getByRole('combobox', { name: 'Show' }), 'Unread only');
    expect(listReads().size).toBe(1);
    await user.click(main().getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(currentAddress()).toBe('/notifications?unreadOnly=true'));
    await waitFor(() => expect(listReads()).toContain('GET /api/v1/notifications?unreadOnly=true&page=1&pageSize=50'));
  });

  // Design 12.1: the address's filter shows in the field and is sent; an unknown value counts as not set.
  it.each([
    ['/notifications?unreadOnly=true', 'Unread only', 'true'],
    ['/notifications?unreadOnly=false', 'All notifications', 'false'],
    ['/notifications?unreadOnly=yes', 'All notifications', 'false'],
  ])('reads %s from the address', async (address, shown, sent) => {
    await openList({ list: page(rows), count: 3, post: {} }, address);

    const select = main().getByRole('combobox', { name: 'Show' }) as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe(shown);
    expect(listReads()).toEqual(new Set([`GET /api/v1/notifications?unreadOnly=${sent}&page=1&pageSize=50`]));
  });

  // F-6: the page in the address is sent, and the pager offers the others.
  it('F-6: reads the page in the address and shows the pager', async () => {
    await openList({ list: { items: rows, page: 2, pageSize: 50, totalCount: 104 }, count: 3, post: {} }, '/notifications?page=2');

    expect(listReads()).toEqual(new Set(['GET /api/v1/notifications?unreadOnly=false&page=2&pageSize=50']));
    expect(main().getByText('Page 2 of 3')).toBeTruthy();
  });

  // Design 16.17, 18.4: the two empty sentences.
  it.each([
    ['/notifications', 'No notifications yet.'],
    ['/notifications?unreadOnly=true', 'No unread notifications.'],
  ])('%s with nothing to show says "%s"', async (address, sentence) => {
    await openList({ list: page([]), count: 0, post: {} }, address);

    expect(main().getByText(sentence)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  // AC-49.2: "Opening the list marks nothing read by itself."
  it('AC-49.2: opening the list marks nothing read', async () => {
    await openList({ list: page(rows), count: 3, post: {} });

    expect(requests().filter((r) => r.startsWith('POST'))).toEqual([]);
  });

  // Design 12.11: a failed read shows the API's message and Try again, and no rows.
  it('design 12.11: a failed read shows the message and Try again', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockImplementation(async (input) =>
      String(input) === countAddress
        ? answer(200, page([], 0))
        : answer(500, { status: 500, code: 'unexpected', detail: 'An unexpected error occurred.' }),
    );
    openAt('/notifications');

    expect(await main().findByText('An unexpected error occurred.')).toBeTruthy();
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('AC-49.2: Mark read and Mark all read', () => {
  // AC-49.2: "After either, the rows show 'Read' and the unread count goes down." Design 16.17: the row loses its
  // button, the banner says "Notification 41 is now Read.", and the count is read again.
  it('AC-49.2: Mark read shows the row Read, the banner, and the count going down', async () => {
    const api: Api = { list: page(rows), count: 3, post: {} };
    await openList(api);
    await waitFor(() => expect(header().getByRole('link', { name: 'Notifications (3)' })).toBeTruthy());
    api.count = 2;

    await userEvent.setup().click(main().getByRole('button', { name: 'Mark read: notification 41' }));

    expect(await main().findByText('Notification 41 is now Read.')).toBeTruthy();
    expect(main().getByText('Notification 41 is now Read.').closest('[role="status"]')).not.toBeNull();
    expect(states()).toEqual(['Unread', 'Read', 'Unread', 'Read']);
    expect(main().queryByRole('button', { name: 'Mark read: notification 41' })).toBeNull();
    expect(requests()).toContain('POST /api/v1/notifications/41/read');
    await waitFor(() => expect(header().getByRole('link', { name: 'Notifications (2)' })).toBeTruthy());
    // Decision #336: the pressed button is gone, so focus moves to the main area (as after Try again, #271).
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  // AC-49.2, design 16.17: "Rows stay where they are, even under 'Unread only', until Refresh." The list is not read
  // again after a mark; Refresh then shows the API's list.
  it('AC-49.2: rows stay in place under "Unread only" until Refresh', async () => {
    const unread = rows.slice(0, 3);
    const api: Api = { list: page(unread), count: 3, post: {} };
    await openList(api, '/notifications?unreadOnly=true');
    const readsBefore = requests().filter((r) => r.includes('pageSize=50')).length;
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Mark read: notification 42' }));
    await main().findByText('Notification 42 is now Read.');

    expect(rowTexts().map((cells) => cells[0])).toEqual(['Output variance', 'Leftover at completion', 'Complementary awaiting approval']);
    expect(states()).toEqual(['Read', 'Unread', 'Unread']);
    expect(requests().filter((r) => r.includes('pageSize=50')).length).toBe(readsBefore);

    api.list = page(unread.slice(1));
    await user.click(main().getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(rowTexts().map((cells) => cells[0])).toEqual(['Leftover at completion', 'Complementary awaiting approval']));
  });

  // AC-49.2: "the screen also has Mark all read." Design 16.17: every row on the page shows "Read", the banner says
  // "All notifications are now Read.", the count becomes "Notifications", and Mark all read goes with it.
  it('AC-49.2: Mark all read shows every row Read and the count as "Notifications"', async () => {
    const api: Api = { list: page(rows), count: 3, post: {} };
    await openList(api);
    const markAll = await main().findByRole('button', { name: 'Mark all read' });
    api.count = 0;

    await userEvent.setup().click(markAll);

    expect(await main().findByText('All notifications are now Read.')).toBeTruthy();
    expect(states()).toEqual(['Read', 'Read', 'Read', 'Read']);
    expect(main().queryAllByRole('button', { name: /^Mark read/ })).toEqual([]);
    expect(requests()).toContain('POST /api/v1/notifications/read-all');
    await waitFor(() => expect(header().getByRole('link', { name: 'Notifications' })).toBeTruthy());
    expect(main().queryByRole('button', { name: 'Mark all read' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  // Design 16.17: Mark all read is "shown while the header count is above 0"; decision #336: not while it is unknown.
  // Design 19: the title row's actions, Refresh last.
  it.each([
    [3, ['Mark all read', 'Refresh']],
    [0, ['Refresh']],
  ] as const)('with a count of %i the title row has %j', async (count, actions) => {
    await openList({ list: page(rows), count, post: {} });
    await waitFor(() => expect(header().getByRole('link', { name: /^Notifications/ }).textContent).toBe(count > 0 ? `Notifications (${count})` : 'Notifications'));

    const titleRow = screen.getByRole('main').querySelector('.page-head .actions');
    expect([...(titleRow?.querySelectorAll('button') ?? [])].map((button) => button.textContent)).toEqual(actions);
  });

  it('decision #336: no Mark all read while the count is not known', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockImplementation(async (input) =>
      String(input) === countAddress ? answer(502, '') : answer(200, page(rows)),
    );
    openAt('/notifications');
    await screen.findByRole('table');

    expect(main().queryByRole('button', { name: 'Mark all read' })).toBeNull();
    expect(main().getAllByRole('button', { name: /^Mark read/ })).toHaveLength(3);
  });

  // F-1, design 12.4: a refused mark shows "Nothing was changed." and the API's words, takes focus, and the row keeps
  // its state and its button.
  it('F-1: a refused Mark read shows the message and leaves the row as it was', async () => {
    const notFound = () =>
      answer(404, { status: 404, code: 'not-found', detail: 'Notification 41 not found.' });
    await openList({ list: page(rows), count: 3, post: { '/api/v1/notifications/41/read': notFound } });

    await userEvent.setup().click(main().getByRole('button', { name: 'Mark read: notification 41' }));

    const area = await waitFor(() => {
      const box = document.querySelector<HTMLElement>('.msg--error');
      expect(box).not.toBeNull();
      return box!;
    });
    expect(area.textContent).toBe('!Nothing was changed.Notification 41 not found.');
    expect(document.activeElement).toBe(area);
    expect(states()).toEqual(['Unread', 'Unread', 'Unread', 'Read']);
    expect(main().getByRole('button', { name: 'Mark read: notification 41' })).toBeTruthy();
    expect(main().queryByText('Notification 41 is now Read.')).toBeNull();
  });

  // F-2: no answer shows the design's sentence; nothing is sent again by itself.
  it('F-2: a Mark all read with no answer says so and is not sent again', async () => {
    const api: Api = { list: page(rows), count: 3, post: {} };
    await openList(api);
    fetchStub.mockImplementation(async (input, init) => {
      if (init?.method === 'POST') {
        throw new TypeError('Failed to fetch');
      }
      return String(input) === countAddress ? answer(200, page([], 3)) : answer(200, api.list);
    });

    await userEvent.setup().click(await main().findByRole('button', { name: 'Mark all read' }));

    expect(await main().findByText('Cannot reach the API. Check that it is running, then try again.')).toBeTruthy();
    expect(states()).toEqual(['Unread', 'Unread', 'Unread', 'Read']);
    expect(requests().filter((r) => r.startsWith('POST'))).toEqual(['POST /api/v1/notifications/read-all']);
  });

  // F-3: one click, one request. A second press while the first runs (on the same or another row) sends nothing, and
  // the pressed button shows it is busy.
  it('F-3: sends one request while a mark is running', async () => {
    let finish: (response: Response) => void = () => undefined;
    const slow = () => new Promise<Response>((resolve) => (finish = resolve));
    await openList({ list: page(rows), count: 3, post: {} });
    fetchStub.mockImplementation(async (input, init) =>
      init?.method === 'POST' ? slow() : String(input) === countAddress ? answer(200, page([], 3)) : answer(200, page(rows)),
    );
    const user = userEvent.setup();

    const button = main().getByRole('button', { name: 'Mark read: notification 41' });
    await user.click(button);
    await user.click(button);
    await user.click(main().getByRole('button', { name: 'Mark read: notification 42' }));

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(requests().filter((r) => r.startsWith('POST'))).toEqual(['POST /api/v1/notifications/41/read']);
    finish(new Response(null, { status: 204 }));
    expect(await main().findByText('Notification 41 is now Read.')).toBeTruthy();
  });
});
