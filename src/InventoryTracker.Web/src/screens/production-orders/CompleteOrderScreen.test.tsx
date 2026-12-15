import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { noAnswerText } from '../../api/http';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Complete order (US-43: AC-43.1 to AC-43.4; US-19; F-1, F-3, F-4, F-5, F-7; design 16.9, 12.4,
// 12.5, 19, 20.3; decision #232). The whole front end is drawn at /production-orders/12/complete (router, frame,
// session, the real request function); the API is a stubbed fetch, never a real network. The browser's modal dialog is
// the test stand-in of src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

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

/**
 * AC-20.5 worked example A as order #12 in production: 1,000 Bag of Shredded cheese 1 kg bag; Cheese 1 kg per Bag,
 * leftover applied 5 kg, Warehouse send 995 kg, complementary send 20 kg; and Potato starch 0.015 kg per Bag, 15 kg
 * sent. Every figure as the API writes it.
 */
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
  lines: [
    {
      itemId: 3,
      itemName: 'Cheese',
      unit: 'kg',
      amountPerUnit: exact('1.000000'),
      plannedAmount: exact('1000.000'),
      estimate: null,
      leftoverApplied: exact('5.000'),
      warehouseSend: exact('995.000'),
      complementarySends: exact('20.000'),
      carriedLeftover: exact('0.000'),
      ...notCompleted,
    },
    {
      itemId: 4,
      itemName: 'Potato starch',
      unit: 'kg',
      amountPerUnit: exact('0.015000'),
      plannedAmount: exact('15.000'),
      estimate: null,
      leftoverApplied: exact('0.000'),
      warehouseSend: exact('15.000'),
      complementarySends: exact('0.000'),
      carriedLeftover: exact('0.000'),
      ...notCompleted,
    },
  ],
  complementaryOrders: [{ number: 3, status: 'Sent', requestedAt: '2026-11-11T10:00:00Z' }],
  history: [
    { status: 'Created', at: '2026-11-11T08:00:00Z', by: maria, note: null },
    { status: 'InProduction', at: '2026-11-11T09:00:00Z', by: maria, note: null },
  ],
};

/**
 * AC-20.5, AC-40.5: order #12 as the completion answers it and the detail then reads it: 1,001 Bag produced, 4 kg of
 * Cheese left with the reason "Last bag line jammed". Cheese: actual usage 1,016 kg, required 1,001 kg, +15 kg, +1.50%,
 * not above tolerance; output +1 Bag, +0.10%.
 */
const completed12 = {
  ...inProduction12,
  status: 'Completed',
  producedQuantity: 1001,
  outputVariance: 1,
  outputVariancePercent: exact('0.10'),
  toleranceAtCompletionPercent: exact('2.00'),
  completionReason: 'Last bag line jammed',
  lines: [
    {
      ...inProduction12.lines[0],
      leftoverEntered: exact('4.000'),
      leftoverRemaining: exact('4.000'),
      actualUsage: exact('1016.000'),
      requiredForActualOutput: exact('1001.000'),
      usageVariance: exact('15.000'),
      usageVariancePercent: exact('1.50'),
      usageVarianceAboveTolerance: false,
    },
    {
      ...inProduction12.lines[1],
      leftoverEntered: exact('0.000'),
      leftoverRemaining: exact('0.000'),
      actualUsage: exact('15.000'),
      requiredForActualOutput: exact('15.015'),
      usageVariance: exact('-0.015'),
      usageVariancePercent: exact('-0.10'),
      usageVarianceAboveTolerance: false,
    },
  ],
  history: [
    ...inProduction12.history,
    { status: 'Completed', at: '2026-11-11T16:00:00Z', by: maria, note: 'Last bag line jammed' },
  ],
};

/** A material's stock as `GET /stock/{itemId}` answers it (design 5.5). */
function stockRow(itemId: number, itemName: string, productionStorage: string) {
  return {
    itemId,
    itemName,
    itemType: 'RawMaterial',
    unit: 'kg',
    warehouse: exact('180.000'),
    productionStorage: exact(productionStorage),
    openDemand: exact('0.000'),
    committedToOrder: exact('0.000'),
    committedOrderNumber: null,
    pendingReturns: exact('0.000'),
    freeLeftover: exact('0.000'),
  };
}

/** AC-20.5: production storage before completion, Cheese 1,020 kg (5 + 995 + 20) and Potato starch 15 kg. */
const stockOf: Record<number, object> = {
  3: stockRow(3, 'Cheese', '1020.000'),
  4: stockRow(4, 'Potato starch', '15.000'),
};

/** A refusal as the API writes it (design 6, 7.2). */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What {@link answerApi} answers. */
interface Answers {
  /** The order read, before any completion succeeded. */
  readonly order?: () => Response | Promise<Response>;
  /** `GET /stock/{itemId}`; by default example A's figures. */
  readonly stock?: (itemId: number) => Response | Promise<Response>;
  /** Each `POST .../complete`, in turn. */
  readonly completions?: (() => Response | Promise<Response>)[];
}

/**
 * Answers order #12's read, its materials' stock and its completions. After a successful completion the order read
 * answers the completed order (what the detail then shows). Any other request fails the test.
 */
function answerApi({ order = () => answer(200, inProduction12), stock, completions = [] }: Answers = {}) {
  let done = false;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/production-orders\/\d+$/.test(address)) {
      return done ? answer(200, completed12) : order();
    }
    const single = /^\/api\/v1\/stock\/(\d+)$/.exec(address);
    if (method === 'GET' && single !== null) {
      const itemId = Number(single[1]);
      return stock !== undefined ? stock(itemId) : answer(200, stockOf[itemId]);
    }
    if (method === 'POST' && /^\/api\/v1\/production-orders\/\d+\/complete$/.test(address)) {
      const next = completions.shift();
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
  const view = openAt('/production-orders/12/complete');
  await screen.findByRole('heading', { level: 1, name: 'Complete order #12' });
  await screen.findByRole('textbox', { name: 'Leftover Cheese' });
  return view;
}

const main = () => within(screen.getByRole('main'));
const produced = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Produced quantity' });
const leftover = (material: string) => screen.getByRole<HTMLInputElement>('textbox', { name: `Leftover ${material}` });
const reason = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Reason' });
const completeButton = () => main().getByRole('button', { name: 'Complete order' });
const dialogTitle = 'Complete order #12 with 1,001 Bag produced?';
const dialog = () => screen.getByRole('dialog', { name: dialogTitle });
const confirmButton = () => within(dialog()).getByRole('button', { name: 'Complete order' });
const goBack = () => within(dialog()).getByRole('button', { name: 'Go back' });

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

/** The completions made, as their bodies (the raw JSON text). */
function completionBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => init?.method === 'POST' && String(input).endsWith('/complete'))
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

/** Fills the form (an empty reason is left untouched), opens the dialog and waits for it. */
async function fillAndOpenDialog(producedQuantity: string, cheese: string, starch: string, reasonText = '') {
  const user = userEvent.setup();
  await user.type(produced(), producedQuantity);
  await user.type(leftover('Cheese'), cheese);
  await user.type(leftover('Potato starch'), starch);
  if (reasonText !== '') {
    await user.type(reason(), reasonText);
  }
  await user.click(completeButton());
  await screen.findByRole('dialog');
  return user;
}

// Each test may take 30 seconds rather than Vitest's 5: a test here waits for several screens to open and read, and a
// `findBy` waits up to 10 seconds on a busy machine (src/testSetup.ts, decision #325 c).
describe('Complete order (US-43, design 16.9)', { timeout: 30_000 }, () => {
  // AC-43.1: 'On an InProduction order, Complete order opens a form: the produced quantity with the product's unit, and
  // per line the leftover with the material's current production storage stock beside it ("Production storage now:
  // 1,020 kg"), plus a reason. The form explains: "Enter the total quantity of each material physically left in
  // production storage, including leftover from earlier orders." The reason is labelled "Required when any leftover is
  // above 0".' Design 16.9: back link, title, sub-line with the InProduction badge, the columns, the input named by its
  // column heading plus the material; the calls are the order and one `GET /stock/{itemId}` per material (#232).
  it('AC-43.1: shows the produced quantity, a row per line with production storage now, and the reason', async () => {
    await openForm();

    await waitFor(() => expect(document.title).toBe(expectedTitle('Complete order #12')));
    expect(main().getByRole('link', { name: 'Back to order #12' }).getAttribute('href')).toBe('/production-orders/12');
    expect(document.querySelector('main .sub')?.textContent).toBe(
      'Shredded cheese 1 kg bag, 1,000 Bag ordered, InProduction',
    );
    // The produced quantity with the product's unit beside it, read after the label (design 16.9, 17.5).
    expect(produced().value).toBe('');
    expect(produced().getAttribute('inputmode')).toBe('decimal');
    expect(document.getElementById(produced().getAttribute('aria-describedby') ?? '')?.textContent).toBe('Bag');
    expect(
      main().getByText(
        'Enter the total quantity of each material physically left in production storage, including leftover from ' +
          'earlier orders.',
      ),
    ).toBeTruthy();
    const table = main().getByRole('table', { name: 'Materials for order #12' });
    expect(within(table).getAllByRole('columnheader').map((heading) => heading.textContent)).toEqual([
      'Material',
      'Production storage now',
      'Leftover',
    ]);
    expect(tableRows()).toEqual([
      ['Cheese', '1,020 kg', 'kg'],
      ['Potato starch', '15 kg', 'kg'],
    ]);
    // Design 20.3: on a phone each figure shows its heading above it ("Production storage now" over "1,020 kg").
    const firstRow = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(within(firstRow).getAllByRole('cell').map((cell) => cell.getAttribute('data-label'))).toEqual([
      'Material',
      'Production storage now',
      'Leftover',
    ]);
    const cheese = leftover('Cheese');
    expect(cheese.value).toBe('');
    expect(cheese.getAttribute('inputmode')).toBe('decimal');
    expect(cheese.getAttribute('aria-labelledby')).toBe('complete-col-leftover material-3');
    expect(document.getElementById(cheese.getAttribute('aria-describedby') ?? '')?.textContent).toBe('kg');
    // The reason, a text area with its hint tied to it.
    expect(reason().tagName).toBe('TEXTAREA');
    expect(document.getElementById(reason().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Required when any leftover is above 0',
    );
    expect(completeButton().className).toBe('btn btn--primary');
    expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12', '/api/v1/stock/3', '/api/v1/stock/4']));
  });

  // AC-43.2: 'An empty leftover row shows "Enter the leftover for Cheese (0 if none)." and nothing is sent.' Design
  // 16.9: "Produced quantity is required."; under the field or row and in the message area, which takes focus (design
  // 12.4). F-7: "1,5" shows "Enter a number such as 995 or 995.5."; 0 passes. The reason is not checked on screen.
  it('AC-43.2, F-7: refuses an empty quantity, empty rows and a malformed number on the screen, and sends nothing', async () => {
    const view = await openForm();
    const user = userEvent.setup();

    await user.click(completeButton());
    expect(areaLines(view)).toEqual([
      'Produced quantity is required.',
      'Enter the leftover for Cheese (0 if none).',
      'Enter the leftover for Potato starch (0 if none).',
    ]);
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder('producedQuantity')).toBe('Produced quantity is required.');
    expect(errorUnder('leftover-3')).toBe('Enter the leftover for Cheese (0 if none).');
    expect(errorUnder('leftover-4')).toBe('Enter the leftover for Potato starch (0 if none).');
    expect(errorUnder('reason')).toBeNull();
    expect(leftover('Cheese').getAttribute('aria-invalid')).toBe('true');
    expect(leftover('Cheese').getAttribute('aria-describedby')).toBe('leftover-3-error leftover-3-unit');
    expect(view.container.querySelector('main .msg__lead')).toBeNull();

    // 0 is a leftover ("0 if none"); "1,5" and "-1" are not numbers the API can read (F-7), listed once.
    await user.type(produced(), '-1');
    await user.type(leftover('Cheese'), '0');
    await user.type(leftover('Potato starch'), '1,5');
    await user.click(completeButton());
    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(errorUnder('producedQuantity')).toBe('Enter a number such as 995 or 995.5.');
    expect(errorUnder('leftover-3')).toBeNull();
    expect(errorUnder('leftover-4')).toBe('Enter a number such as 995 or 995.5.');
    expect([produced().value, leftover('Potato starch').value]).toEqual(['-1', '1,5']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(completionBodies()).toEqual([]);
  });

  // AC-43.3: 'Completing asks for confirmation (F-5) with the produced quantity. On success the detail shows Completed
  // with every variance (AC-40.5).' Design 16.9: the dialog's title repeats the produced quantity ("Complete order #12
  // with 1,001 Bag produced?"), its body "This cannot be undone." and the leftover table; focus on Go back, which sends
  // nothing. The body is `producedQuantity`, one `{ itemId, leftover }` per line in line order and the reason, each
  // quantity the typed digits. F-3: busy until the answer, a second press sends nothing. F-4: the detail replaces the
  // form's history entry, with "Order #12 is now Completed." and AC-40.5 example A's figures.
  it('AC-43.3, F-3, F-5: confirms with the produced quantity, sends one request, and opens the order Completed', async () => {
    let answerCompletion: (response: Response) => void = () => {};
    const held = new Promise<Response>((resolve) => {
      answerCompletion = resolve;
    });
    await openForm({ completions: [() => held] });
    const user = await fillAndOpenDialog('1001', '4', '0.000', 'Last bag line jammed');

    // F-5, AC-43.3: the dialog repeats the produced quantity and lists each leftover; focus starts on Go back.
    expect(dialog()).toBeTruthy();
    expect(within(dialog()).getByText('This cannot be undone.')).toBeTruthy();
    const listed = within(within(dialog()).getByRole('table', { name: 'Leftover per material' }))
      .getAllByRole('row')
      .map((row) => within(row).queryAllByRole('cell').map((cell) => cell.textContent));
    expect(listed).toEqual([[], ['Cheese', '4 kg'], ['Potato starch', '0 kg']]);
    expect(document.activeElement).toBe(goBack());

    // F-5: Go back sends nothing; focus returns to the button that opened the dialog; every input stays.
    await user.click(goBack());
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(completeButton()));
    expect(completionBodies()).toEqual([]);
    expect([produced().value, leftover('Cheese').value, reason().value]).toEqual(['1001', '4', 'Last bag line jammed']);

    // F-3: two presses while the request runs send one request.
    await user.click(completeButton());
    const historyLength = window.history.length;
    await user.click(confirmButton());
    await user.click(confirmButton());
    expect(confirmButton().getAttribute('aria-disabled')).toBe('true');
    answerCompletion(answer(200, completed12));

    await screen.findByRole('heading', { level: 1, name: 'Order #12 Completed' });
    expect(completionBodies()).toEqual([
      '{"producedQuantity":1001,"lines":[{"itemId":3,"leftover":4},{"itemId":4,"leftover":0.000}],' +
        '"reason":"Last bag line jammed"}',
    ]);
    expect(currentAddress()).toBe('/production-orders/12');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() =>
      expect(document.querySelector('.msg--success .msg__body')?.textContent).toBe('Order #12 is now Completed.'),
    );
    // AC-40.5 example A on the detail: Cheese's Result group, with no "Above tolerance"; output +1 Bag, +0.10%.
    const results = [...document.querySelectorAll('.groups > div')].filter((group) => group.textContent?.startsWith('Result'));
    expect(results[0]?.textContent).toBe(
      'ResultLeftover entered4 kgActual usage1,016 kgRequired for actual output1,001 kgUsage variance+15 kg' +
        'Usage variance %+1.50%',
    );
    expect(screen.queryByText('Above tolerance')).toBeNull();
    const facts = [...document.querySelectorAll('.facts > div')].map((fact) => fact.textContent);
    expect(facts).toContain('Output variance+1 Bag, +0.10%');
  });

  // Design 16.9: `reason` is "omitted when empty". With no leftover there is nothing to explain (AC-19.1), so a form
  // with only zeros and a blank reason (spaces only) sends no `reason` at all.
  it('design 16.9: leaves the reason out of the body when it is blank', async () => {
    await openForm({ completions: [() => answer(200, completed12)] });
    const user = await fillAndOpenDialog('1001', '0', '0', '   ');
    await user.click(confirmButton());

    await screen.findByRole('heading', { level: 1, name: 'Order #12 Completed' });
    expect(completionBodies()).toEqual([
      '{"producedQuantity":1001,"lines":[{"itemId":3,"leftover":0},{"itemId":4,"leftover":0}]}',
    ]);
  });

  // AC-43.3, architecture 16 (exact decimals): the produced quantity is sent as the typed digits, so "1001.0" reaches
  // the API as the JSON number 1001.0, never rewritten to 1001 by a JavaScript number. The dialog shows it by F-7.
  it('AC-43.3: sends a produced quantity typed as "1001.0" with its digits unchanged', async () => {
    await openForm({ completions: [() => answer(200, completed12)] });
    const user = await fillAndOpenDialog('1001.0', '4', '0', 'Last bag line jammed');
    await user.click(confirmButton());

    await screen.findByRole('heading', { level: 1, name: 'Order #12 Completed' });
    expect(completionBodies()).toEqual([
      '{"producedQuantity":1001.0,"lines":[{"itemId":3,"leftover":4},{"itemId":4,"leftover":0}],' +
        '"reason":"Last bag line jammed"}',
    ]);
  });

  // AC-43.4: 'Refusals follow F-1, for example "A reason is required when leftover is recorded."' Design 16.9: under
  // Reason. In the dialog first, which stays open with "Nothing was changed."; once it is closed at the top of the form
  // (focused) and under Reason; every input kept.
  it('AC-43.4: shows the reason refusal in the dialog, then at the top and under Reason, input kept', async () => {
    const needed = 'A reason is required when leftover is recorded.';
    const view = await openForm({ completions: [() => refusal(400, 'reason-required', needed, { reason: [needed] })] });
    const user = await fillAndOpenDialog('1001', '4', '0');
    await user.click(confirmButton());

    await within(dialog()).findByText(needed);
    expect(within(dialog()).getByText('Nothing was changed.')).toBeTruthy();
    expect(completionBodies()).toEqual([
      '{"producedQuantity":1001,"lines":[{"itemId":3,"leftover":4},{"itemId":4,"leftover":0}]}',
    ]);

    await user.click(goBack());
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', needed]));
    expect(document.activeElement).toBe(view.container.querySelector('main .msg--error'));
    expect(errorUnder('reason')).toBe(needed);
    expect(reason().getAttribute('aria-invalid')).toBe('true');
    expect([errorUnder('leftover-3'), errorUnder('leftover-4'), errorUnder('producedQuantity')]).toEqual([null, null, null]);
    expect([produced().value, leftover('Cheese').value, leftover('Potato starch').value]).toEqual(['1001', '4', '0']);
    expect(currentAddress()).toBe('/production-orders/12/complete');
  });

  // AC-43.4: '"Leftover for Cheese cannot exceed the 1,020 kg in production storage." (AC-19.4)'. Design 16.9: under the
  // row. The API names the row by its body position, so `lines[1].leftover` lands under the second row (Potato starch)
  // and `lines[0].leftover` under the first; `producedQuantity` under Produced quantity.
  it('AC-43.4: puts each refusal under the row or field the API names, by body position', async () => {
    const cheese = 'Leftover for Cheese cannot exceed the 1,020 kg in production storage.';
    const starch = 'Leftover for Potato starch cannot exceed the 15 kg in production storage.';
    const view = await openForm({
      completions: [
        () =>
          refusal(400, 'leftover-exceeds-stock', `${cheese} ${starch}`, {
            'lines[0].leftover': [cheese],
            'lines[1].leftover': [starch],
          }),
        () =>
          refusal(400, 'validation', 'Produced quantity must be greater than 0.', {
            producedQuantity: ['Produced quantity must be greater than 0.'],
          }),
      ],
    });
    const user = await fillAndOpenDialog('1001', '1021', '16', 'Spilled');
    await user.click(confirmButton());
    await within(dialog()).findByText(`${cheese} ${starch}`);
    await user.click(goBack());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', `${cheese} ${starch}`]));
    expect(errorUnder('leftover-3')).toBe(cheese);
    expect(errorUnder('leftover-4')).toBe(starch);
    expect(errorUnder('producedQuantity')).toBeNull();

    // The produced quantity: a zero passes the screen's F-7 check and is the API's to refuse (AC-19.4).
    await user.clear(produced());
    await user.type(produced(), '0');
    await user.click(completeButton());
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Complete order' }));
    await within(screen.getByRole('dialog')).findByText('Produced quantity must be greater than 0.');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Go back' }));
    await waitFor(() => expect(errorUnder('producedQuantity')).toBe('Produced quantity must be greater than 0.'));
    expect([errorUnder('leftover-3'), errorUnder('leftover-4')]).toEqual([null, null]);
  });

  // AC-43.4, AC-19.5: an order no longer in production because someone else completed or cancelled it meanwhile is
  // refused with `409`. The message is shown word for word at the top only (no field named), input kept.
  it.each([
    ['already-completed', 'Output for order #12 has already been registered.'],
    ['order-cancelled', 'This order is cancelled.'],
  ])('AC-43.4: shows the %s refusal word for word, input kept', async (code, detail) => {
    const view = await openForm({ completions: [() => refusal(409, code, detail)] });
    const user = await fillAndOpenDialog('1001', '4', '0', 'Last bag line jammed');
    await user.click(confirmButton());
    await within(dialog()).findByText(detail);

    await user.click(goBack());
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect([errorUnder('leftover-3'), errorUnder('leftover-4'), errorUnder('reason')]).toEqual([null, null, null]);
    expect([produced().value, leftover('Cheese').value, reason().value]).toEqual(['1001', '4', 'Last bag line jammed']);
  });

  // Design 16.9: 'only for an InProduction order (otherwise "Only an order in production can be completed." with a link
  // back)'. No form, and no stock is read.
  it.each([['Created'], ['Completed']])(
    'design 16.9: a %s order shows the message and the link back, and no form',
    async (status) => {
      await signInAs(stubs, ['Manager']);
      answerApi({ order: () => answer(200, { ...(status === 'Completed' ? completed12 : inProduction12), status }) });
      openAt('/production-orders/12/complete');

      expect(await main().findByText('Only an order in production can be completed.')).toBeTruthy();
      expect(main().getByRole('link', { name: 'Back to order #12' }).getAttribute('href')).toBe('/production-orders/12');
      expect(document.querySelector('main .sub')?.textContent).toBe(`Shredded cheese 1 kg bag, 1,000 Bag ordered, ${status}`);
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(main().queryByRole('button', { name: 'Complete order' })).toBeNull();
      expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12']));
    },
  );

  // Decision #214's pattern, decisions #327 c and #328 a: a material whose stock could not be read shows "-" (read as
  // "none"), and the message area's info box (role="status") says so in #328 a's words; the form still completes,
  // because the API checks the stock.
  it('decision #327: shows "-" for stock that could not be read, and still completes', async () => {
    await openForm({
      stock: (itemId) => (itemId === 4 ? new Response('', { status: 500 }) : answer(200, stockOf[itemId])),
      completions: [() => answer(200, completed12)],
    });

    expect(tableRows().map((row) => row[1])).toEqual(['1,020 kg', '-none']);
    const sentence = 'Production storage stock could not be loaded. You can still complete; the API checks the stock.';
    expect(main().getByText(sentence).closest('.msg--info')?.getAttribute('role')).toBe('status');
    const user = await fillAndOpenDialog('1001', '4', '0', 'Last bag line jammed');
    await user.click(confirmButton());
    await screen.findByRole('heading', { level: 1, name: 'Order #12 Completed' });
    expect(completionBodies()).toHaveLength(1);
  });

  // F-12, AC-40.7, design 16.34: an unknown order shows "Order not found", the API's message and "See all production
  // orders"; no stock is read.
  it('F-12: shows "Order not found" for an order that does not exist', async () => {
    await signInAs(stubs, ['Production']);
    answerApi({ order: () => refusal(404, 'not-found', 'Order #12 not found.') });
    openAt('/production-orders/12/complete');

    expect(await screen.findByRole('heading', { level: 1, name: 'Order not found' })).toBeTruthy();
    expect(screen.getByText('Order #12 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all production orders' }).getAttribute('href')).toBe('/production-orders');
    expect(new Set(reads())).toEqual(new Set(['/api/v1/production-orders/12']));
  });

  // Design 12.11, F-2: a failed read shows the message and Try again, and no form; Try again reads again and shows it.
  it('F-2: shows a failed read with Try again, and the form once it is read', async () => {
    let failing = true;
    await signInAs(stubs, ['Production']);
    answerApi({ order: () => (failing ? Promise.reject(new TypeError('Failed to fetch')) : answer(200, inProduction12)) });
    openAt('/production-orders/12/complete');

    expect(await screen.findByText(noAnswerText)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    failing = false;
    await userEvent.setup().click(main().getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('textbox', { name: 'Leftover Cheese' })).toBeTruthy();
  });
});
