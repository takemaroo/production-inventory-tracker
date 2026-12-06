import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of New production order (US-41: AC-41.1 to AC-41.3; F-1, F-3, F-4, F-7, F-13; design 16.6, 12.4,
// 12.9). The whole front end is drawn at /production-orders/new (router, frame, session, the real request function);
// the API is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

const dot = String.fromCodePoint(0x00b7);

/**
 * A decimal exactly as the API writes it, for example "1000.000": JSON.rawJSON makes JSON.stringify write the text as
 * that bare number, so the screen receives what the API really sends (architecture 16, "Exact decimals").
 */
const exact = (text: string) => JSON.rawJSON(text);

/** A finished product as the API sends it (design 5.4). */
function finishedProduct(id: number, name: string, unit = 'Bag'): Item {
  return { id, name, description: null, type: 'FinishedProduct', unitId: 2, unit, createdAt: '2026-11-11T09:30:00Z' };
}

/** Design 16.6's example: Shredded cheese 1 kg bag (#7), in Bag. */
const shreddedCheese = finishedProduct(7, 'Shredded cheese 1 kg bag');
const cheeseWheel = finishedProduct(9, 'Cheese wheel', 'Wheel');

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };

/**
 * Design 5.7: order #13 as the `201` answer and the detail's read give it, Created, with one line and its estimate
 * (AC-13.1, AC-13.2).
 */
const createdOrder = {
  number: 13,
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
  lines: [
    {
      itemId: 3,
      itemName: 'Cheese',
      unit: 'kg',
      amountPerUnit: exact('1.000000'),
      plannedAmount: exact('1000.000'),
      estimate: {
        leftoverApplied: exact('0.000'),
        nominalSend: exact('1000.000'),
        sendRangeMin: exact('980.000'),
        sendRangeMax: exact('1020.000'),
        tolerancePercent: exact('2.00'),
      },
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
    },
  ],
  complementaryOrders: [],
  history: [{ status: 'Created', at: '2026-11-11T08:00:00Z', by: maria, note: null }],
};

/** A refusal as the API writes it (design 6, 7.2): `errors` only for a `400` with a field message. */
function refusal(status: number, code: string, detail: string, field?: string): Response {
  const errors = field === undefined ? undefined : { [field]: [detail] };
  return answer(status, { status, code, detail, errors });
}

/**
 * Answers the finished-product list with `products` (one page, design 2.5), each `POST /production-orders` with the
 * next of `creates` (a promise of a response, so a test can hold one back), and `GET /production-orders/13` with the
 * created order. Any other request fails the test.
 */
function answerApi(products: readonly Item[], creates: (() => Promise<Response>)[] = []) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/items?')) {
      return answer(200, { items: products, page: 1, pageSize: 100, totalCount: products.length });
    }
    if (method === 'POST' && address === '/api/v1/production-orders') {
      const next = creates.shift();
      if (next !== undefined) {
        return next();
      }
    }
    if (method === 'GET' && address === '/api/v1/production-orders/13') {
      return answer(200, createdOrder);
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in as a Manager and opens the form, waiting for its title. */
async function openForm(products: readonly Item[] = [shreddedCheese, cheeseWheel], creates: (() => Promise<Response>)[] = []) {
  await signInAs(stubs, ['Manager']);
  answerApi(products, creates);
  const view = openAt('/production-orders/new');
  await screen.findByRole('heading', { level: 1, name: 'New production order' });
  return view;
}

/** The picker, once its products are in (it is read-only while they load, design 12.9). */
async function waitForPicker(): Promise<HTMLInputElement> {
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Finished product' });
  await waitFor(() => expect(input.readOnly).toBe(false));
  return input;
}

/** Chooses a product by typing part of its name and pressing Enter (design 12.9). */
async function chooseProduct(typed: string): Promise<void> {
  const user = userEvent.setup();
  await user.type(await waitForPicker(), `${typed}{Enter}`);
}

const quantityField = () => screen.getByLabelText<HTMLInputElement>('Ordered quantity');
const sendButton = () => within(screen.getByRole('main')).getByRole('button', { name: 'Create order' });

/** The create requests sent, as their bodies (the raw JSON text). */
function createBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input) === '/api/v1/production-orders' && init?.method === 'POST')
    .map(([, init]) => String(init?.body));
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...view.container.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** A field's own message, through its `aria-describedby` (design 12.4). */
function errorOf(input: HTMLElement): string | null | undefined {
  const errorId = (input.getAttribute('aria-describedby') ?? '').split(' ').find((id) => id.endsWith('-error')) ?? '';
  return document.getElementById(errorId)?.textContent;
}

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

describe('New production order (US-41, design 16.6)', () => {
  // AC-41.1: "a finished product picker (finished products only, F-13) and an ordered quantity with the product's unit
  // beside it." Design 16.6: the back link, the title, the labels, "Create order"; the picker reads every page of
  // GET /items?type=FinishedProduct (design 12.9).
  it('AC-41.1: shows the back link, the finished product picker, the quantity with its unit and the button', async () => {
    const view = await openForm();
    const picker = await waitForPicker();

    const itemReads = fetchStub.mock.calls.map(([input]) => String(input)).filter((a) => a.startsWith('/api/v1/items'));
    // A Set, because StrictMode (as in src/main.tsx) runs each effect twice while testing.
    expect(new Set(itemReads)).toEqual(new Set(['/api/v1/items?type=FinishedProduct&page=1&pageSize=100']));
    expect(picker.getAttribute('name')).toBe('finishedProductId');
    const back = within(screen.getByRole('main')).getByRole('link', { name: 'Back to production orders' });
    expect(back.getAttribute('href')).toBe('/production-orders');
    expect(quantityField().getAttribute('inputmode')).toBe('decimal');
    // The unit place beside the quantity is blank until a product is chosen.
    expect(view.container.querySelector('.with-unit .unit')?.textContent).toBe('');
    expect(sendButton().className).toBe('btn btn--primary');
    expect(sendButton().getAttribute('type')).toBe('submit');
    await waitFor(() => expect(document.title).toBe(expectedTitle('New production order')));

    await chooseProduct('wheel');
    expect(picker.value).toBe('Cheese wheel');
    expect(document.getElementById('finishedProductId-suffix')?.textContent).toBe(`(#9) ${dot} Wheel`);
    expect(view.container.querySelector('.with-unit .unit')?.textContent).toBe('Wheel');
    expect(quantityField().getAttribute('aria-describedby')).toBe('orderedQuantity-unit');
  });

  // AC-41.1: "On success the new order's detail opens, Created, with its estimate (AC-40.3)." Design 16.6: POST
  // /production-orders with finishedProductId and orderedQuantity; banner "Order #13 is now Created." (design 18.5).
  // T-052: the form's history entry is replaced by the detail. Architecture 16: the typed digits go as a JSON number.
  it('AC-41.1: creates the order and opens its detail in place of the form, with the banner', async () => {
    const user = userEvent.setup();
    await openForm(undefined, [() => Promise.resolve(answer(201, createdOrder))]);
    await chooseProduct('shred');
    await user.type(quantityField(), ' 1000 ');
    const historyLength = window.history.length;
    await user.click(sendButton());

    await screen.findByRole('heading', { level: 1, name: 'Order #13 Created' });
    expect(createBodies()).toEqual(['{"finishedProductId":7,"orderedQuantity":1000}']);
    expect(currentAddress()).toBe('/production-orders/13');
    // Replaced, not pushed: the history has the same number of entries as before the click.
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Order #13 is now Created.'));
    // AC-40.3: the detail shows the estimate the API worked out.
    expect(await screen.findByText('Estimate (recalculated each time the order is opened)')).toBeTruthy();
  });

  // Architecture 16: decimals are sent exactly as typed, never through a JavaScript number (which would turn
  // 999999999999999.999 into 1000000000000000). The 3-decimal rule is the API's (AC-13.3).
  it('sends the typed digits of a decimal quantity exactly', async () => {
    const user = userEvent.setup();
    await openForm(undefined, [() => Promise.resolve(answer(201, createdOrder))]);
    await chooseProduct('#7');
    await user.type(quantityField(), '999999999999999.999');
    await user.click(sendButton());

    await screen.findByRole('heading', { level: 1, name: 'Order #13 Created' });
    expect(createBodies()).toEqual(['{"finishedProductId":7,"orderedQuantity":999999999999999.999}']);
  });

  // AC-41.2: "Refusals follow F-1, for example a finished product with no recipe, or an ordered quantity of 0 or with
  // more than 3 decimal places (AC-13.3)." Design 7.2 and 16.6 give the messages; F-1: "Nothing was changed." and the
  // message word for word, a field message also under its field, every input kept, focus on the message area.
  it.each([
    ['no recipe', refusal(400, 'no-recipe', 'Shredded cheese 1 kg bag has no recipe. Set its recipe before creating an order.'), null],
    ['a quantity of 0', refusal(400, 'validation', 'Ordered quantity must be greater than 0.', 'orderedQuantity'), 'orderedQuantity'],
    ['4 decimals', refusal(400, 'validation', 'Ordered quantity can have at most 3 decimal places.', 'orderedQuantity'), 'orderedQuantity'],
    ['a raw material', refusal(400, 'order-not-finished-product', 'Orders are for finished products only. Cheese is a raw material.'), null],
    ['a deleted product', refusal(400, 'validation', 'Item 7 does not exist.', 'finishedProductId'), 'finishedProductId'],
  ])('AC-41.2: a refusal for %s is shown word for word and keeps the input', async (_case, response, field) => {
    const user = userEvent.setup();
    const message = String((await response.clone().json()).detail);
    const view = await openForm(undefined, [() => Promise.resolve(response)]);
    await chooseProduct('shred');
    await user.type(quantityField(), '0.0001');
    await user.click(sendButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', message]));
    await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('.msg--error')));
    const picker = screen.getByRole<HTMLInputElement>('combobox', { name: 'Finished product' });
    if (field === 'orderedQuantity') {
      expect(quantityField().getAttribute('aria-invalid')).toBe('true');
      expect(errorOf(quantityField())).toBe(message);
    } else if (field === 'finishedProductId') {
      expect(errorOf(picker)).toBe(message);
    } else {
      // A message with no `errors` key is in the message area only (design 12.4).
      expect(view.container.querySelectorAll('.field-error, [id$="-error"]')).toHaveLength(0);
    }
    // F-1: everything typed stays, the chosen product included; nothing is shown as saved.
    expect([picker.value, quantityField().value]).toEqual(['Shredded cheese 1 kg bag', '0.0001']);
    expect(document.getElementById('finishedProductId-suffix')?.textContent).toBe(`(#7) ${dot} Bag`);
    expect(currentAddress()).toBe('/production-orders/new');
    expect(bannerText()).toBeNull();
  });

  // F-2, design 12.4: no answer is not a refusal: the fixed sentence, without "Nothing was changed.", the input kept,
  // and the request is never sent again by itself.
  it('F-2: a network failure shows the fixed sentence and keeps the input', async () => {
    const user = userEvent.setup();
    const view = await openForm(undefined, [() => Promise.reject(new TypeError('Failed to fetch'))]);
    await chooseProduct('shred');
    await user.type(quantityField(), '500');
    await user.click(sendButton());

    await waitFor(() =>
      expect(areaLines(view)).toEqual(['Cannot reach the API. Check that it is running, then try again.']),
    );
    expect(quantityField().value).toBe('500');
    expect(createBodies()).toHaveLength(1);
  });

  // AC-41.3: 'With no finished products, the picker says "No finished products yet." and nothing can be saved.' Design
  // 16.6, 12.9: the sentence replaces the picker and the button is not shown.
  it('AC-41.3: with no finished products, shows the sentence and no button', async () => {
    await openForm([]);
    expect(await screen.findByText('No finished products yet.')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(within(screen.getByRole('main')).queryByRole('button', { name: 'Create order' })).toBeNull();
  });

  // F-13, design 12.9 and 18.3: typed text that was not chosen from the list is refused with "Choose an item from the
  // list." and nothing is sent; an empty picker and quantity give the API's wording (design 12.4), in field order.
  it('F-13: refuses an empty form, then typed but unchosen text, sending nothing', async () => {
    const user = userEvent.setup();
    const view = await openForm();
    const picker = await waitForPicker();

    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Finished product is required.', 'Ordered quantity is required.']);
    expect(errorOf(picker)).toBe('Finished product is required.');
    expect(errorOf(quantityField())).toBe('Ordered quantity is required.');
    await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('.msg--error')));

    // Typed, even exactly a name, but never chosen: no id to send.
    await user.type(picker, 'Cheese wheel');
    await user.keyboard('{Escape}');
    await user.type(quantityField(), '10');
    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Choose an item from the list.']);
    expect(errorOf(picker)).toBe('Choose an item from the list.');
    expect(picker.getAttribute('aria-invalid')).toBe('true');
    expect(createBodies()).toEqual([]);
    // A failed check is not a refusal: no "Nothing was changed." line (design 12.4).
    expect(view.container.querySelector('.msg__lead')).toBeNull();
  });

  // F-7, design 12.7 and 18.3: "1,5", "1 000", "-5" and "1e3" show "Enter a number such as 995 or 995.5." under the
  // quantity, and nothing is sent.
  it.each(['1,5', '1 000', '-5', '1e3'])('F-7: the ordered quantity "%s" is refused, nothing sent', async (typed) => {
    const user = userEvent.setup();
    const view = await openForm();
    await chooseProduct('shred');
    await user.type(quantityField(), typed);
    await user.click(sendButton());

    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(errorOf(quantityField())).toBe('Enter a number such as 995 or 995.5.');
    expect(quantityField().value).toBe(typed);
    expect(createBodies()).toEqual([]);
  });

  // F-3: "Pressing it twice, or pressing Enter twice, sends one request." The button is busy meanwhile; after a refusal
  // it can be used again.
  it('F-3: a double click and a double Enter each send one request', async () => {
    const user = userEvent.setup();
    let release: (response: Response) => void = () => {};
    const held = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    await openForm(undefined, [held, held]);
    await chooseProduct('shred');
    await user.type(quantityField(), '0');

    await user.dblClick(sendButton());
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    expect(createBodies()).toHaveLength(1);
    release(refusal(400, 'validation', 'Ordered quantity must be greater than 0.', 'orderedQuantity'));
    await waitFor(() => expect(sendButton().getAttribute('aria-disabled')).toBeNull());

    await user.clear(quantityField());
    await user.type(quantityField(), '5{Enter}{Enter}');
    expect(createBodies()).toHaveLength(2);
    release(answer(201, createdOrder));
    await screen.findByRole('heading', { level: 1, name: 'Order #13 Created' });
  });
});
