import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { offeredActions } from './ProductionOrderScreen';

// Component tests of the Production order detail (US-40: AC-40.2 to AC-40.7; US-44: AC-44.1 to AC-44.3; F-11, F-12,
// F-14; design 16.7, 12.5, 12.11). The whole front end is drawn at /production-orders/12 (router, frame, session, the
// real request function); the API is a stubbed fetch, never a real network. The browser's modal dialog is the test
// stand-in of src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/**
 * A decimal exactly as the API writes it, for example "1016.000" or "1.50". A C# decimal keeps its scale in JSON, so
 * the API sends 1,016 kg as `1016.000`; JSON.rawJSON makes JSON.stringify write the text as that bare number, so the
 * screen receives what the API really sends (architecture 16, "Exact decimals").
 */
const exact = (text: string) => JSON.rawJSON(text);

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };
const jorge = { id: '8b1c', email: 'jorge.ibarra@example.com' };
const lucia = { id: 'c3d9', email: 'lucia.mendez@example.com' };

/** Design 5.7: every line figure that is still `null` before the send. */
const unsentFigures = {
  leftoverApplied: null,
  warehouseSend: null,
  complementarySends: null,
  carriedLeftover: null,
};

/** Design 5.7: every line figure that is still `null` before completion. */
const uncompletedFigures = {
  leftoverEntered: null,
  leftoverRemaining: null,
  actualUsage: null,
  requiredForActualOutput: null,
  usageVariance: null,
  usageVariancePercent: null,
  usageVarianceAboveTolerance: null,
};

/** Design 5.7: the order's fields that are still `null` before completion or cancellation. */
const openOrderFigures = {
  producedQuantity: null,
  outputVariance: null,
  outputVariancePercent: null,
  toleranceAtCompletionPercent: null,
  completionReason: null,
  cancellationReason: null,
};

/** The order's fixed fields (design 5.7): order #12, 1,000 Bag of Shredded cheese 1 kg bag, created by Maria. */
const orderHead = {
  number: 12,
  finishedProductId: 7,
  finishedProductName: 'Shredded cheese 1 kg bag',
  unit: 'Bag',
  orderedQuantity: 1000,
  createdAt: '2026-11-11T08:00:00Z',
  createdBy: maria,
};

const createdEntry = { status: 'Created', at: '2026-11-11T08:00:00Z', by: maria, note: null };
const sentEntry = { status: 'InProduction', at: '2026-11-11T10:02:00Z', by: jorge, note: null };

/**
 * Design 5.7's "Order detail while Created" (AC-15.3: 5 kg of free Cheese leftover), with its two-material recipe: the
 * estimate of each line, nothing sent, nothing completed.
 */
const createdOrder = {
  ...orderHead,
  status: 'Created',
  ...openOrderFigures,
  lines: [
    {
      itemId: 3,
      itemName: 'Cheese',
      unit: 'kg',
      amountPerUnit: exact('1.000000'),
      plannedAmount: exact('1000.000'),
      estimate: {
        leftoverApplied: exact('5.000'),
        nominalSend: exact('995.000'),
        sendRangeMin: exact('975.000'),
        sendRangeMax: exact('1015.000'),
        tolerancePercent: exact('2.00'),
      },
      ...unsentFigures,
      ...uncompletedFigures,
    },
    {
      itemId: 4,
      itemName: 'Potato starch',
      unit: 'kg',
      amountPerUnit: exact('0.015000'),
      plannedAmount: exact('15.000'),
      estimate: {
        leftoverApplied: exact('0.000'),
        nominalSend: exact('15.000'),
        sendRangeMin: exact('14.700'),
        sendRangeMax: exact('15.300'),
        tolerancePercent: exact('2.00'),
      },
      ...unsentFigures,
      ...uncompletedFigures,
    },
  ],
  complementaryOrders: [],
  history: [createdEntry],
};

/** The Cheese line once sent (AC-20.5's send: 5 kg leftover applied, 995 kg from the Warehouse, no carried leftover). */
const sentCheese = {
  itemId: 3,
  itemName: 'Cheese',
  unit: 'kg',
  amountPerUnit: exact('1.000000'),
  plannedAmount: exact('1000.000'),
  estimate: null,
  leftoverApplied: exact('5.000'),
  warehouseSend: exact('995.000'),
  complementarySends: exact('0.000'),
  carriedLeftover: exact('0.000'),
};

/** The order in production after that send: one line, the send figures filled, the result still unknown. */
const inProductionOrder = {
  ...orderHead,
  status: 'InProduction',
  ...openOrderFigures,
  lines: [{ ...sentCheese, ...uncompletedFigures }],
  complementaryOrders: [],
  history: [createdEntry, sentEntry],
};

/** What differs between the PRD's worked examples A and B at completion (AC-20.5, AC-20.6). */
interface Completion {
  readonly complementarySends: string;
  readonly leftoverEntered: string;
  readonly actualUsage: string;
  readonly usageVariance: string;
  readonly usageVariancePercent: string | null;
  readonly aboveTolerance: boolean;
  readonly completionReason: string | null;
}

/**
 * The completed order of the PRD's worked examples (design 5.7, "Order detail after completion"): order #12, 1,000 Bag,
 * 1 kg of Cheese per Bag, planned 1,000 kg; 5 kg leftover applied, 995 kg sent, one complementary send; produced
 * 1,001 Bag, so output variance +1 Bag, +0.10% (decision #58: the API sends the percentage rounded to 2 places).
 */
function completedOrder(completion: Completion) {
  return {
    ...orderHead,
    status: 'Completed',
    producedQuantity: exact('1001.000'),
    outputVariance: exact('1.000'),
    outputVariancePercent: exact('0.10'),
    toleranceAtCompletionPercent: exact('2.00'),
    completionReason: completion.completionReason,
    cancellationReason: null,
    lines: [
      {
        ...sentCheese,
        complementarySends: exact(completion.complementarySends),
        leftoverEntered: exact(completion.leftoverEntered),
        leftoverRemaining: exact(completion.leftoverEntered),
        actualUsage: exact(completion.actualUsage),
        requiredForActualOutput: exact('1001.000'),
        usageVariance: exact(completion.usageVariance),
        usageVariancePercent: completion.usageVariancePercent === null ? null : exact(completion.usageVariancePercent),
        usageVarianceAboveTolerance: completion.aboveTolerance,
      },
    ],
    complementaryOrders: [{ number: 3, status: 'Sent', requestedAt: '2026-11-11T11:20:00Z' }],
    history: [
      createdEntry,
      sentEntry,
      { status: 'Completed', at: '2026-11-11T15:40:00Z', by: lucia, note: completion.completionReason },
    ],
  };
}

/**
 * AC-20.5, example A: 20 kg complementary send, 4 kg leftover entered, reason "Last bag line jammed". ActualUsage
 * 5 + 995 + 20 - 4 = 1,016 kg against 1,001 kg required: +15 kg, +1.50%, within the 2% tolerance.
 */
const exampleA = completedOrder({
  complementarySends: '20.000',
  leftoverEntered: '4.000',
  actualUsage: '1016.000',
  usageVariance: '15.000',
  usageVariancePercent: '1.50',
  aboveTolerance: false,
  completionReason: 'Last bag line jammed',
});

/**
 * AC-20.6, example B: as A, but a 30 kg complementary send and 0 kg leftover entered, no reason. ActualUsage
 * 5 + 995 + 30 - 0 = 1,030 kg: +29 kg, +2.90%, above the 2% tolerance.
 */
const exampleB = completedOrder({
  complementarySends: '30.000',
  leftoverEntered: '0.000',
  actualUsage: '1030.000',
  usageVariance: '29.000',
  usageVariancePercent: '2.90',
  aboveTolerance: true,
  completionReason: null,
});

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
    if (method === 'GET' && /^\/api\/v1\/production-orders\/\d+$/.test(address)) {
      const next = reads.length > 1 ? reads.shift() : reads[0];
      return typeof next === 'function' ? next() : answer(200, next);
    }
    const cancel = method === 'POST' && /^\/api\/v1\/production-orders\/\d+\/cancel$/.test(address) ? cancels.shift() : undefined;
    if (cancel !== undefined) {
      return cancel();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API and opens the order, waiting for its facts (or for `ready`). */
async function openOrder(roles: readonly Role[], answers: Answers, address = '/production-orders/12') {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await waitFor(() => expect(view.container.querySelector('.facts, .msg--error, .lead-text')).not.toBeNull());
  return view;
}

/** The order requests that changed something, as "METHOD address body" (the sign-in's POST is not one). */
function changes(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/production-orders') && (init?.method ?? 'GET') !== 'GET')
    .map(([input, init]) => `${init?.method} ${String(input)} ${String(init?.body)}`);
}

/** The Order panel's facts, as "term: value" (design 16.7). The hidden "none" behind each "-" is part of the text. */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

/** One line block as text: its heading parts, then each group's title and "label: value" pairs (design 16.7). */
interface BlockText {
  readonly heading: (string | null)[];
  readonly groups: { readonly title: string | null; readonly pairs: string[] }[];
}

/** Every line block of the Materials panel, in order. */
function lineBlocks(): BlockText[] {
  return [...document.querySelectorAll('.line')].map((block) => ({
    heading: [...(block.querySelector('.line__head')?.children ?? [])].map((part) => part.textContent),
    groups: [...block.querySelectorAll('.groups > div')].map((group) => ({
      title: group.querySelector('.group__title')?.textContent ?? null,
      pairs: [...group.querySelectorAll('dt')].map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`),
    })),
  }));
}

/** The title row's controls after the title, as "text class" (design 16.7, 19: primary, secondaries, Refresh). */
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

describe('Production order, facts and lines (US-40, design 16.7)', () => {
  // AC-40.2: "The detail shows every value of AC-14.2 ... A value not yet known is shown as '-'." AC-40.3: "While the
  // order is Created, each line also shows a section headed 'Estimate (recalculated each time the order is opened)'
  // with the estimated leftover applied, the nominal send and the accepted send range, for example '975 to 1,015 kg'
  // (AC-13.2, AC-15.3)." Design 16.7: back link, title "Order #12" with its badge, sub-line, Order panel, one block per
  // line ("1 kg per Bag"; up to 6 decimals, "0.015 kg per Bag"), no complementary orders, the history.
  it('AC-40.2, AC-40.3: shows a Created order with "-" for unknown values and each line\'s estimate', async () => {
    await openOrder(['Warehouse'], { reads: [createdOrder] });

    expect(document.title).toBe(expectedTitle('Order #12'));
    expect(main().getByRole('link', { name: 'Back to production orders' }).getAttribute('href')).toBe('/production-orders');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Order #12 Created');
    expect(main().getByRole('heading', { level: 1 }).querySelector('.badge')?.className).toBe('badge badge--waiting');
    expect(document.querySelector('.page-head .sub')?.textContent).toBe('Shredded cheese 1 kg bag, 1,000 Bag ordered');
    expect(facts()).toEqual([
      'Finished product: Shredded cheese 1 kg bag',
      'Ordered quantity: 1,000 Bag',
      'Status: Created',
      `Created: ${formatLocalTime('2026-11-11T08:00:00Z')} by maria.lopez@example.com`,
      'Produced quantity: -none',
      'Output variance: -none',
      'Tolerance at completion: -none',
      'Completion reason: -none',
    ]);
    expect(main().getByRole('heading', { level: 2, name: 'Materials' })).toBeTruthy();
    expect(lineBlocks()).toEqual([
      {
        heading: ['Cheese', 'kg', '1 kg per Bag'],
        groups: [
          { title: 'Plan', pairs: ['Planned amount: 1,000 kg'] },
          {
            title: 'Estimate (recalculated each time the order is opened)',
            pairs: ['Leftover applied: 5 kg', 'Nominal send: 995 kg', 'Accepted send range: 975 to 1,015 kg'],
          },
        ],
      },
      {
        heading: ['Potato starch', 'kg', '0.015 kg per Bag'],
        groups: [
          { title: 'Plan', pairs: ['Planned amount: 15 kg'] },
          {
            title: 'Estimate (recalculated each time the order is opened)',
            pairs: ['Leftover applied: 0 kg', 'Nominal send: 15 kg', 'Accepted send range: 14.7 to 15.3 kg'],
          },
        ],
      },
    ]);
    // Design 19: each material is a heading under the panel's h2.
    expect(main().getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Cheese', 'Potato starch']);
    expect(main().getByText('No complementary orders for this order.')).toBeTruthy();
    expect(tableCells('History of order #12')).toEqual([
      ['Status', 'Time', 'By', 'Note'],
      ['Created', formatLocalTime('2026-11-11T08:00:00Z'), 'maria.lopez@example.com', '-none'],
    ]);
  });

  // AC-40.2 (AC-14.2: leftover applied, warehouse send, complementary sends, carried leftover), design 5.7 and 17.5: an
  // order in production shows the Sent group, no estimate (the API sends none outside Created), and no Result yet.
  it('AC-40.2: shows an order in production with the Sent figures and no estimate or result', async () => {
    await openOrder(['Production'], { reads: [inProductionOrder] });

    expect(main().getByRole('heading', { level: 1 }).querySelector('.badge')?.className).toBe('badge badge--active');
    expect(lineBlocks()).toEqual([
      {
        heading: ['Cheese', 'kg', '1 kg per Bag'],
        groups: [
          { title: 'Plan', pairs: ['Planned amount: 1,000 kg'] },
          {
            title: 'Sent',
            pairs: [
              'Leftover applied: 5 kg',
              'Warehouse send: 995 kg',
              'Complementary sends: 0 kg',
              'Carried leftover: 0 kg',
            ],
          },
        ],
      },
    ]);
    expect(tableCells('History of order #12').slice(1).map((row) => row[0])).toEqual(['Created', 'InProduction']);
  });

  // AC-40.5, example A (AC-20.5): 'completed order #12 shows Cheese ActualUsage 1,016 kg, RequiredForActualOutput
  // 1,001 kg, usage variance +15 kg and +1.50% with no "Above tolerance"; produced 1,001 Bag, output variance +1 Bag
  // and +0.10%.' AC-40.2: the tolerance in force at completion ("2.00%", design 12.7: no sign), the completion reason,
  // the complementary order (number as a link, status, requested time) and the history with each person's email.
  it('AC-40.5: example A reads exactly as the PRD writes it, with no "Above tolerance"', async () => {
    await openOrder(['Manager'], { reads: [exampleA] });

    expect(facts()).toEqual([
      'Finished product: Shredded cheese 1 kg bag',
      'Ordered quantity: 1,000 Bag',
      'Status: Completed',
      `Created: ${formatLocalTime('2026-11-11T08:00:00Z')} by maria.lopez@example.com`,
      'Produced quantity: 1,001 Bag',
      'Output variance: +1 Bag, +0.10%',
      'Tolerance at completion: 2.00%',
      'Completion reason: Last bag line jammed',
    ]);
    expect(lineBlocks()).toEqual([
      {
        heading: ['Cheese', 'kg', '1 kg per Bag'],
        groups: [
          { title: 'Plan', pairs: ['Planned amount: 1,000 kg'] },
          {
            title: 'Sent',
            pairs: [
              'Leftover applied: 5 kg',
              'Warehouse send: 995 kg',
              'Complementary sends: 20 kg',
              'Carried leftover: 0 kg',
            ],
          },
          {
            title: 'Result',
            pairs: [
              'Leftover entered: 4 kg',
              'Actual usage: 1,016 kg',
              'Required for actual output: 1,001 kg',
              'Usage variance: +15 kg',
              'Usage variance %: +1.50%',
            ],
          },
        ],
      },
    ]);
    expect(screen.queryByText('Above tolerance')).toBeNull();
    expect(tableCells('Complementary orders of order #12')).toEqual([
      ['Number', 'Status', 'Requested'],
      ['#3', 'Sent', formatLocalTime('2026-11-11T11:20:00Z')],
    ]);
    expect(main().getByRole('link', { name: '#3' }).getAttribute('href')).toBe('/complementary-orders/3');
    expect(tableCells('History of order #12').slice(1)).toEqual([
      ['Created', formatLocalTime('2026-11-11T08:00:00Z'), 'maria.lopez@example.com', '-none'],
      ['InProduction', formatLocalTime('2026-11-11T10:02:00Z'), 'jorge.ibarra@example.com', '-none'],
      ['Completed', formatLocalTime('2026-11-11T15:40:00Z'), 'lucia.mendez@example.com', 'Last bag line jammed'],
    ]);
  });

  // AC-40.5, example B (AC-20.6): 'shows +29 kg, +2.90% and "Above tolerance".' AC-40.4: the words sit beside the
  // percentage, as text on the alert tint (design 17.6), not colour only. No leftover, so no completion reason ("-").
  it('AC-40.4, AC-40.5: example B shows +29 kg, +2.90% and "Above tolerance" beside the percentage', async () => {
    await openOrder(['Production'], { reads: [exampleB] });

    const result = lineBlocks()[0]?.groups.find((group) => group.title === 'Result');
    expect(result?.pairs).toEqual([
      'Leftover entered: 0 kg',
      'Actual usage: 1,030 kg',
      'Required for actual output: 1,001 kg',
      'Usage variance: +29 kg',
      'Usage variance %: +2.90% Above tolerance',
    ]);
    const badge = screen.getByText('Above tolerance');
    expect(badge.className).toBe('badge badge--alert');
    expect(badge.closest('dd')?.previousElementSibling?.textContent).toBe('Usage variance %');
    expect(facts()).toContain('Completion reason: -none');
    expect(lineBlocks()[0]?.groups.find((group) => group.title === 'Sent')?.pairs).toContain('Complementary sends: 30 kg');
  });

  // AC-40.4: "When the percentage is empty (decision #49), the cell shows 'n/a' and the line still shows 'Above
  // tolerance' when the API flags it." Design 16.7: "n/a" only on a completed line.
  it('AC-40.4: a completed line with no percentage shows "n/a", with "Above tolerance" when flagged', async () => {
    const tiny = completedOrder({
      complementarySends: '0.000',
      leftoverEntered: '0.000',
      actualUsage: '0.004',
      usageVariance: '0.004',
      usageVariancePercent: null,
      aboveTolerance: true,
      completionReason: null,
    });
    await openOrder(['Warehouse'], { reads: [tiny] });

    const result = lineBlocks()[0]?.groups.find((group) => group.title === 'Result');
    expect(result?.pairs.at(-1)).toBe('Usage variance %: n/a Above tolerance');
    expect(result?.pairs).toContain('Usage variance: +0.004 kg');
  });

  // AC-40.2, AC-44.1: a Cancelled order shows its cancellation reason (design 16.7: only the reason that applies, its
  // line breaks kept, design 12.8). Design 5.7: "After cancellation, values fixed so far stay", so an order cancelled
  // in production keeps its Sent figures; nothing was completed, so there is no Result.
  it('AC-40.2: a Cancelled order shows its cancellation reason and keeps the figures fixed before', async () => {
    const cancelled = {
      ...inProductionOrder,
      status: 'Cancelled',
      cancellationReason: 'Line down\nfor repairs',
      history: [createdEntry, sentEntry, { status: 'Cancelled', at: '2026-11-11T12:00:00Z', by: maria, note: 'Line down\nfor repairs' }],
    };
    await openOrder(['Manager'], { reads: [cancelled] });

    expect(facts().at(-1)).toBe('Cancellation reason: Line downfor repairs');
    expect(document.querySelector('.facts .wide dd br')).not.toBeNull();
    expect(lineBlocks()[0]?.groups.map((group) => group.title)).toEqual(['Plan', 'Sent']);
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });

  // AC-40.7, F-12, design 16.7 and 16.34: '"Order #99 not found." with "See all production orders"', titled "Order not
  // found".
  it('AC-40.7: an unknown order shows "Order not found" with the API message and a link to the list', async () => {
    await openOrder(['Production'], { reads: [() => refusal(404, 'not-found', 'Order #99 not found.')] }, '/production-orders/99');

    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Order not found');
    expect(main().getByText('Order #99 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all production orders' }).getAttribute('href')).toBe('/production-orders');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Order not found')));
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, and no
  // order: no facts, no lines and no actions.
  it('F-2: a read with no answer shows the message and Try again, and no order', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/production-orders/12');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Order #12');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelector('.facts, .line')).toBeNull();
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
  });

  // F-14, design 12.6: Refresh reads the order again and shows it as it is now (here sent by someone else meanwhile),
  // with the actions of its new status.
  it('F-14: Refresh shows the order as it is now', async () => {
    await openOrder(['Manager'], { reads: [createdOrder] });
    const user = userEvent.setup();
    expect(titleRowActions()[0]).toBe('Send materials btn btn--primary');
    // From now on the API answers with the order sent. (Not queued behind the first answer: StrictMode reads twice
    // when the screen opens, which would use up a queued answer.)
    answerApi({ reads: [inProductionOrder] });

    await user.click(main().getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Order #12 InProduction'));
    expect(titleRowActions()[0]).toBe('Complete order btn btn--primary');
    expect(lineBlocks()[0]?.groups.map((group) => group.title)).toEqual(['Plan', 'Sent']);
  });
});

/** Each status as the API sends it, with its order (design 5.7). */
const ordersByStatus = {
  Created: createdOrder,
  InProduction: inProductionOrder,
  Completed: exampleA,
  Cancelled: { ...createdOrder, status: 'Cancelled', cancellationReason: 'Customer order withdrawn' },
} as const;

describe('Production order actions (F-11, AC-40.6)', () => {
  // AC-40.6: "Following F-11, the detail offers: on a Created order, Send materials (Warehouse, Manager) and Cancel
  // order (Manager); on an InProduction order, Complete order and Request extra material (Production, Manager) and
  // Cancel order (Manager); on a Completed or Cancelled order, no action." Design 16.7, 19: the primary first, then the
  // secondaries, Refresh always and last. Design 12.10: a user with several roles gets every action any of them allows.
  it.each<[keyof typeof ordersByStatus, Role[], string[]]>([
    ['Created', ['Warehouse'], ['Send materials btn btn--primary']],
    ['Created', ['Production'], []],
    ['Created', ['Manager'], ['Send materials btn btn--primary', 'Cancel order btn btn--secondary']],
    ['Created', ['Warehouse', 'Production'], ['Send materials btn btn--primary']],
    ['InProduction', ['Warehouse'], []],
    ['InProduction', ['Production'], ['Complete order btn btn--primary', 'Request extra material btn btn--secondary']],
    [
      'InProduction',
      ['Manager'],
      ['Complete order btn btn--primary', 'Request extra material btn btn--secondary', 'Cancel order btn btn--secondary'],
    ],
    ['InProduction', ['Warehouse', 'Production'], ['Complete order btn btn--primary', 'Request extra material btn btn--secondary']],
    ['Completed', ['Warehouse'], []],
    ['Completed', ['Production'], []],
    ['Completed', ['Manager'], []],
    ['Cancelled', ['Warehouse'], []],
    ['Cancelled', ['Production'], []],
    ['Cancelled', ['Manager'], []],
  ])('AC-40.6: a %s order offers %j users exactly %j', async (status, roles, expected) => {
    await openOrder(roles, { reads: [ordersByStatus[status]] });

    expect(titleRowActions()).toEqual([...expected, 'Refresh btn btn--secondary']);
  });

  // AC-40.6, design 12.1 and 16.7: the primary and the form actions open their screens at the order's address.
  it('AC-40.6: Send materials, Complete order and Request extra material open their forms', async () => {
    const created = await openOrder(['Manager'], { reads: [createdOrder] });
    expect(main().getByRole('link', { name: 'Send materials' }).getAttribute('href')).toBe('/production-orders/12/send');
    created.unmount();

    await openOrder(['Manager'], { reads: [inProductionOrder] });
    expect(main().getByRole('link', { name: 'Complete order' }).getAttribute('href')).toBe('/production-orders/12/complete');
    expect(main().getByRole('link', { name: 'Request extra material' }).getAttribute('href')).toBe(
      '/production-orders/12/request-material',
    );
  });

  // F-11, design 12.10: a control none of the user's roles allows is not offered, whatever the status. Proven on the
  // function the title row uses, for roles that allow no order action (none, Seller only) and for a status that allows
  // none. Design 16.7's "only the secondary actions, no primary" cannot happen with PRD 4.2's roles (every role that may
  // take a secondary action may also take that status's primary one), so it has no case of its own.
  it('F-11: offers no action that the roles or the status do not allow', () => {
    expect(offeredActions(12, 'InProduction', [])).toEqual({ primary: null, secondary: [] });
    expect(offeredActions(12, 'Created', ['Seller'])).toEqual({ primary: null, secondary: [] });
    expect(offeredActions(12, 'InProduction', ['Manager'])).toEqual({ primary: 'complete', secondary: ['request', 'cancel'] });
    expect(offeredActions(12, 'Completed', ['Warehouse', 'Production', 'Manager'])).toEqual({ primary: null, secondary: [] });
  });
});

describe('Cancel order (US-44, design 16.7)', () => {
  // AC-44.1: "On a Created or InProduction order, Cancel order opens the F-5 dialog with a required reason field. A
  // blank reason shows 'Reason is required.' in the dialog and sends nothing. On success the detail shows Cancelled with
  // the reason." Design 16.7, 18.6: title "Cancel order #12 for 1,000 Bag of Shredded cheese 1 kg bag?", body "This
  // cannot be undone.", "Reason" (textarea, hint), "Go back" and the red "Cancel order"; focus on the reason (design
  // 12.5). F-5: Go back sends nothing. Design 18.5: banner "Order #12 is now Cancelled.".
  it('AC-44.1: refuses a blank reason, then cancels with the reason; the order shows Cancelled', async () => {
    // Short, so typing it stays quick when the machine is busy (each key is a simulated key press).
    const reason = 'Withdrawn';
    const cancelled = {
      ...createdOrder,
      status: 'Cancelled',
      cancellationReason: reason,
      lines: createdOrder.lines.map((line) => ({ ...line, estimate: null })),
      history: [createdEntry, { status: 'Cancelled', at: '2026-11-11T09:00:00Z', by: maria, note: reason }],
    };
    await openOrder(['Manager'], { reads: [createdOrder], cancels: [() => answer(200, cancelled)] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel order' }));
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Cancel order #12 for 1,000 Bag of Shredded cheese 1 kg bag?',
    );
    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe('This cannot be undone.');
    const field = within(dialog()).getByLabelText<HTMLTextAreaElement>('Reason');
    expect(field.tagName).toBe('TEXTAREA');
    expect(document.activeElement).toBe(field);
    expect(within(dialog()).getByText('Up to 500 characters. Shown in the order history.')).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Cancel order' }).className).toBe('btn btn--danger');

    // F-5: Go back sends nothing.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);

    // AC-44.1: a blank reason (only spaces) is refused in the dialog, under the field and in its message area.
    await user.click(main().getByRole('button', { name: 'Cancel order' }));
    await user.type(within(dialog()).getByLabelText('Reason'), '  ');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel order' }));
    expect(areaLines(dialog())).toEqual(['Reason is required.']);
    expect(dialog().querySelector('#reason-error')?.textContent).toBe('Reason is required.');
    expect(within(dialog()).getByLabelText('Reason').getAttribute('aria-invalid')).toBe('true');
    expect(changes()).toEqual([]);

    await user.clear(within(dialog()).getByLabelText('Reason'));
    await user.type(within(dialog()).getByLabelText('Reason'), reason);
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel order' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(changes()).toEqual([`POST /api/v1/production-orders/12/cancel {"reason":"${reason}"}`]);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Order #12 Cancelled');
    expect(facts()).toContain(`Cancellation reason: ${reason}`);
    expect(bannerText()).toBe('Order #12 is now Cancelled.');
    // AC-40.6: a Cancelled order offers no action; F-4: the record as the API returned it (no estimate any more).
    expect(titleRowActions()).toEqual(['Refresh btn btn--secondary']);
    expect(lineBlocks()[0]?.groups.map((group) => group.title)).toEqual(['Plan']);
    expect(tableCells('History of order #12').at(-1)?.[3]).toBe(reason);
    expect(currentAddress()).toBe('/production-orders/12');
  });

  // AC-44.2: "For an InProduction order, the dialog also says 'Material already sent stays in production storage as
  // leftover.' (AC-21.3)." Design 18.6: after "This cannot be undone.".
  it('AC-44.2: for an order in production, the dialog says the material stays as leftover', async () => {
    await openOrder(['Manager'], { reads: [inProductionOrder] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel order' }));

    expect(dialog().querySelector('.dialog__body > p')?.textContent).toBe(
      'This cannot be undone. Material already sent stays in production storage as leftover.',
    );
  });

  // AC-44.3: "Refusals follow F-1, for example an order completed by someone else in the meantime (AC-21.5)." Design
  // 16.7, 12.5: the refusal "Order #12 is completed and cannot be cancelled." shows in the dialog after "Nothing was
  // changed.", the reason stays; on Go back it is copied to the screen, and the order is not reloaded by itself.
  it('AC-44.3: shows a refusal in the dialog with the reason kept, and copies it to the screen on Go back', async () => {
    const message = 'Order #12 is completed and cannot be cancelled.';
    const view = await openOrder(['Manager'], {
      reads: [createdOrder],
      cancels: [() => refusal(409, 'order-completed', message)],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel order' }));
    await user.type(within(dialog()).getByLabelText('Reason'), 'No');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel order' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]));
    expect(within(dialog()).getByLabelText<HTMLTextAreaElement>('Reason').value).toBe('No');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', message]);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Order #12 Created');
    expect(bannerText()).toBeNull();
  });

  // AC-44.3, F-1, design 12.4: a refusal with a field message for `reason` puts it under the field too, word for word.
  it('AC-44.3: puts the API\'s reason message under the field', async () => {
    const message = 'Reason must be 500 characters or fewer.';
    await openOrder(['Manager'], {
      reads: [createdOrder],
      cancels: [() => refusal(400, 'validation', message, { reason: [message] })],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Cancel order' }));
    await user.type(within(dialog()).getByLabelText('Reason'), 'x');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel order' }));

    await waitFor(() => expect(dialog().querySelector('#reason-error')?.textContent).toBe(message));
    expect(areaLines(dialog())).toEqual(['Nothing was changed.', message]);
  });
});
