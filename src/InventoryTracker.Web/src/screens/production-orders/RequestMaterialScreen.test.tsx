import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { noAnswerText } from '../../api/http';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Request extra material (US-45: AC-45.1 to AC-45.3; US-16: AC-16.1 to AC-16.3; F-1, F-3, F-4, F-7;
// design 16.10, 12.4, 19, 20.3). The whole front end is drawn at /production-orders/12/request-material (router, frame,
// session, the real request function); the API is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/**
 * A decimal exactly as the API writes it, for example "1000.000": JSON.rawJSON makes JSON.stringify write the text as
 * that bare number, so the screen receives what the API really sends (architecture 16, "Exact decimals").
 */
const exact = (text: string) => JSON.rawJSON(text);

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };

/** The figures of a line that are not known until the order is completed (design 5.7). */
const notCompleted = {
  leftoverEntered: null,
  leftoverRemaining: null,
  actualUsage: null,
  requiredForActualOutput: null,
  usageVariance: null,
  usageVariancePercent: null,
  usageVarianceAboveTolerance: null,
};

/** One sent line of order #12, as the API writes it. */
function sentLine(itemId: number, itemName: string, amountPerUnit: string, planned: string) {
  return {
    itemId,
    itemName,
    unit: 'kg',
    amountPerUnit: exact(amountPerUnit),
    plannedAmount: exact(planned),
    estimate: null,
    leftoverApplied: exact('0.000'),
    warehouseSend: exact(planned),
    complementarySends: exact('0.000'),
    carriedLeftover: exact('0.000'),
    ...notCompleted,
  };
}

/** Order #12 in production: 1,000 Bag of Shredded cheese 1 kg bag, with Cheese and Potato starch (design 16.10). */
const inProduction12 = {
  number: 12,
  finishedProductId: 7,
  finishedProductName: 'Shredded cheese 1 kg bag',
  unit: 'Bag',
  orderedQuantity: 1000,
  status: 'InProduction',
  createdAt: '2026-11-11T08:00:00Z',
  createdBy: maria,
  producedQuantity: null,
  outputVariance: null,
  outputVariancePercent: null,
  toleranceAtCompletionPercent: null,
  completionReason: null,
  cancellationReason: null,
  lines: [sentLine(3, 'Cheese', '1.000000', '1000.000'), sentLine(4, 'Potato starch', '0.015000', '15.000')],
  complementaryOrders: [],
  history: [
    { status: 'Created', at: '2026-11-11T08:00:00Z', by: maria, note: null },
    { status: 'InProduction', at: '2026-11-11T09:00:00Z', by: maria, note: null },
  ],
};

/** AC-45.1: order #12 as the detail reads it after the request, with #3 PendingApproval. */
const withRequest12 = {
  ...inProduction12,
  complementaryOrders: [{ number: 3, status: 'PendingApproval', requestedAt: '2026-11-11T10:00:00Z' }],
};

/** AC-16.1, design 5.8: complementary order #3 as the `201` answers it. */
const complementary3 = {
  number: 3,
  orderNumber: 12,
  status: 'PendingApproval',
  reason: 'Hopper spill at start of run',
  requestedAt: '2026-11-11T10:00:00Z',
  requestedBy: maria,
  decisionNote: null,
  cancellationNote: null,
  lines: [
    {
      itemId: 4,
      itemName: 'Potato starch',
      unit: 'kg',
      requestedAmount: exact('2.500'),
      sendRangeMin: exact('2.450'),
      sendRangeMax: exact('2.550'),
      sentQuantity: null,
    },
  ],
  history: [{ status: 'PendingApproval', at: '2026-11-11T10:00:00Z', by: maria, note: null }],
};

/** A refusal as the API writes it (design 6, 7.2). */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What {@link answerApi} answers. */
interface Answers {
  /** The order read, before any request succeeded. */
  readonly order?: () => Response | Promise<Response>;
  /** Each `POST .../complementary-orders`, in turn. */
  readonly requests?: (() => Response | Promise<Response>)[];
}

/**
 * Answers order #12's read and its requests. After a successful request the order read answers the order with #3
 * (what the detail then shows). Any other request fails the test.
 */
function answerApi({ order = () => answer(200, inProduction12), requests = [] }: Answers = {}) {
  let done = false;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/production-orders\/\d+$/.test(address)) {
      return done ? answer(200, withRequest12) : order();
    }
    if (method === 'POST' && /^\/api\/v1\/production-orders\/\d+\/complementary-orders$/.test(address)) {
      const next = requests.shift();
      if (next !== undefined) {
        const response = await next();
        done = response.ok;
        return response;
      }
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in (a Production user unless given), answers the API, opens the form and waits for its rows. */
async function openForm(answers: Answers = {}, roles: Parameters<typeof signInAs>[1] = ['Production']) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt('/production-orders/12/request-material');
  await screen.findByRole('heading', { level: 1, name: 'Request extra material for order #12' });
  await screen.findByRole('textbox', { name: 'Requested amount Cheese' });
  return view;
}

const main = () => within(screen.getByRole('main'));
const amount = (material: string) => screen.getByRole<HTMLInputElement>('textbox', { name: `Requested amount ${material}` });
const reason = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Reason' });
const requestButton = () => main().getByRole('button', { name: 'Request material' });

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

/** The message under a field or row input, by its id ("Error: " is the stylesheet's, design 17.5); null when none. */
const errorUnder = (inputId: string) => document.getElementById(`${inputId}-error`)?.textContent ?? null;

/** The requests made, as their bodies (the raw JSON text). */
function requestBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => init?.method === 'POST' && String(input).endsWith('/complementary-orders'))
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

/** Types the amounts (an empty one is left untouched) and the reason. */
async function fill(cheese: string, starch: string, reasonText: string) {
  const user = userEvent.setup();
  if (cheese !== '') {
    await user.type(amount('Cheese'), cheese);
  }
  if (starch !== '') {
    await user.type(amount('Potato starch'), starch);
  }
  if (reasonText !== '') {
    await user.type(reason(), reasonText);
  }
  return user;
}

// Each test may take 30 seconds rather than Vitest's 5: a test here waits for several screens to open and read, and a
// `findBy` waits up to 10 seconds on a busy machine (src/testSetup.ts, decision #325 c).
describe('Request extra material (US-45, design 16.10)', { timeout: 30_000 }, () => {
  // AC-45.1: 'On an InProduction order, Request extra material opens a form with one row per material on the order
  // (only those, AC-16.3) with an empty requested amount, and a required reason.' Design 16.10: back link, title, the
  // line "Enter an amount only for the materials you need.", the table Material, Unit, Requested amount, the reason's
  // hint, "Request material" (primary); the one call is `GET /production-orders/{number}`. Design 19: each input is
  // named by its column heading plus the material.
  it('AC-45.1: shows one row per material with its unit and an empty amount, and the reason', async () => {
    await openForm();

    await waitFor(() => expect(document.title).toBe(expectedTitle('Request extra material for order #12')));
    expect(main().getByRole('link', { name: 'Back to order #12' }).getAttribute('href')).toBe('/production-orders/12');
    expect(main().getByText('Enter an amount only for the materials you need.')).toBeTruthy();
    const table = main().getByRole('table', { name: 'Materials for order #12' });
    expect(within(table).getAllByRole('columnheader').map((heading) => heading.textContent)).toEqual([
      'Material',
      'Unit',
      'Requested amount',
    ]);
    expect(tableRows()).toEqual([
      ['Cheese', 'kg', ''],
      ['Potato starch', 'kg', ''],
    ]);
    // Design 20.3: on a phone each cell shows its heading above it.
    const firstRow = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(within(firstRow).getAllByRole('cell').map((cell) => cell.getAttribute('data-label'))).toEqual([
      'Material',
      'Unit',
      'Requested amount',
    ]);
    const cheese = amount('Cheese');
    expect(cheese.value).toBe('');
    expect(cheese.getAttribute('inputmode')).toBe('decimal');
    expect(cheese.getAttribute('aria-labelledby')).toBe('request-col-amount material-3');
    expect(reason().tagName).toBe('TEXTAREA');
    expect(reason().value).toBe('');
    expect(document.getElementById(reason().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Up to 500 characters. The Manager reads it before deciding.',
    );
    expect(requestButton().className).toBe('btn btn--primary');
    // Design 16.10: the order is the only read (no stock on this form).
    expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12']));
  });

  // AC-45.2: 'With every row empty, the form shows "Enter an amount for at least one material." and sends nothing.'
  // Design 16.10: "Reason is required." (under Reason); F-7 on the filled rows ("1,5" under its row, listed once). The
  // message area takes focus (design 12.4) and has no "Nothing was changed." line; every input stays.
  it('AC-45.2, F-7: refuses every row empty, a blank reason and a malformed amount on the screen, and sends nothing', async () => {
    const view = await openForm();
    const user = userEvent.setup();

    await user.type(reason(), '   ');
    await user.click(requestButton());
    expect(areaLines(view)).toEqual(['Enter an amount for at least one material.', 'Reason is required.']);
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder('reason')).toBe('Reason is required.');
    expect(reason().getAttribute('aria-invalid')).toBe('true');
    expect([errorUnder('amount-3'), errorUnder('amount-4')]).toEqual([null, null]);
    expect(view.container.querySelector('main .msg__lead')).toBeNull();

    // F-7: "1,5" and "-1" are not numbers the API can read; the message is listed once, each row keeps its own.
    await user.type(amount('Cheese'), '1,5');
    await user.type(amount('Potato starch'), '-1');
    await user.clear(reason());
    await user.type(reason(), 'Hopper spill at start of run');
    await user.click(requestButton());
    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(errorUnder('amount-3')).toBe('Enter a number such as 995 or 995.5.');
    expect(errorUnder('amount-4')).toBe('Enter a number such as 995 or 995.5.');
    expect(amount('Cheese').getAttribute('aria-describedby')).toBe('amount-3-error');
    expect(errorUnder('reason')).toBeNull();
    expect([amount('Cheese').value, amount('Potato starch').value, reason().value]).toEqual([
      '1,5',
      '-1',
      'Hopper spill at start of run',
    ]);
    expect(requestBodies()).toEqual([]);
  });

  // AC-45.1: 'Rows left empty are not requested. On success the screen says "Complementary order #3 is waiting for
  // approval." and the order detail lists #3 as PendingApproval.' Design 16.10: no dialog; the body is the reason and one
  // `{ itemId, requestedAmount }` per filled row, the typed digits ("2.500" stays 2.500). F-3: busy until the answer, a
  // second press sends nothing. F-4: the detail replaces the form's history entry.
  it('AC-45.1, F-3: sends only the filled rows in one request, and opens the order with #3 PendingApproval', async () => {
    let answerRequest: (response: Response) => void = () => {};
    const held = new Promise<Response>((resolve) => {
      answerRequest = resolve;
    });
    await openForm({ requests: [() => held] });
    const user = await fill('', '2.500', 'Hopper spill at start of run');
    const historyLength = window.history.length;

    await user.click(requestButton());
    await user.click(requestButton());
    expect(requestButton().getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByRole('dialog')).toBeNull();
    answerRequest(answer(201, complementary3));

    await screen.findByRole('heading', { level: 1, name: 'Order #12 InProduction' });
    expect(requestBodies()).toEqual([
      '{"reason":"Hopper spill at start of run","lines":[{"itemId":4,"requestedAmount":2.500}]}',
    ]);
    expect(currentAddress()).toBe('/production-orders/12');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() =>
      expect(document.querySelector('.msg--success .msg__body')?.textContent).toBe(
        'Complementary order #3 is waiting for approval.',
      ),
    );
    const linked = within(screen.getByRole('table', { name: 'Complementary orders of order #12' })).getAllByRole('row')[1];
    expect(within(linked as HTMLElement).getAllByRole('cell').map((cell) => cell.textContent)[1]).toBe('PendingApproval');
    expect(within(linked as HTMLElement).getByRole('link', { name: '#3' })).toBeTruthy();
  });

  // Design 12.4, 16.10: 'the front end keeps the body-position-to-row map for field messages'. The first row is empty,
  // so the body's line 0 is the second screen row (Potato starch): the API's `lines[0].requestedAmount` (AC-16.3: an
  // amount of zero) must be shown under Potato starch, never under Cheese. F-1: "Nothing was changed." and the API's
  // message at the top, which takes focus; every input stays.
  it('design 16.10: puts a message for body line 0 under the second row when the first row is empty', async () => {
    const zero = 'Requested amount must be greater than 0.';
    const view = await openForm({
      requests: [() => refusal(400, 'validation', zero, { 'lines[0].requestedAmount': [zero] })],
    });
    const user = await fill('', '0', 'Hopper spill at start of run');
    await user.click(requestButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', zero]));
    expect(requestBodies()).toEqual(['{"reason":"Hopper spill at start of run","lines":[{"itemId":4,"requestedAmount":0}]}']);
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder('amount-4')).toBe(zero);
    expect(amount('Potato starch').getAttribute('aria-invalid')).toBe('true');
    expect(errorUnder('amount-3')).toBeNull();
    expect(amount('Cheese').hasAttribute('aria-invalid')).toBe(false);
    expect([amount('Cheese').value, amount('Potato starch').value, reason().value]).toEqual([
      '',
      '0',
      'Hopper spill at start of run',
    ]);
    expect(currentAddress()).toBe('/production-orders/12/request-material');
    // F-3: the form can be sent again after a refusal.
    expect(requestButton().hasAttribute('aria-disabled')).toBe(false);
  });

  // AC-16.3: the API's own reason message lands under Reason (design 12.4), here the 500-character limit; with both
  // rows filled, body line 1 is the second row.
  it('AC-16.3: puts the API reason message under Reason and line 1 under the second row', async () => {
    const tooLong = 'Reason must be 500 characters or fewer.';
    const decimals = 'Requested amount can have at most 3 decimal places.';
    const view = await openForm({
      requests: [
        () =>
          refusal(400, 'validation', `${tooLong} ${decimals}`, {
            reason: [tooLong],
            'lines[1].requestedAmount': [decimals],
          }),
      ],
    });
    const user = await fill('20', '0.0001', 'Too long');
    await user.click(requestButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', `${tooLong} ${decimals}`]));
    expect(errorUnder('reason')).toBe(tooLong);
    expect(errorUnder('amount-4')).toBe(decimals);
    expect(errorUnder('amount-3')).toBeNull();
  });

  // AC-45.3: 'Refusals follow F-1, for example an order that is no longer InProduction (AC-16.2).' Design 16.10: "Order
  // #12 is Completed. Complementary orders can be raised only while the order is in production." word for word at the
  // top only (no field named), input kept.
  it('AC-45.3: shows the parent-not-in-production refusal word for word, input kept', async () => {
    const detail = 'Order #12 is Completed. Complementary orders can be raised only while the order is in production.';
    const view = await openForm({ requests: [() => refusal(409, 'parent-not-in-production', detail)] });
    const user = await fill('20', '', 'Hopper spill at start of run');
    await user.click(requestButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect([errorUnder('amount-3'), errorUnder('amount-4'), errorUnder('reason')]).toEqual([null, null, null]);
    expect([amount('Cheese').value, reason().value]).toEqual(['20', 'Hopper spill at start of run']);
  });

  // Design 16.10, decision #214: 'InProduction only (otherwise "Extra material can be requested only while the order is
  // in production." with a link back)'. No form.
  it.each([['Created'], ['Completed']])('design 16.10: a %s order shows the message and the link back, and no form', async (status) => {
    await signInAs(stubs, ['Manager']);
    answerApi({ order: () => answer(200, { ...inProduction12, status }) });
    openAt('/production-orders/12/request-material');

    expect(await main().findByText('Extra material can be requested only while the order is in production.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Back to order #12' }).getAttribute('href')).toBe('/production-orders/12');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(main().queryByRole('button', { name: 'Request material' })).toBeNull();
    expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12']));
  });

  // F-12, AC-40.7, design 16.34: an unknown order shows "Order not found", the API's message and "See all production
  // orders".
  it('F-12: shows "Order not found" for an order that does not exist', async () => {
    await signInAs(stubs, ['Production']);
    answerApi({ order: () => refusal(404, 'not-found', 'Order #12 not found.') });
    openAt('/production-orders/12/request-material');

    expect(await screen.findByRole('heading', { level: 1, name: 'Order not found' })).toBeTruthy();
    expect(screen.getByText('Order #12 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all production orders' }).getAttribute('href')).toBe('/production-orders');
  });

  // Design 12.11, F-2: a failed read shows the message and Try again, and no form; Try again reads again and shows it.
  it('F-2: shows a failed read with Try again, and the form once it is read', async () => {
    let failing = true;
    await signInAs(stubs, ['Production']);
    answerApi({ order: () => (failing ? Promise.reject(new TypeError('Failed to fetch')) : answer(200, inProduction12)) });
    openAt('/production-orders/12/request-material');

    expect(await screen.findByText(noAnswerText)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    failing = false;
    await userEvent.setup().click(main().getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('textbox', { name: 'Requested amount Cheese' })).toBeTruthy();
  });

  // F-2, design 12.4: no answer to the request shows the F-2 sentence without "Nothing was changed." (the request may
  // have been made), nothing is sent again by itself, and every input stays.
  it('F-2: shows a request with no answer without "Nothing was changed.", input kept', async () => {
    const view = await openForm({ requests: [() => Promise.reject(new TypeError('Failed to fetch'))] });
    const user = await fill('20', '', 'Hopper spill at start of run');
    await user.click(requestButton());

    await waitFor(() => expect(areaLines(view)).toEqual([noAnswerText]));
    expect(requestBodies()).toHaveLength(1);
    expect([amount('Cheese').value, reason().value]).toEqual(['20', 'Hopper spill at start of run']);
  });
});
