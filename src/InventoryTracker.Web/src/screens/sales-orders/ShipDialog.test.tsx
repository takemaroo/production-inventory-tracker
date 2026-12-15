import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the ship dialog (US-53: AC-53.1 to AC-53.3; US-55's busy state; F-1, F-2, F-3, F-5; design 16.23,
// 12.4, 12.5; decisions #214, #232). The whole front end is drawn at /sales-orders/2 (router, frame, session, the real
// request function) and the dialog is opened with the detail's Ship button; the API is a stubbed fetch, never a real
// network. The browser's modal dialog is the test stand-in of src/components/dialogTestSupport.ts; whether the dialog
// scrolls with its buttons in view is a browser matter, checked in e2e/ship-sales-order.spec.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/** A decimal exactly as the API writes it ("500.000"), so the screen receives what the API really sends. */
const exact = (text: string) => JSON.rawJSON(text);

const sofia = { id: 'e41a', email: 'sofia.vidal@example.com' };
const jorge = { id: '8b1c', email: 'jorge.ibarra@example.com' };
const createdEntry = { status: 'Created', at: '2026-12-01T09:00:00Z', by: sofia, note: null };

/** One sales order line (design 5.12). */
function line(itemId: number, itemName: string, itemType: string, unit: string, quantity: string) {
  return { itemId, itemName, itemType, unit, quantity: exact(quantity) };
}

/**
 * Design 16.23's example: sales order #2 for Cafe Sur (#7), Created, with 500 Bag of Shredded cheese 1 kg bag and
 * 1,015.5 kg of Cheese (any item can be sold, AC-24.8), in the order entered.
 */
function createdOrder(lines = [line(7, 'Shredded cheese 1 kg bag', 'FinishedProduct', 'Bag', '500.000'), line(3, 'Cheese', 'RawMaterial', 'kg', '1015.500')]) {
  return {
    number: 2,
    customer: { id: 7, name: 'Cafe Sur', isActive: true },
    customerReference: 'PO-2291',
    status: 'Created',
    createdAt: '2026-12-01T09:00:00Z',
    createdBy: sofia,
    shipmentNote: null,
    cancellationReason: null,
    lines,
    history: [createdEntry],
  };
}

/** The same order as the API answers the ship (AC-26.1): Shipped by Jorge, with the note or none. */
function shippedOrder(note: string | null) {
  return {
    ...createdOrder(),
    status: 'Shipped',
    shipmentNote: note,
    history: [createdEntry, { status: 'Shipped', at: '2026-12-02T09:15:00Z', by: jorge, note }],
  };
}

/** An item's stock as `GET /stock/{itemId}` and the `GET /stock` pages answer it (design 5.5). */
function stockRow(itemId: number, itemName: string, itemType: string, unit: string, warehouse: string) {
  const raw = itemType === 'RawMaterial';
  return {
    itemId,
    itemName,
    itemType,
    unit,
    warehouse: exact(warehouse),
    productionStorage: exact('0.000'),
    openDemand: exact('500.000'),
    committedToOrder: raw ? exact('0.000') : null,
    committedOrderNumber: null,
    pendingReturns: raw ? exact('0.000') : null,
    freeLeftover: raw ? exact('0.000') : null,
  };
}

/** Design 16.23's figures: 401 Bag of the bag and 1,200 kg of Cheese in the Warehouse. */
const stockOf: Record<number, object> = {
  7: stockRow(7, 'Shredded cheese 1 kg bag', 'FinishedProduct', 'Bag', '401.000'),
  3: stockRow(3, 'Cheese', 'RawMaterial', 'kg', '1200.000'),
};

/** A refusal as the API writes it (design 6), with field messages when given. */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What {@link answerApi} answers. */
interface Answers {
  /** The sales order read; design 16.23's order unless given. */
  readonly order?: object;
  /** `GET /stock/{itemId}`; design 16.23's figures unless given. */
  readonly stock?: (itemId: number) => Response | Promise<Response>;
  /** `GET /stock?page=...&pageSize=100`, for orders of more than 10 items (decision #232). */
  readonly stockPage?: (page: number) => Response;
  /** Each `POST /sales-orders/2/ship`, in turn. */
  readonly ships?: (() => Response | Promise<Response>)[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi({ order = createdOrder(), stock, stockPage, ships = [] }: Answers = {}) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address === '/api/v1/sales-orders/2') {
      return answer(200, order);
    }
    const single = /^\/api\/v1\/stock\/(\d+)$/.exec(address);
    if (method === 'GET' && single !== null) {
      const itemId = Number(single[1]);
      return stock !== undefined ? stock(itemId) : answer(200, stockOf[itemId]);
    }
    // A shipment can hold both kinds of item, so the pages are not filtered by item type (architecture 16).
    const page = /^\/api\/v1\/stock\?page=(\d+)&pageSize=100$/.exec(address);
    if (method === 'GET' && page !== null && stockPage !== undefined) {
      return stockPage(Number(page[1]));
    }
    const ship = method === 'POST' && address === '/api/v1/sales-orders/2/ship' ? ships.shift() : undefined;
    if (ship !== undefined) {
      return ship();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in (a Warehouse user unless given), answers the API, opens sales order #2 and waits for its facts. */
async function openOrder(answers: Answers = {}, roles: readonly Role[] = ['Warehouse']) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt('/sales-orders/2');
  await waitFor(() => expect(view.container.querySelector('.facts')).not.toBeNull());
  return view;
}

/** Presses the detail's Ship button and waits for the dialog. */
async function openShipDialog() {
  const user = userEvent.setup();
  await user.click(main().getByRole('button', { name: 'Ship' }));
  await screen.findByRole('dialog');
  return user;
}

const main = () => within(screen.getByRole('main'));
const dialog = () => screen.getByRole('dialog');
const title = () => main().getByRole('heading', { level: 1 }).textContent;
const confirmButton = () => within(dialog()).getByRole('button', { name: 'Ship sales order' });
const noteField = () => within(dialog()).getByLabelText<HTMLTextAreaElement>('Shipment note (optional)');

/** The ship requests made, as their bodies (the raw JSON text). */
function shipBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => init?.method === 'POST' && String(input).endsWith('/ship'))
    .map(([, init]) => String(init?.body));
}

/** The stock requests made, as their addresses. */
function stockReads(): string[] {
  return fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith('/api/v1/stock'));
}

/** The dialog table's cells, row by row, the heading row first. */
function dialogTable(): (string | null)[][] {
  const table = within(dialog()).getByRole('table', { name: 'Lines to ship on sales order #2' });
  return within(table)
    .getAllByRole('row')
    .map((tableRow) => [...tableRow.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

/** The error message area's lines, in order (design 12.4), inside `scope`. */
function areaLines(scope: ParentNode): (string | null)[] {
  return [...scope.querySelectorAll('.msg--error p')].map((areaLine) => areaLine.textContent);
}

/** The facts panel, as "term: value" (design 16.23). The hidden "none" behind each "-" is part of the text. */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

/** The confirmation banner's sentence (design 18.5); null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

/** The detail's title-row buttons, by their text. */
function titleRowButtons(): string[] {
  return [...document.querySelectorAll('.page-head .actions button')].map((button) => button.textContent ?? '');
}

/** A promise answered later by the test, for a request that is still running. */
function heldAnswer() {
  let release: (response: Response) => void = () => {};
  const held = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { held, release };
}

const stockFailedText = 'Warehouse stock could not be loaded. You can still ship; the API checks the stock.';

// Each test may take 30 seconds rather than Vitest's 5 (the 500-line test has more): a `findBy` waits up to 10 seconds
// (src/testSetup.ts), so the test's own limit must be above that for a slow wait to be reported as what it is.
describe('Ship a sales order (US-53, design 16.23)', { timeout: 30_000 }, () => {
  // AC-53.1: "On a Created sales order, Ship opens the F-5 dialog listing each line with its quantity and the item's
  // current Warehouse stock, and an optional shipment note." Design 16.23, 18.6: title "Ship sales order #2 for Cafe Sur
  // (#7)?", body "Every line ships in full from the Warehouse. This cannot be undone.", the table Item, To ship,
  // Warehouse now ("Shredded cheese 1 kg bag, 500 Bag, 401 Bag"), "Loading…" while the stock loads, "Shipment note
  // (optional)" (textarea, hint), "Go back" and "Ship sales order" (green: primary). Design 12.5: focus on the first
  // field, the note. F-5: Go back sends nothing. Decision #232: one `GET /stock/{itemId}` per item (2 items).
  it('AC-53.1: lists each line with its quantity and "Loading…", then the Warehouse stock, and an optional note', async () => {
    // The stock reads wait until the test lets them answer.
    let answerStock: () => void = () => {};
    const stockHeld = new Promise<void>((resolve) => {
      answerStock = resolve;
    });
    await openOrder({
      stock: async (itemId) => {
        await stockHeld;
        return answer(200, stockOf[itemId]);
      },
    });
    const user = await openShipDialog();

    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Ship sales order #2 for Cafe Sur (#7)?');
    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe(
      'Every line ships in full from the Warehouse. This cannot be undone.',
    );
    expect(dialogTable()).toEqual([
      ['Item', 'To ship', 'Warehouse now'],
      ['Shredded cheese 1 kg bag', '500 Bag', 'Loading…'],
      ['Cheese', '1,015.5 kg', 'Loading…'],
    ]);
    expect(noteField().tagName).toBe('TEXTAREA');
    expect(document.activeElement).toBe(noteField());
    expect(within(dialog()).getByText('For example the delivery note number. Up to 500 characters.')).toBeTruthy();
    expect(confirmButton().className).toBe('btn btn--primary');

    answerStock();
    // Design 16.23, row 70: the figures as they are, with no comparison or warning (401 Bag is less than 500 Bag).
    await waitFor(() => expect(dialogTable()[1]).toEqual(['Shredded cheese 1 kg bag', '500 Bag', '401 Bag']));
    expect(dialogTable()[2]).toEqual(['Cheese', '1,015.5 kg', '1,200 kg']);
    expect(within(dialog()).queryByText(stockFailedText)).toBeNull();
    expect(new Set(stockReads())).toEqual(new Set(['/api/v1/stock/7', '/api/v1/stock/3']));

    // F-5: Go back sends nothing, and the order stays Created.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(shipBodies()).toEqual([]);
    expect(title()).toBe('Sales order #2 Created');
  });

  // AC-53.1: "Confirming ships every line in full (US-26). On success the detail shows Shipped, with who shipped it,
  // when, and the note." Design 16.23: `POST /sales-orders/{number}/ship` with `note`; banner "Sales order #2 is now
  // Shipped." (F-4, design 18.5); a Shipped order offers no action (AC-51.3).
  it('AC-53.1: ships with the note; the detail shows Shipped, who, when and the note, and the banner', async () => {
    const note = 'Delivery note 8812';
    await openOrder({ ships: [() => answer(200, shippedOrder(note))] }, ['Manager']);
    const user = await openShipDialog();

    await user.type(noteField(), note);
    await user.click(confirmButton());

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(shipBodies()).toEqual([`{"note":"${note}"}`]);
    expect(title()).toBe('Sales order #2 Shipped');
    expect(facts()).toContain(`Shipped: ${formatLocalTime('2026-12-02T09:15:00Z')} by ${jorge.email}`);
    expect(facts()).toContain(`Shipment note: ${note}`);
    expect(bannerText()).toBe('Sales order #2 is now Shipped.');
    expect(titleRowButtons()).toEqual(['Refresh']);
    expect(currentAddress()).toBe('/sales-orders/2');
  });

  // AC-53.1: the note is optional. Design 16.23: "note (omitted when empty)": empty, or only spaces (the API treats a
  // blank note as none, design 5.12), the body is `{}`; the detail then shows no shipment note ("-").
  it('AC-53.1: a blank note is left out of the request, and the order ships without one', async () => {
    await openOrder({ ships: [() => answer(200, shippedOrder(null))] });
    const user = await openShipDialog();

    await user.type(noteField(), '   ');
    await user.click(confirmButton());

    await waitFor(() => expect(title()).toBe('Sales order #2 Shipped'));
    expect(shipBodies()).toEqual(['{}']);
    expect(facts()).toContain('Shipment note: -none');
  });

  // US-55 on screen: "A long shipment shows the busy spinner until the answer" (design 16.23). F-3, design 12.4: from the
  // press until the answer the confirm button has aria-disabled="true" and the spinner, its label unchanged; a second
  // press sends nothing; Go back and Escape are held, so the dialog never closes on a request that is still running.
  it('US-55, F-3: stays busy until the answer, sends one request for two presses, and holds Go back and Escape', async () => {
    const shipAnswer = heldAnswer();
    await openOrder({ ships: [() => shipAnswer.held] });
    const user = await openShipDialog();

    await user.click(confirmButton());
    await user.click(confirmButton());
    expect(confirmButton().getAttribute('aria-disabled')).toBe('true');
    expect(confirmButton().querySelector('.spin')).not.toBeNull();
    expect(confirmButton().textContent).toBe('Ship sales order');
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(shipBodies()).toEqual(['{}']);

    shipAnswer.release(answer(200, shippedOrder(null)));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(title()).toBe('Sales order #2 Shipped');
    expect(shipBodies()).toHaveLength(1);
  });

  // AC-53.2: 'Example (AC-26.3): a refused shipment shows "Not enough stock: Shredded cheese 1 kg bag in Warehouse has
  // 401 Bag; sales order #2 needs 500 Bag." and the sales order stays Created.' Design 12.5: in the dialog after "Nothing
  // was changed.", which stays open with the note typed; on Go back the message is copied to the detail, which is not
  // reloaded by itself.
  it('AC-53.2: shows the stock refusal in the dialog with the note kept; the order stays Created', async () => {
    const message = 'Not enough stock: Shredded cheese 1 kg bag in Warehouse has 401 Bag; sales order #2 needs 500 Bag.';
    const view = await openOrder({ ships: [() => refusal(409, 'insufficient-stock', message)] });
    const user = await openShipDialog();

    await user.type(noteField(), 'DN-1');
    await user.click(confirmButton());

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));
    expect(noteField().value).toBe('DN-1');
    expect(confirmButton().getAttribute('aria-disabled')).toBeNull();
    expect(title()).toBe('Sales order #2 Created');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', message]);
    expect(title()).toBe('Sales order #2 Created');
    expect(titleRowButtons()).toEqual(['Ship', 'Refresh']);
    expect(bannerText()).toBeNull();
  });

  // AC-53.3: "Other refusals follow F-1, for example a sales order shipped or cancelled by someone else in the meantime
  // (AC-26.7)." Design 16.23's two sentences, word for word, in the dialog and then on the detail. F-2: no answer at
  // all shows "Cannot reach the API. ..." the same way, without "Nothing was changed." (it is not known).
  it.each<[string, () => Response | Promise<Response>, string[]]>([
    [
      'shipped by someone else',
      () => refusal(409, 'already-shipped', 'This sales order has already been shipped.'),
      ['Nothing was changed.', 'This sales order has already been shipped.'],
    ],
    [
      'cancelled by someone else',
      () => refusal(409, 'sales-order-cancelled', 'This sales order is cancelled.'),
      ['Nothing was changed.', 'This sales order is cancelled.'],
    ],
    [
      'no answer (F-2)',
      () => Promise.reject(new TypeError('Failed to fetch')),
      ['Cannot reach the API. Check that it is running, then try again.'],
    ],
  ])('AC-53.3: a refusal (%s) stays in the dialog and is copied to the detail on Go back', async (_case, shipAnswer, lines) => {
    const view = await openOrder({ ships: [shipAnswer] });
    const user = await openShipDialog();

    await user.click(confirmButton());

    await waitFor(() => expect(areaLines(dialog())).toEqual(lines));
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(areaLines(view.container)).toEqual(lines);
    expect(title()).toBe('Sales order #2 Created');
  });

  // AC-53.3, F-1, design 12.4: a refusal with a field message for `note` (AC-26.8) puts it under the field too.
  it('AC-53.3: puts the API\'s note message under the note field', async () => {
    const message = 'Note must be 500 characters or fewer.';
    await openOrder({ ships: [() => refusal(400, 'validation', message, { note: [message] })] });
    const user = await openShipDialog();

    await user.type(noteField(), 'x');
    await user.click(confirmButton());

    await waitFor(() => expect(dialog().querySelector('#note-error')?.textContent).toBe(message));
    expect(noteField().getAttribute('aria-invalid')).toBe('true');
    expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]);
  });

  // Decision #214, design 16.23: 'if it fails, it shows "-" and "Warehouse stock could not be loaded. You can still
  // ship; the API checks the stock."' Only the line whose read failed shows "-" (read as "none"), and the order can still
  // be shipped.
  it('decision #214: shows "-" for stock that could not be read, says so, and still ships', async () => {
    await openOrder({
      stock: (itemId) => (itemId === 3 ? new Response('', { status: 500 }) : answer(200, stockOf[itemId])),
      ships: [() => answer(200, shippedOrder(null))],
    });
    const user = await openShipDialog();

    await within(dialog()).findByText(stockFailedText);
    expect(dialogTable().slice(1)).toEqual([
      ['Shredded cheese 1 kg bag', '500 Bag', '401 Bag'],
      ['Cheese', '1,015.5 kg', '-none'],
    ]);

    await user.click(confirmButton());
    await waitFor(() => expect(title()).toBe('Sales order #2 Shipped'));
    expect(shipBodies()).toEqual(['{}']);
  });

  // F-10, decision #337 a: the dialog names a deactivated customer with " (inactive)", as everywhere; its Created sales
  // orders can still be shipped (AC-29.4).
  it('AC-53.1: the title names an inactive customer with " (inactive)"', async () => {
    await openOrder({ order: { ...createdOrder(), customer: { id: 7, name: 'Cafe Sur', isActive: false } } });
    await openShipDialog();

    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Ship sales order #2 for Cafe Sur (#7) (inactive)?',
    );
  });

  // T-063's criterion (US-55, AC-24.5's 500 lines, decision #232): a 500-line order's dialog opens with at most 5 stock
  // requests (pages of 100 of `GET /stock`, no item type), lists every line with its stock, and ships in one request.
  it('opens a 500-line order\'s dialog with at most 5 stock requests and lists every line', async () => {
    const lines = Array.from({ length: 500 }, (_, index) =>
      line(1001 + index, `Product ${index + 1}`, 'FinishedProduct', 'Bag', '10.000'),
    );
    const stockRows = lines.map((orderLine) => stockRow(orderLine.itemId, orderLine.itemName, 'FinishedProduct', 'Bag', '1000.000'));
    await openOrder({
      order: createdOrder(lines),
      stockPage: (page) =>
        answer(200, { items: stockRows.slice((page - 1) * 100, page * 100), page, pageSize: 100, totalCount: 500 }),
      ships: [() => answer(200, { ...shippedOrder(null), lines })],
    });
    const started = performance.now();
    fireEvent.click(main().getByRole('button', { name: 'Ship' }));
    await screen.findByRole('dialog');
    await waitFor(() => expect(dialogTable()[500]).toEqual(['Product 500', '10 Bag', '1,000 Bag']), { timeout: 45_000 });
    const opened = performance.now() - started;

    expect(dialogTable()).toHaveLength(501);
    // Each opening reads the stock once in the built front end. StrictMode (as in src/main.tsx) runs the dialog's effect
    // twice in tests and development, so the requests are counted per read: each read starts with page 1.
    const reads = stockReads();
    const readsStarted = reads.filter((address) => address === '/api/v1/stock?page=1&pageSize=100').length;
    const stockRequestsPerOpening = reads.length / readsStarted;
    expect(stockRequestsPerOpening).toBeLessThanOrEqual(5);
    expect(new Set(reads)).toEqual(new Set([1, 2, 3, 4, 5].map((page) => `/api/v1/stock?page=${page}&pageSize=100`)));

    fireEvent.click(confirmButton());
    await waitFor(() => expect(title()).toBe('Sales order #2 Shipped'), { timeout: 45_000 });
    expect(shipBodies()).toEqual(['{}']);
    printToTestOutput(
      `T-063: 500-line ship dialog: ${stockRequestsPerOpening} stock requests per opening (limit 5); opened with every ` +
        `line's stock in ${opened.toFixed(0)} ms in the test page.`,
    );
  }, 120_000);
});

/**
 * Writes a line to the output of the test run itself, as src/screens/production-orders/SendMaterialsScreen.test.tsx
 * does. Vitest runs tests in Node.js, where `process.stdout` is that output; the front end's TypeScript settings know
 * only the browser, so `process` is reached through `globalThis`.
 */
function printToTestOutput(text: string): void {
  const node = globalThis as { process?: { stdout?: { write: (output: string) => void } } };
  node.process?.stdout?.write(`${text}\n`);
}
