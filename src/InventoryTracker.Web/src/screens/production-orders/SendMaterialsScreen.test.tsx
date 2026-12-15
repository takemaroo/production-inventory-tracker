import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { noAnswerText } from '../../api/http';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Send materials (US-42: AC-42.1 to AC-42.5; F-1, F-3, F-4, F-5, F-7; design 16.8, 12.4, 12.5, 19,
// 20.3; decisions #214, #232). The whole front end is drawn at /production-orders/12/send (router, frame, session, the
// real request function); the API is a stubbed fetch, never a real network. The browser's modal dialog is the test
// stand-in of src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/**
 * A decimal exactly as the API writes it, for example "1000.000": JSON.rawJSON makes JSON.stringify write the text as
 * that bare number, so the screen receives what the API really sends (architecture 16, "Exact decimals").
 */
const exact = (text: string) => JSON.rawJSON(text);

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };

/** The figures of a line that are not known until the order is sent or completed (design 5.7). */
const unsent = {
  leftoverApplied: null,
  warehouseSend: null,
  complementarySends: null,
  carriedLeftover: null,
  leftoverEntered: null,
  leftoverRemaining: null,
  actualUsage: null,
  requiredForActualOutput: null,
  usageVariance: null,
  usageVariancePercent: null,
  usageVarianceAboveTolerance: null,
};

/** A Created order line with its estimate (AC-13.2, D-5, D-7), every figure as the API writes it. */
function createdLine(itemId: number, itemName: string, planned: string, leftover: string, nominal: string, low: string, high: string) {
  return {
    itemId,
    itemName,
    unit: 'kg',
    amountPerUnit: exact('1.000000'),
    plannedAmount: exact(planned),
    estimate: {
      leftoverApplied: exact(leftover),
      nominalSend: exact(nominal),
      sendRangeMin: exact(low),
      sendRangeMax: exact(high),
      tolerancePercent: exact('2.00'),
    },
    ...unsent,
  };
}

/** A Created order (design 5.7) with these lines. */
function createdOrder(lines: readonly object[], number = 12) {
  return {
    number,
    finishedProductId: 7,
    finishedProductName: 'Shredded cheese 1 kg bag',
    unit: 'Bag',
    orderedQuantity: 1000,
    status: 'Created',
    createdAt: '2026-11-11T08:00:00Z',
    createdBy: maria,
    producedQuantity: null,
    outputVariance: null,
    outputVariancePercent: null,
    toleranceAtCompletionPercent: null,
    completionReason: null,
    cancellationReason: null,
    lines,
    complementaryOrders: [],
    history: [{ status: 'Created', at: '2026-11-11T08:00:00Z', by: maria, note: null }],
  };
}

/**
 * AC-42.3, AC-15.3: order #12 for 1,000 Bag with 5 kg of free Cheese leftover: Cheese planned 1,000 kg, leftover applied
 * 5 kg, nominal send 995 kg, range 975 to 1,015 kg; and the mockup's Potato starch, 15 kg, range 14.7 to 15.3 kg.
 */
const order12 = createdOrder([
  createdLine(3, 'Cheese', '1000.000', '5.000', '995.000', '975.000', '1015.000'),
  createdLine(4, 'Potato starch', '15.000', '0.000', '15.000', '14.700', '15.300'),
]);

/** AC-42.2: order #12 as the send answers it and the detail then reads it: InProduction, with the send figures. */
const sentOrder12 = {
  ...order12,
  status: 'InProduction',
  lines: [
    { ...order12.lines[0], estimate: null, leftoverApplied: exact('5.000'), warehouseSend: exact('995.000'), complementarySends: exact('0.000'), carriedLeftover: exact('0.000') },
    { ...order12.lines[1], estimate: null, leftoverApplied: exact('0.000'), warehouseSend: exact('15.000'), complementarySends: exact('0.000'), carriedLeftover: exact('0.000') },
  ],
  history: [...order12.history, { status: 'InProduction', at: '2026-11-11T09:00:00Z', by: maria, note: null }],
};

/** A material's stock as `GET /stock/{itemId}` answers it (design 5.5). */
function stockRow(itemId: number, itemName: string, warehouse: string) {
  return {
    itemId,
    itemName,
    itemType: 'RawMaterial',
    unit: 'kg',
    warehouse: exact(warehouse),
    productionStorage: exact('5.000'),
    openDemand: exact('0.000'),
    committedToOrder: exact('0.000'),
    committedOrderNumber: null,
    pendingReturns: exact('0.000'),
    freeLeftover: exact('5.000'),
  };
}

/** Design 16.8's example: Cheese 1,200 kg and Potato starch 500 kg in the Warehouse. */
const stockOf: Record<number, object> = { 3: stockRow(3, 'Cheese', '1200.000'), 4: stockRow(4, 'Potato starch', '500.000') };

/** A refusal as the API writes it (design 6, 7.2). */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What {@link answerApi} answers. */
interface Answers {
  /** The order read, before any send succeeded. */
  readonly order?: () => Response | Promise<Response>;
  /** `GET /stock/{itemId}`; by default design 16.8's figures. */
  readonly stock?: (itemId: number) => Response | Promise<Response>;
  /** Each `POST .../send`, in turn. */
  readonly sends?: (() => Response | Promise<Response>)[];
  /** `GET /stock?...` pages, for orders of more than 10 lines (decision #232). */
  readonly stockPage?: (page: number) => Response;
}

/**
 * Answers order #12's read, its materials' stock and its sends. After a successful send the order read answers the
 * order as sent (what the detail then shows). Any other request fails the test.
 */
function answerApi({ order = () => answer(200, order12), stock, sends = [], stockPage }: Answers = {}) {
  let sent = false;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/production-orders\/\d+$/.test(address)) {
      return sent ? answer(200, sentOrder12) : order();
    }
    const single = /^\/api\/v1\/stock\/(\d+)$/.exec(address);
    if (method === 'GET' && single !== null) {
      const itemId = Number(single[1]);
      return stock !== undefined ? stock(itemId) : answer(200, stockOf[itemId]);
    }
    const page = /^\/api\/v1\/stock\?itemType=RawMaterial&page=(\d+)&pageSize=100$/.exec(address);
    if (method === 'GET' && page !== null && stockPage !== undefined) {
      return stockPage(Number(page[1]));
    }
    if (method === 'POST' && /^\/api\/v1\/production-orders\/\d+\/send$/.test(address)) {
      const next = sends.shift();
      if (next !== undefined) {
        const response = await next();
        sent = response.ok;
        return response;
      }
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in (a Warehouse user unless given), answers the API, opens the form and waits for its rows. */
async function openForm(answers: Answers = {}, roles: Parameters<typeof signInAs>[1] = ['Warehouse']) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt('/production-orders/12/send');
  await screen.findByRole('heading', { level: 1, name: 'Send materials for order #12' });
  await screen.findByRole('textbox', { name: 'Quantity to send Cheese' });
  return view;
}

const main = () => within(screen.getByRole('main'));
const quantity = (material: string) => screen.getByRole<HTMLInputElement>('textbox', { name: `Quantity to send ${material}` });
const sendButton = () => main().getByRole('button', { name: 'Send materials' });
const dialog = () => screen.getByRole('dialog', { name: 'Send materials for order #12?' });
const confirmButton = () => within(dialog()).getByRole('button', { name: 'Send materials' });

/** The rows of the line table as their cells' text, the heading row left out. */
function tableRows(): string[][] {
  const table = main().getByRole('table', { name: 'Materials for order #12' });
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

/** The GET requests made, as their addresses. */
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
  await screen.findByRole('dialog', { name: 'Send materials for order #12?' });
  return user;
}

// Each test may take 30 seconds rather than Vitest's 5 (the 500-line test has more): a test here waits for several
// screens to open and read, and on a busy machine (`scripts\test.ps1`) one took 3.5 s. A `findBy` waits up to 10 seconds
// (src/testSetup.ts), so the test's own limit must be above that for a slow wait to be reported as what it is.
describe('Send materials (US-42, design 16.8)', { timeout: 30_000 }, () => {
  // AC-42.1: 'On a Created order, Send materials opens a form with one row per order line: material, unit, planned
  // amount, estimated leftover applied, nominal send, accepted range, the material's current Warehouse stock, and an
  // empty quantity field.' Design 16.8: the back link, title, sub-line with the Created badge and the instruction line;
  // the input is named by its column heading plus the material ("Quantity to send, Cheese"); the calls are the order and
  // one `GET /stock/{itemId}` per material (decision #232, at most 10 materials).
  it('AC-42.1: shows a row per line with the plan, the estimate, the Warehouse stock now and an empty quantity', async () => {
    await openForm();

    await waitFor(() => expect(document.title).toBe(expectedTitle('Send materials for order #12')));
    expect(main().getByRole('link', { name: 'Back to order #12' }).getAttribute('href')).toBe('/production-orders/12');
    expect(document.querySelector('main .sub')?.textContent).toBe(
      'Shredded cheese 1 kg bag, 1,000 Bag ordered, Created',
    );
    expect(
      main().getByText(
        'Enter what you weighed out for each material, 0 if none is sent. The ranges are the estimate from when this ' +
          'form opened; the API checks them again when you send.',
      ),
    ).toBeTruthy();
    const table = main().getByRole('table', { name: 'Materials for order #12' });
    expect(within(table).getAllByRole('columnheader').map((heading) => heading.textContent)).toEqual([
      'Material',
      'Planned',
      'Leftover applied (estimate)',
      'Nominal send',
      'Accepted range',
      'Warehouse now',
      'Quantity to send',
    ]);
    expect(tableRows()).toEqual([
      ['Cheese', '1,000 kg', '5 kg', '995 kg', '975 to 1,015 kg', '1,200 kg', 'kg'],
      ['Potato starch', '15 kg', '0 kg', '15 kg', '14.7 to 15.3 kg', '500 kg', 'kg'],
    ]);
    // The input: empty, a number pad on phones (design 12.7), the unit beside it and read after it.
    const cheese = quantity('Cheese');
    expect(cheese.value).toBe('');
    expect(cheese.getAttribute('inputmode')).toBe('decimal');
    expect(cheese.getAttribute('aria-labelledby')).toBe('send-col-quantity material-3');
    expect(document.getElementById(cheese.getAttribute('aria-describedby') ?? '')?.textContent).toBe('kg');
    // Design 20.3: on a phone each figure shows its heading above it.
    const firstRow = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(within(firstRow).getAllByRole('cell').map((cell) => cell.getAttribute('data-label'))).toEqual([
      'Material',
      'Planned',
      'Leftover applied (estimate)',
      'Nominal send',
      'Accepted range',
      'Warehouse now',
      'Quantity to send',
    ]);
    expect(sendButton().className).toBe('btn btn--primary');
    expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12', '/api/v1/stock/3', '/api/v1/stock/4']));
  });

  // AC-42.1: 'Every row must be filled, 0 included; an empty row shows "Enter a quantity for Cheese (0 if none is
  // sent)." and nothing is sent.' Design 16.8: under the row and in the message area, which takes focus (design 12.4).
  // F-7: "1,5" shows "Enter a number such as 995 or 995.5." under its row. A row with 0 passes.
  it('AC-42.1, F-7: refuses an empty row and a malformed number on the screen, accepts 0, and sends nothing', async () => {
    const view = await openForm();
    const user = userEvent.setup();

    await user.click(sendButton());
    expect(areaLines(view)).toEqual([
      'Enter a quantity for Cheese (0 if none is sent).',
      'Enter a quantity for Potato starch (0 if none is sent).',
    ]);
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder(3)).toBe('Enter a quantity for Cheese (0 if none is sent).');
    expect(errorUnder(4)).toBe('Enter a quantity for Potato starch (0 if none is sent).');
    expect(quantity('Cheese').getAttribute('aria-invalid')).toBe('true');
    expect(quantity('Cheese').getAttribute('aria-describedby')).toBe('quantity-3-error quantity-3-unit');
    expect(view.container.querySelector('main .msg__lead')).toBeNull();

    // 0 is a quantity (AC-15.4); "1,5" is not a number the API can read (F-7).
    await user.type(quantity('Cheese'), '0');
    await user.type(quantity('Potato starch'), '1,5');
    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(errorUnder(3)).toBeNull();
    expect(errorUnder(4)).toBe('Enter a number such as 995 or 995.5.');
    expect(quantity('Potato starch').value).toBe('1,5');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sendBodies()).toEqual([]);
  });

  // AC-42.2: 'Sending asks for confirmation (F-5) with each material and quantity listed. Confirming sends one request
  // (US-15). On success the order detail shows InProduction, with leftover applied, warehouse send and carried leftover
  // filled in.' Design 16.8: the dialog's title, body and table ("Cheese 995 kg"); focus on Go back, which sends
  // nothing; the body is one `{ itemId, quantity }` per line in line order with the typed digits; the detail replaces
  // the form's history entry, with "Order #12 is now InProduction." (F-4, design 18.5). F-3: busy until the answer, and
  // a second press sends nothing.
  it('AC-42.2, F-3, F-5: confirms in a dialog, sends one request, and opens the order InProduction', async () => {
    let answerSend: (response: Response) => void = () => {};
    const held = new Promise<Response>((resolve) => {
      answerSend = resolve;
    });
    await openForm({ sends: [() => held] });
    const user = await typeAndOpenDialog('995', '15.000');

    // F-5: the dialog lists what will be sent; focus starts on Go back, so a stray Enter never confirms.
    expect(within(dialog()).getByText('These quantities leave the Warehouse for production storage. This cannot be undone.')).toBeTruthy();
    const listed = within(within(dialog()).getByRole('table', { name: 'Quantities to send' }))
      .getAllByRole('row')
      .map((row) => within(row).queryAllByRole('cell').map((cell) => cell.textContent));
    expect(listed).toEqual([[], ['Cheese', '995 kg'], ['Potato starch', '15 kg']]);
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));

    // F-5: Go back sends nothing; focus returns to the button that opened the dialog; the input stays.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(sendButton()));
    expect(sendBodies()).toEqual([]);
    expect(quantity('Cheese').value).toBe('995');

    // F-3: two presses while the request runs send one request.
    await user.click(sendButton());
    const historyLength = window.history.length;
    await user.click(confirmButton());
    await user.click(confirmButton());
    expect(confirmButton().getAttribute('aria-disabled')).toBe('true');
    answerSend(answer(200, sentOrder12));

    await screen.findByRole('heading', { level: 1, name: 'Order #12 InProduction' });
    expect(sendBodies()).toEqual(['{"lines":[{"itemId":3,"quantity":995},{"itemId":4,"quantity":15.000}]}']);
    expect(currentAddress()).toBe('/production-orders/12');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() =>
      expect(document.querySelector('.msg--success .msg__body')?.textContent).toBe('Order #12 is now InProduction.'),
    );
    // AC-42.2: leftover applied, warehouse send and carried leftover filled in on the detail (design 16.7's Sent group).
    const sentGroups = [...document.querySelectorAll('.groups > div')].filter((group) => group.textContent?.startsWith('Sent'));
    expect(sentGroups.map((group) => group.textContent)).toEqual([
      'SentLeftover applied5 kgWarehouse send995 kgComplementary sends0 kgCarried leftover0 kg',
      'SentLeftover applied0 kgWarehouse send15 kgComplementary sends0 kgCarried leftover0 kg',
    ]);
  });

  // AC-42.2, F-7, design 12.7 (T-053 review): the dialog shows each quantity as F-7 shows quantities, at most 3
  // decimals, so "995.0004" reads "995 kg" there; that rounding is for display only. The request carries the typed
  // digits, 995.0004, and the API answers with its own rule (AC-15.8: more than 3 decimal places), under the row.
  it('AC-42.2, F-7: rounds a 4th decimal in the dialog only, and sends the typed digits', async () => {
    const decimals = 'Quantity can have at most 3 decimal places.';
    await openForm({ sends: [() => refusal(400, 'validation', decimals, { 'lines[0].quantity': [decimals] })] });
    const user = await typeAndOpenDialog('995.0004', '15');

    const listed = within(within(dialog()).getByRole('table', { name: 'Quantities to send' })).getAllByRole('row');
    expect(within(listed[1] as HTMLElement).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      'Cheese',
      '995 kg',
    ]);
    await user.click(confirmButton());
    await within(dialog()).findByText(decimals);
    expect(sendBodies()).toEqual(['{"lines":[{"itemId":3,"quantity":995.0004},{"itemId":4,"quantity":15}]}']);
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(errorUnder(3)).toBe(decimals);
    expect(quantity('Cheese').value).toBe('995.0004');
  });

  // AC-42.3: 'A send of 1,015.001 kg is refused: "Cheese: send must be between 975 and 1,015 kg (planned 1,000 kg,
  // leftover applied 5 kg)." appears at the top and next to the Cheese row, and nothing changes.' Design 16.8: in the
  // dialog first, and once it is closed at the top of the form and under the named row, the input kept. The API names
  // the row by its body position (`lines[0].quantity`).
  it('AC-42.3: shows the range refusal in the dialog, then at the top and under the Cheese row, input kept', async () => {
    const range = 'Cheese: send must be between 975 and 1,015 kg (planned 1,000 kg, leftover applied 5 kg).';
    const view = await openForm({
      sends: [() => refusal(400, 'send-out-of-range', range, { 'lines[0].quantity': [range] })],
    });
    const user = await typeAndOpenDialog('1015.001', '15');
    await user.click(confirmButton());

    // In the dialog, which stays open with "Nothing was changed." and the message word for word (design 12.5).
    await within(dialog()).findByText(range);
    expect(within(dialog()).getByText('Nothing was changed.')).toBeTruthy();
    expect(sendBodies()).toEqual(['{"lines":[{"itemId":3,"quantity":1015.001},{"itemId":4,"quantity":15}]}']);

    // Closed: at the top of the form (focused) and under the Cheese row only; every input kept.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', range]));
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder(3)).toBe(range);
    expect(errorUnder(4)).toBeNull();
    expect(quantity('Cheese').getAttribute('aria-invalid')).toBe('true');
    expect([quantity('Cheese').value, quantity('Potato starch').value]).toEqual(['1015.001', '15']);
    expect(currentAddress()).toBe('/production-orders/12/send');
  });

  // AC-42.4: 'The other refusals follow F-1 with the input kept: another order in production (AC-15.10), not enough
  // Warehouse stock (AC-15.7), and an order no longer Created because someone else sent or cancelled it (AC-15.9).'
  // Design 16.8's examples, word for word; no row is named, so the message is at the top only.
  it.each([
    ['another-order-in-production', 'Order #11 is in production. Only one order can be in production at a time.'],
    ['insufficient-stock', 'Not enough stock: Cheese in Warehouse has 900 kg.'],
    ['already-sent', 'Materials have already been sent for this order. Raise a complementary order for more material.'],
    ['order-cancelled', 'This order is cancelled.'],
  ])('AC-42.4: shows the %s refusal word for word, input kept', async (code, detail) => {
    const view = await openForm({ sends: [() => refusal(409, code, detail)] });
    const user = await typeAndOpenDialog('995', '15');
    await user.click(confirmButton());
    await within(dialog()).findByText(detail);
    expect(within(dialog()).queryByRole('link', { name: 'See pending returns' })).toBeNull();

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect([errorUnder(3), errorUnder(4)]).toEqual([null, null]);
    expect([quantity('Cheese').value, quantity('Potato starch').value]).toEqual(['995', '15']);
    expect(main().queryByRole('link', { name: 'See pending returns' })).toBeNull();
  });

  // AC-42.4: 'a Pending return (AC-15.11; the message is followed by a link to the Returns list filtered to Pending)'.
  // Design 16.8: "See pending returns", to /returns?status=Pending, in the dialog and on the form once it is closed; it
  // goes when the next check replaces the message.
  it('AC-42.4: follows a pending-return refusal with "See pending returns"', async () => {
    const detail = 'Return #5 of Cheese is waiting to be received by the warehouse. Record it first.';
    const view = await openForm({ sends: [() => refusal(409, 'pending-return', detail)] });
    const user = await typeAndOpenDialog('995', '15');
    await user.click(confirmButton());

    await within(dialog()).findByText(detail);
    expect(within(dialog()).getByRole('link', { name: 'See pending returns' }).getAttribute('href')).toBe(
      '/returns?status=Pending',
    );
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect(main().getByRole('link', { name: 'See pending returns' }).getAttribute('href')).toBe('/returns?status=Pending');

    // A new check replaces the refusal, and its link goes with it.
    await user.clear(quantity('Cheese'));
    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Enter a quantity for Cheese (0 if none is sent).']);
    expect(main().queryByRole('link', { name: 'See pending returns' })).toBeNull();
  });

  // AC-42.5: 'The ranges on the form are the estimate when the form opened. If leftover changed in the meantime, the
  // API's message states the current range.' The refusal does not reload the order: the cell still shows the opening
  // estimate while the message states the API's current range.
  it('AC-42.5: keeps the opening estimate after a refusal that states another range', async () => {
    const current = 'Cheese: send must be between 980 and 1,020 kg (planned 1,000 kg, leftover applied 0 kg).';
    const view = await openForm({
      sends: [() => refusal(400, 'send-out-of-range', current, { 'lines[0].quantity': [current] })],
    });
    // The reads when the form opened (StrictMode in the tests, as in src/main.tsx, runs a screen's first read twice).
    const readsBefore = reads().length;
    const user = await typeAndOpenDialog('970', '15');
    await user.click(confirmButton());
    await within(dialog()).findByText(current);
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', current]));
    expect(tableRows()[0]?.[4]).toBe('975 to 1,015 kg');
    expect(reads()).toHaveLength(readsBefore);
  });

  // Decision #214, design 16.8: 'only for a Created order (any other status shows the detail's message "Materials can be
  // sent only while the order is Created." with a link back to the order'. No form, and no stock is read.
  it('decision #214: an order that is not Created shows the message and the link back, and no form', async () => {
    await signInAs(stubs, ['Manager']);
    answerApi({ order: () => answer(200, sentOrder12) });
    openAt('/production-orders/12/send');

    expect(await main().findByText('Materials can be sent only while the order is Created.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Back to order #12' }).getAttribute('href')).toBe('/production-orders/12');
    expect(document.querySelector('main .sub')?.textContent).toBe('Shredded cheese 1 kg bag, 1,000 Bag ordered, InProduction');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(main().queryByRole('button', { name: 'Send materials' })).toBeNull();
    expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12']));
  });

  // Decision #214, design 16.8: 'Warehouse now fails to load for a line: that cell shows "-" and the message area says
  // "Warehouse stock could not be loaded. You can still send; the API checks the stock."' The form still sends.
  it('decision #214: shows "-" for stock that could not be read, says so once, and still sends', async () => {
    await openForm({
      stock: (itemId) => (itemId === 4 ? new Response('', { status: 500 }) : answer(200, stockOf[itemId])),
      sends: [() => answer(200, sentOrder12)],
    });

    expect(main().getByText('Warehouse stock could not be loaded. You can still send; the API checks the stock.')).toBeTruthy();
    expect(tableRows().map((row) => row[5])).toEqual(['1,200 kg', '-none']);
    const user = await typeAndOpenDialog('995', '15');
    await user.click(confirmButton());
    await screen.findByRole('heading', { level: 1, name: 'Order #12 InProduction' });
    expect(sendBodies()).toHaveLength(1);
  });

  // F-12, AC-40.7, design 16.34: an unknown order shows "Order not found", the API's message and "See all production
  // orders"; no stock is read.
  it('F-12: shows "Order not found" for an order that does not exist', async () => {
    await signInAs(stubs, ['Warehouse']);
    answerApi({ order: () => refusal(404, 'not-found', 'Order #12 not found.') });
    openAt('/production-orders/12/send');

    expect(await screen.findByRole('heading', { level: 1, name: 'Order not found' })).toBeTruthy();
    expect(screen.getByText('Order #12 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all production orders' }).getAttribute('href')).toBe('/production-orders');
    expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12']));
  });

  // Design 12.11, F-2: a failed read shows the message and Try again, and no form; Try again reads again and shows it.
  it('F-2: shows a failed read with Try again, and the form once it is read', async () => {
    let failing = true;
    await signInAs(stubs, ['Warehouse']);
    answerApi({ order: () => (failing ? Promise.reject(new TypeError('Failed to fetch')) : answer(200, order12)) });
    openAt('/production-orders/12/send');

    expect(await screen.findByText(noAnswerText)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    failing = false;
    await userEvent.setup().click(main().getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('textbox', { name: 'Quantity to send Cheese' })).toBeTruthy();
  });

  // T-053's criterion, AC-55 and SEC-24's 500-line bodies (decision #123), decision #232: a 500-line order renders, its
  // stock is read in at most 5 requests (pages of 100, measured here and printed), and confirming sends one request
  // whose body carries every quantity's digits exactly as typed, in line order.
  it('renders a 500-line order, reads its stock in at most 5 requests, and sends the typed digits in one request', async () => {
    const lines = Array.from({ length: 500 }, (_, index) =>
      createdLine(1001 + index, `Material ${index + 1}`, '10.000', '0.000', '10.000', '9.800', '10.200'),
    );
    const stockRows = lines.map((line) => stockRow(line.itemId, line.itemName, '1000.000'));
    const big = createdOrder(lines);
    const started = performance.now();
    await signInAs(stubs, ['Warehouse']);
    answerApi({
      order: () => answer(200, big),
      stockPage: (page) =>
        answer(200, { items: stockRows.slice((page - 1) * 100, page * 100), page, pageSize: 100, totalCount: 500 }),
      sends: [() => answer(200, { ...sentOrder12, lines: [] })],
    });
    openAt('/production-orders/12/send');
    // The simulated page is far slower than a browser: alone this takes about 1.5 s, in the full parallel run about 8 s.
    // The limits only stop a test that hangs; the time is printed, and the browser's is measured in the T-053 report.
    await screen.findByRole('textbox', { name: 'Quantity to send Material 500' }, { timeout: 45_000 });
    const rendered = performance.now() - started;

    const inputs = main().getAllByRole<HTMLInputElement>('textbox');
    expect(inputs).toHaveLength(500);
    // Each opening read is the order, then its stock. StrictMode (as in src/main.tsx) runs a screen's first read twice
    // in tests and development, never in the built front end, so the stock requests are counted per order read.
    const stockReads = reads().filter((address) => address.startsWith('/api/v1/stock'));
    const orderReads = reads().filter((address) => address === '/api/v1/production-orders/12').length;
    const stockRequestsPerOpening = stockReads.length / orderReads;
    expect(stockRequestsPerOpening).toBeLessThanOrEqual(5);
    expect(new Set(stockReads)).toEqual(
      new Set([1, 2, 3, 4, 5].map((page) => `/api/v1/stock?itemType=RawMaterial&page=${page}&pageSize=100`)),
    );
    expect(tableRows()[499]?.[5]).toBe('1,000 kg');

    // Digits a JavaScript number would not keep: trailing zeros ("10.010" would go out as 10.01), and the API's largest
    // quantity, 999,999,999.999 (AC-08a).
    const typed = inputs.map((_, index) => (index === 0 ? '999999999.999' : `10.${String(index).padStart(3, '0')}`));
    inputs.forEach((input, index) => {
      // fireEvent.change sets the whole value at once; typing key by key into 500 fields would take minutes here.
      fireEvent.change(input, { target: { value: typed[index] } });
    });
    fireEvent.click(sendButton());
    await screen.findByRole('dialog', { name: 'Send materials for order #12?' });
    fireEvent.click(confirmButton());
    await screen.findByRole('heading', { level: 1, name: 'Order #12 InProduction' }, { timeout: 45_000 });

    const bodies = sendBodies();
    expect(bodies).toHaveLength(1);
    const expected = `{"lines":[${lines.map((line, index) => `{"itemId":${line.itemId},"quantity":${typed[index]}}`).join(',')}]}`;
    expect(bodies[0]).toBe(expected);
    expect(bodies[0]).toContain('{"itemId":1001,"quantity":999999999.999}');
    expect(bodies[0]).toContain('{"itemId":1011,"quantity":10.010}');
    printToTestOutput(
      `T-053: 500-line order: ${stockRequestsPerOpening} stock requests per opening (limit 5); form drawn in ` +
        `${rendered.toFixed(0)} ms in the test page, from sign-in to the last row.`,
    );
  }, 120_000);
});

/**
 * Writes a line to the output of the test run itself, as src/components/Picker.test.tsx does. Vitest runs tests in
 * Node.js, where `process.stdout` is that output; the front end's TypeScript settings know only the browser, so
 * `process` is reached through `globalThis`.
 */
function printToTestOutput(line: string): void {
  const node = globalThis as { process?: { stdout?: { write: (text: string) => void } } };
  node.process?.stdout?.write(`${line}\n`);
}
