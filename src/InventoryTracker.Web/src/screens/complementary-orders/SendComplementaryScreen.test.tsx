import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { sendComplementaryOrder } from '../../api/complementaryOrders';
import { noAnswerText } from '../../api/http';
import { parseTypedDecimal, type ExactDecimal } from '../../api/json';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Send complementary order (US-47: AC-47.1 to AC-47.3; US-18; F-1, F-3, F-4, F-5, F-7, F-11, F-12;
// design 16.13, 12.4, 12.5, 19, 20.3; decisions #214, #232). The whole front end is drawn at
// /complementary-orders/3/send (router, frame, session, the real request function); the API is a stubbed fetch, never a
// real network. The browser's modal dialog is the test stand-in of src/components/dialogTestSupport.ts.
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

/** Design 5.8 and AC-18.2's example line: 20 kg of Cheese, accepted 19.6 to 20.4 kg while Approved. */
const cheeseLine = {
  itemId: 3,
  itemName: 'Cheese',
  unit: 'kg',
  requestedAmount: exact('20.000'),
  sendRangeMin: exact('19.600'),
  sendRangeMax: exact('20.400'),
  sentQuantity: null,
};

/** A second line, 2.5 kg of Potato starch, accepted 2.45 to 2.55 kg. */
const starchLine = {
  itemId: 5,
  itemName: 'Potato starch',
  unit: 'kg',
  requestedAmount: exact('2.500'),
  sendRangeMin: exact('2.450'),
  sendRangeMax: exact('2.550'),
  sentQuantity: null,
};

/** Complementary order #3 for order #12, Approved (AC-17.1), with both lines. */
const approved = {
  number: 3,
  orderNumber: 12,
  status: 'Approved',
  reason: 'Hopper spill at start of run',
  requestedAt: '2026-11-11T11:20:00Z',
  requestedBy: lucia,
  decisionNote: null,
  cancellationNote: null,
  lines: [cheeseLine, starchLine],
  history: [requestedEntry, approvedEntry],
};

/** The same, as the send answers it and the detail then reads it (AC-18.1): Sent, the sent quantities, no range. */
const sent = {
  ...approved,
  status: 'Sent',
  lines: [
    { ...cheeseLine, sendRangeMin: null, sendRangeMax: null, sentQuantity: exact('20.400') },
    { ...starchLine, sendRangeMin: null, sendRangeMax: null, sentQuantity: exact('2.500') },
  ],
  history: [requestedEntry, approvedEntry, { status: 'Sent', at: '2026-11-11T12:00:00Z', by: jorge, note: null }],
};

/** The record in every status but Approved, none of which can be sent (AC-18.3). */
const notApproved = {
  PendingApproval: { ...approved, status: 'PendingApproval', history: [requestedEntry] },
  Rejected: { ...approved, status: 'Rejected', decisionNote: 'No', history: [requestedEntry] },
  Sent: sent,
  Cancelled: { ...approved, status: 'Cancelled', cancellationNote: 'Parent order completed', history: [requestedEntry] },
} as const;

/** The parent order, as much as the detail's sub-line uses (design 16.12): its finished product's name. */
const parentOrder = { number: 12, finishedProductName: 'Shredded cheese 1 kg bag' };

/** A material's stock as `GET /stock/{itemId}` answers it (design 5.5). */
function stockRow(itemId: number, itemName: string, warehouse: string) {
  return {
    itemId,
    itemName,
    itemType: 'RawMaterial',
    unit: 'kg',
    warehouse: exact(warehouse),
    productionStorage: exact('0.000'),
    openDemand: exact('0.000'),
    committedToOrder: exact('0.000'),
    committedOrderNumber: null,
    pendingReturns: exact('0.000'),
    freeLeftover: exact('0.000'),
  };
}

/** Cheese 200 kg and Potato starch 485 kg in the Warehouse. */
const stockOf: Record<number, object> = { 3: stockRow(3, 'Cheese', '200.000'), 5: stockRow(5, 'Potato starch', '485.000') };

/** A refusal as the API writes it (design 6, 7.2). */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What {@link answerApi} answers. */
interface Answers {
  /** The record read, before any send succeeded. */
  readonly record?: () => Response | Promise<Response>;
  /** `GET /stock/{itemId}`; by default {@link stockOf}. */
  readonly stock?: (itemId: number) => Response | Promise<Response>;
  /** Each `POST .../send`, in turn, given the raw body it was sent with. */
  readonly sends?: ((body: string) => Response | Promise<Response>)[];
}

/**
 * Answers record #3's read, its materials' stock and its sends. After a successful send the record read answers the
 * record as sent, and the parent order read answers for the detail's sub-line. Any other request fails the test.
 */
function answerApi({ record = () => answer(200, approved), stock, sends = [] }: Answers = {}) {
  let wasSent = false;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address === '/api/v1/complementary-orders/3') {
      return wasSent ? answer(200, sent) : record();
    }
    if (method === 'GET' && address === '/api/v1/production-orders/12') {
      return answer(200, parentOrder);
    }
    const single = /^\/api\/v1\/stock\/(\d+)$/.exec(address);
    if (method === 'GET' && single !== null) {
      const itemId = Number(single[1]);
      return stock !== undefined ? stock(itemId) : answer(200, stockOf[itemId]);
    }
    if (method === 'POST' && address === '/api/v1/complementary-orders/3/send') {
      const next = sends.shift();
      if (next !== undefined) {
        const response = await next(String(init?.body));
        wasSent = response.ok;
        return response;
      }
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in (a Warehouse user unless given), answers the API, opens the form and waits for its rows. */
async function openForm(answers: Answers = {}, roles: readonly Role[] = ['Warehouse']) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt('/complementary-orders/3/send');
  await screen.findByRole('heading', { level: 1, name: 'Send complementary order #3' });
  await screen.findByRole('textbox', { name: 'Quantity to send Cheese' });
  return view;
}

const main = () => within(screen.getByRole('main'));
const quantity = (material: string) => screen.getByRole<HTMLInputElement>('textbox', { name: `Quantity to send ${material}` });
const sendButton = () => main().getByRole('button', { name: 'Send material' });
const dialog = () => screen.getByRole('dialog', { name: 'Send material for complementary order #3?' });
const confirmButton = () => within(dialog()).getByRole('button', { name: 'Send material' });
const goBack = () => within(dialog()).getByRole('button', { name: 'Go back' });

/** The rows of the line table as their cells' text, the heading row left out. */
function tableRows(): string[][] {
  const table = main().getByRole('table', { name: 'Materials for complementary order #3' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? ''));
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...view.container.querySelectorAll('main .msg--error p')].map((line) => line.textContent);
}

/** The message under a row's input ("Error: " is the stylesheet's, design 17.5); null when there is none. */
const errorUnder = (itemId: number) => document.getElementById(`quantity-${itemId}-error`)?.textContent ?? null;

/** The sends made, as their bodies (the raw JSON text). */
function sendBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => init?.method === 'POST' && String(input).endsWith('/send'))
    .map(([, init]) => String(init?.body));
}

/** The GET requests made, as their addresses, sign-in left out. */
function reads(): string[] {
  return fetchStub.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') === 'GET')
    .map(([input]) => String(input))
    .filter((address) => !address.includes('/auth/'))
    // AC-49.5 (T-059): the frame reads a Manager's unread count on every screen opened; that read is the frame's, not
    // this screen's, so it is left out and the screen's own reads stay exact.
    .filter((address) => address !== '/api/v1/notifications?unreadOnly=true&page=1&pageSize=1');
}

/** Types the quantities, opens the dialog and waits for it. */
async function typeAndOpenDialog(cheese: string, starch: string) {
  const user = userEvent.setup();
  await user.type(quantity('Cheese'), cheese);
  await user.type(quantity('Potato starch'), starch);
  await user.click(sendButton());
  await screen.findByRole('dialog', { name: 'Send material for complementary order #3?' });
  return user;
}

// Each test may take 30 seconds rather than Vitest's default: each waits for screens to open and read, and on a busy
// machine that is slow. A `findBy` waits up to 10 seconds (src/testSetup.ts), so a slow wait is reported as what it is.
describe('Send complementary order (US-47, design 16.13)', { timeout: 30_000 }, () => {
  // AC-47.1: 'On an Approved complementary order, Send material opens a form with one row per line: material, unit,
  // requested amount, accepted range, current Warehouse stock and an empty quantity field.' Design 16.13: back link
  // "Back to complementary order #3", title "Send complementary order #3", sub-line "For order #12", the six columns,
  // "Send material" (primary); the calls are the record and one `GET /stock/{itemId}` per line (decision #232). Design
  // 19: the input is named by its column heading plus the material.
  it('AC-47.1: shows a row per line with the unit, requested amount, range, Warehouse stock and an empty quantity', async () => {
    await openForm();

    await waitFor(() => expect(document.title).toBe(expectedTitle('Send complementary order #3')));
    expect(main().getByRole('link', { name: 'Back to complementary order #3' }).getAttribute('href')).toBe(
      '/complementary-orders/3',
    );
    expect(document.querySelector('main .page-head .sub')?.textContent).toBe('For order #12');
    const table = main().getByRole('table', { name: 'Materials for complementary order #3' });
    expect(within(table).getAllByRole('columnheader').map((heading) => heading.textContent)).toEqual([
      'Material',
      'Unit',
      'Requested',
      'Accepted range',
      'Warehouse now',
      'Quantity to send',
    ]);
    expect(tableRows()).toEqual([
      ['Cheese', 'kg', '20 kg', '19.6 to 20.4 kg', '200 kg', ''],
      ['Potato starch', 'kg', '2.5 kg', '2.45 to 2.55 kg', '485 kg', ''],
    ]);
    // The input: empty, a number pad on phones (design 12.7), named by heading and material; the unit has its own
    // column, so the input has no description until it has a message.
    const cheese = quantity('Cheese');
    expect(cheese.value).toBe('');
    expect(cheese.getAttribute('inputmode')).toBe('decimal');
    expect(cheese.getAttribute('aria-labelledby')).toBe('send-complementary-col-quantity material-3');
    expect(cheese.getAttribute('aria-describedby')).toBeNull();
    // Design 20.3: on a phone each cell shows its heading above it.
    const firstRow = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(within(firstRow).getAllByRole('cell').map((cell) => cell.getAttribute('data-label'))).toEqual([
      'Material',
      'Unit',
      'Requested',
      'Accepted range',
      'Warehouse now',
      'Quantity to send',
    ]);
    expect(sendButton().className).toBe('btn btn--primary');
    expect(main().queryByText('Warehouse stock could not be loaded. You can still send; the API checks the stock.')).toBeNull();
    expect(new Set(reads())).toEqual(new Set(['/api/v1/complementary-orders/3', '/api/v1/stock/3', '/api/v1/stock/5']));
  });

  // AC-47.1: 'Every row must be filled.' Design 16.13, 18.3: an empty row shows "Enter a quantity for Cheese." under the
  // row and in the message area, which takes focus (design 12.4). F-7: "1,5" shows "Enter a number such as 995 or
  // 995.5." under its row. Nothing is sent and the input stays.
  it('AC-47.1, F-7: refuses an empty row and a malformed number on the screen, and sends nothing', async () => {
    const view = await openForm();
    const user = userEvent.setup();

    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Enter a quantity for Cheese.', 'Enter a quantity for Potato starch.']);
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder(3)).toBe('Enter a quantity for Cheese.');
    expect(errorUnder(5)).toBe('Enter a quantity for Potato starch.');
    expect(quantity('Cheese').getAttribute('aria-invalid')).toBe('true');
    expect(quantity('Cheese').getAttribute('aria-describedby')).toBe('quantity-3-error');
    expect(view.container.querySelector('main .msg__lead')).toBeNull();

    await user.type(quantity('Cheese'), '20');
    await user.type(quantity('Potato starch'), '1,5');
    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(errorUnder(3)).toBeNull();
    expect(errorUnder(5)).toBe('Enter a number such as 995 or 995.5.');
    expect(quantity('Potato starch').value).toBe('1,5');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sendBodies()).toEqual([]);
  });

  // AC-47.1: 'Sending asks for confirmation (F-5). On success the complementary order shows Sent.' Design 16.13 and
  // 18.6: the dialog "Send material for complementary order #3?", its body and table ("Cheese 20 kg"); focus on Go back,
  // which sends nothing. The body is one `{ itemId, quantity }` per line in line order with the typed digits (US-18).
  // F-3: busy until the answer; a second press sends nothing. F-4, design 16.13: the detail replaces the form's history
  // entry, Sent, with "Complementary order #3 is now Sent." and the sent quantities.
  it('AC-47.1, F-3, F-5: confirms in a dialog, sends one request, and opens the record Sent', async () => {
    let answerSend: (response: Response) => void = () => {};
    const held = new Promise<Response>((resolve) => {
      answerSend = resolve;
    });
    await openForm({ sends: [() => held] });
    const user = await typeAndOpenDialog('20.000', '2.5');

    expect(within(dialog()).getByText('These quantities leave the Warehouse for production storage. This cannot be undone.')).toBeTruthy();
    const listed = within(within(dialog()).getByRole('table', { name: 'Quantities to send' }))
      .getAllByRole('row')
      .map((row) => within(row).queryAllByRole('cell').map((cell) => cell.textContent));
    expect(listed).toEqual([[], ['Cheese', '20 kg'], ['Potato starch', '2.5 kg']]);
    expect(document.activeElement).toBe(goBack());

    // F-5: Go back sends nothing; focus returns to the button that opened the dialog; the input stays.
    await user.click(goBack());
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(sendButton()));
    expect(sendBodies()).toEqual([]);
    expect(quantity('Cheese').value).toBe('20.000');

    // F-3: two presses while the request runs send one request.
    await user.click(sendButton());
    const historyLength = window.history.length;
    await user.click(confirmButton());
    await user.click(confirmButton());
    expect(confirmButton().getAttribute('aria-disabled')).toBe('true');
    answerSend(answer(200, sent));

    await screen.findByRole('heading', { level: 1, name: 'Complementary order #3 Sent' });
    expect(sendBodies()).toEqual(['{"lines":[{"itemId":3,"quantity":20.000},{"itemId":5,"quantity":2.5}]}']);
    expect(currentAddress()).toBe('/complementary-orders/3');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() =>
      expect(document.querySelector('.msg--success .msg__body')?.textContent).toBe('Complementary order #3 is now Sent.'),
    );
    // AC-47.1: the detail's Sent column shows what was sent (the detail's own table, design 16.12).
    const materials = screen.getByRole('table', { name: 'Materials requested on complementary order #3' });
    expect(within(materials).getAllByRole('row').slice(1).map((row) => row.lastElementChild?.textContent)).toEqual([
      '20.4 kg',
      '2.5 kg',
    ]);
  });

  // AC-47.2: 'Example (AC-18.2): requested 20 kg; 20.4 kg is accepted; 20.401 kg is refused with the API's range message
  // next to the row.' The stub answers as the API does (AC-18.1: limits included): 20.401 is refused with `400`
  // `send-out-of-range` naming body line 0, which lands in the dialog, then at the top and under the Cheese row only,
  // input kept; 20.4 is then accepted and the record opens Sent.
  it('AC-47.2: refuses 20.401 kg under the Cheese row, then accepts 20.4 kg', async () => {
    const range = 'Cheese: send must be between 19.6 and 20.4 kg (requested 20 kg).';
    const answerLikeTheApi = (body: string) =>
      body.includes('"quantity":20.401')
        ? refusal(400, 'send-out-of-range', range, { 'lines[0].quantity': [range] })
        : answer(200, sent);
    const view = await openForm({ sends: [answerLikeTheApi, answerLikeTheApi] });
    const user = await typeAndOpenDialog('20.401', '2.5');
    await user.click(confirmButton());

    // In the dialog, which stays open with "Nothing was changed." and the message word for word (design 12.5).
    await within(dialog()).findByText(range);
    expect(within(dialog()).getByText('Nothing was changed.')).toBeTruthy();

    // Closed: at the top (focused) and under the Cheese row only; every input kept.
    await user.click(goBack());
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', range]));
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder(3)).toBe(range);
    expect(errorUnder(5)).toBeNull();
    expect(quantity('Cheese').getAttribute('aria-invalid')).toBe('true');
    expect([quantity('Cheese').value, quantity('Potato starch').value]).toEqual(['20.401', '2.5']);
    expect(currentAddress()).toBe('/complementary-orders/3/send');

    // 20.4 kg, the upper limit, is accepted.
    await user.clear(quantity('Cheese'));
    await user.type(quantity('Cheese'), '20.4');
    await user.click(sendButton());
    await user.click(confirmButton());
    await screen.findByRole('heading', { level: 1, name: 'Complementary order #3 Sent' });
    expect(sendBodies()).toEqual([
      '{"lines":[{"itemId":3,"quantity":20.401},{"itemId":5,"quantity":2.5}]}',
      '{"lines":[{"itemId":3,"quantity":20.4},{"itemId":5,"quantity":2.5}]}',
    ]);
  });

  // AC-47.3: 'Other refusals follow F-1, for example not enough Warehouse stock (AC-18.4) or a status other than
  // Approved (AC-18.3).' Design 16.13's examples, word for word; no row is named, so the message is at the top only,
  // with "Nothing was changed." first, and every input kept.
  it.each([
    ['insufficient-stock', 'Not enough stock: Cheese in Warehouse has 15 kg.'],
    ['not-approved', 'Complementary order #3 is Sent. Only an Approved complementary order can be sent.'],
  ])('AC-47.3: shows the %s refusal word for word, input kept', async (code, detail) => {
    const view = await openForm({ sends: [() => refusal(409, code, detail)] });
    const user = await typeAndOpenDialog('20', '2.5');
    await user.click(confirmButton());
    await within(dialog()).findByText(detail);

    await user.click(goBack());
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect([errorUnder(3), errorUnder(5)]).toEqual([null, null]);
    expect([quantity('Cheese').value, quantity('Potato starch').value]).toEqual(['20', '2.5']);
    expect(currentAddress()).toBe('/complementary-orders/3/send');
  });

  // AC-47.1, F-7, decision #325 d: the dialog shows a 4th decimal rounded ("20.0004" reads "20 kg"), for display only;
  // the request carries the typed digits and the API answers with its own rule, under the row.
  it('AC-47.1, F-7: rounds a 4th decimal in the dialog only, and sends the typed digits', async () => {
    const decimals = 'Quantity can have at most 3 decimal places.';
    await openForm({ sends: [() => refusal(400, 'validation', decimals, { 'lines[0].quantity': [decimals] })] });
    const user = await typeAndOpenDialog('20.0004', '2.5');

    const listed = within(within(dialog()).getByRole('table', { name: 'Quantities to send' })).getAllByRole('row');
    expect(within(listed[1] as HTMLElement).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Cheese', '20 kg']);
    await user.click(confirmButton());
    await within(dialog()).findByText(decimals);
    expect(sendBodies()).toEqual(['{"lines":[{"itemId":3,"quantity":20.0004},{"itemId":5,"quantity":2.5}]}']);
    await user.click(goBack());
    expect(errorUnder(3)).toBe(decimals);
  });

  // Decision #214, design 16.13 and 18.1: 'Warehouse now' fails to load for a line: that cell shows "-" and the screen
  // says "Warehouse stock could not be loaded. You can still send; the API checks the stock." The form still sends.
  it('decision #214: shows "-" for stock that could not be read, says so once, and still sends', async () => {
    await openForm({
      stock: (itemId) => (itemId === 5 ? new Response('', { status: 500 }) : answer(200, stockOf[itemId])),
      sends: [() => answer(200, sent)],
    });

    expect(main().getByText('Warehouse stock could not be loaded. You can still send; the API checks the stock.')).toBeTruthy();
    expect(tableRows().map((row) => row[4])).toEqual(['200 kg', '-none']);
    const user = await typeAndOpenDialog('20', '2.5');
    await user.click(confirmButton());
    await screen.findByRole('heading', { level: 1, name: 'Complementary order #3 Sent' });
    expect(sendBodies()).toHaveLength(1);
  });

  // F-12, design 16.34: an unknown number shows "Complementary order not found", the API's message and "See all
  // complementary orders"; no stock is read.
  it('F-12: shows "Complementary order not found" for a record that does not exist', async () => {
    await signInAs(stubs, ['Warehouse']);
    answerApi({ record: () => refusal(404, 'not-found', 'Complementary order #3 not found.') });
    openAt('/complementary-orders/3/send');

    expect(await screen.findByRole('heading', { level: 1, name: 'Complementary order not found' })).toBeTruthy();
    expect(screen.getByText('Complementary order #3 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all complementary orders' }).getAttribute('href')).toBe(
      '/complementary-orders',
    );
    expect(new Set(reads())).toEqual(new Set(['/api/v1/complementary-orders/3']));
  });

  // Design 12.11, F-2: a failed read shows the message and Try again, and no form; Try again reads again and shows it.
  it('F-2: shows a failed read with Try again, and the form once it is read', async () => {
    let failing = true;
    await signInAs(stubs, ['Warehouse']);
    answerApi({ record: () => (failing ? Promise.reject(new TypeError('Failed to fetch')) : answer(200, approved)) });
    openAt('/complementary-orders/3/send');

    expect(await screen.findByText(noAnswerText)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    failing = false;
    await userEvent.setup().click(main().getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('textbox', { name: 'Quantity to send Cheese' })).toBeTruthy();
  });
});

describe('Send complementary order, who and when (F-11, design 16.13)', { timeout: 30_000 }, () => {
  // F-11, PRD 4.2, design 16.13 ("W, M"): a Warehouse or Manager user, or one with Warehouse among several roles, gets
  // the form on an Approved record.
  it.each<[Role[]]>([[['Warehouse']], [['Manager']], [['Warehouse', 'Production']]])(
    'F-11: %j users get the form on an Approved record',
    async (roles) => {
      await openForm({}, roles);

      expect(sendButton()).toBeTruthy();
    },
  );

  // F-11, AC-36.2, AC-18.5: a user whose roles do not include Warehouse or Manager (Production only, Seller) gets "Not
  // allowed" from the frame, and nothing is requested beyond the sign-in.
  it.each<[Role[]]>([[['Production']], [['Seller']]])('F-11: %j users see Not allowed and nothing is requested', async (roles) => {
    await signInAs(stubs, roles);
    openAt('/complementary-orders/3/send');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(fetchStub).toHaveBeenCalledOnce();
  });

  // F-11, AC-18.3, decision #214, design 16.13: 'Approved only (otherwise "Only an Approved complementary order can be
  // sent." with a link back)'. Every other status shows the sentence under the back link, and no form; no stock is read.
  it.each(Object.keys(notApproved) as (keyof typeof notApproved)[])(
    'F-11: a %s record shows the message and the link back, and no form',
    async (status) => {
      await signInAs(stubs, ['Manager']);
      answerApi({ record: () => answer(200, notApproved[status]) });
      openAt('/complementary-orders/3/send');

      expect(await main().findByText('Only an Approved complementary order can be sent.')).toBeTruthy();
      expect(main().getByRole('link', { name: 'Back to complementary order #3' }).getAttribute('href')).toBe(
        '/complementary-orders/3',
      );
      expect(document.querySelector('main .page-head .sub')?.textContent).toBe('For order #12');
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(main().queryByRole('button', { name: 'Send material' })).toBeNull();
      expect(new Set(reads())).toEqual(new Set(['/api/v1/complementary-orders/3']));
    },
  );
});

describe('sendComplementaryOrder (src/api/complementaryOrders.ts)', () => {
  /** The typed digits as the forms hand them over (F-7). */
  function typed(text: string): ExactDecimal {
    const value = parseTypedDecimal(text);
    if (value === null) {
      throw new Error(`Not a number: ${text}`);
    }
    return value;
  }

  // AC-47.1, AC-18.1, design 5.8: one `POST /complementary-orders/{number}/send`, signed in, with `{ lines: [{ itemId,
  // quantity }] }` in the given order and each quantity's typed digits written as a bare JSON number (architecture 16:
  // "20.400" keeps its zeros); the `200` answer is the record, Sent.
  it('AC-47.1: posts the lines with the typed digits and answers the record as sent', async () => {
    await signInAs(stubs, ['Warehouse']);
    fetchStub.mockResolvedValueOnce(answer(200, sent));

    const result = await sendComplementaryOrder(3, [
      { itemId: 3, quantity: typed('20.400') },
      { itemId: 5, quantity: typed('2.5') },
    ]);

    const [input, init] = fetchStub.mock.calls.at(-1) ?? [];
    expect(String(input)).toBe('/api/v1/complementary-orders/3/send');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token-123');
    expect(String(init?.body)).toBe('{"lines":[{"itemId":3,"quantity":20.400},{"itemId":5,"quantity":2.5}]}');
    expect(result.ok && result.data.status).toBe('Sent');
  });

  // AC-47.2, F-1: a refusal comes back as a failure with the API's code, words and field messages, never as data.
  it('AC-47.2: answers a range refusal as a failure with the API code and message', async () => {
    const range = 'Cheese: send must be between 19.6 and 20.4 kg (requested 20 kg).';
    await signInAs(stubs, ['Warehouse']);
    fetchStub.mockResolvedValueOnce(refusal(400, 'send-out-of-range', range, { 'lines[0].quantity': [range] }));

    const result = await sendComplementaryOrder(3, [{ itemId: 3, quantity: typed('20.401') }]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.failure).toMatchObject({ kind: 'refused', status: 400, code: 'send-out-of-range', detail: range });
    }
  });
});
