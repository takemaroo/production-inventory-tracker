import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of New return (US-48: AC-48.2, AC-48.4; F-1, F-3, F-7, F-11, F-13; design 16.15, 12.4, 12.9; decisions
// #207, #214). The whole front end is drawn at /returns/new (router, frame, session, the real request function); the API
// is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** A decimal exactly as the API writes it ("20.000"), so the screen receives what the API really sends. */
const exact = (text: string) => JSON.rawJSON(text);

const maria = { id: '5a7e', email: 'maria.lopez@example.com' };

/** A raw material as the API sends it (design 5.4). */
function rawMaterial(id: number, name: string, unit = 'kg'): Item {
  return { id, name, description: null, type: 'RawMaterial', unitId: 1, unit, createdAt: '2026-11-11T09:30:00Z' };
}

const cheese = rawMaterial(3, 'Cheese');
const flour = rawMaterial(5, 'Flour', 'Bag');

/** Design 5.5: a raw material's stock row, with `freeLeftover` as given. */
function stockRow(item: Item, freeLeftover: unknown) {
  return {
    itemId: item.id,
    itemName: item.name,
    itemType: 'RawMaterial',
    unit: item.unit,
    warehouse: 1200,
    productionStorage: 20,
    openDemand: 0,
    committedToOrder: 0,
    committedOrderNumber: null,
    pendingReturns: 0,
    freeLeftover,
  };
}

/** Design 5.9's example: return #5 of 20 kg of Cheese for order #9, Pending. */
const createdReturn = {
  number: 5,
  itemId: 3,
  itemName: 'Cheese',
  unit: 'kg',
  quantity: exact('20.000'),
  reason: 'Order #9 cancelled, cheese not needed this week',
  orderNumber: 9,
  status: 'Pending',
  history: [{ status: 'Pending', at: '2026-11-11T16:05:00Z', by: maria, note: null }],
};

/** A refusal as the API writes it (design 6), with field messages when given. */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** What the stubbed API answers. */
interface Answers {
  readonly materials?: readonly Item[];
  /** Each `GET /stock/{id}`: the row for that item, or a response. */
  readonly stock?: (itemId: number) => Response;
  /** Each `POST /returns` in turn. */
  readonly creates?: (() => Promise<Response> | Response)[];
}

/** Answers the API as `answers` says, and the new return's own read. Any other request fails the test. */
function answerApi(answers: Answers = {}) {
  const materials = answers.materials ?? [cheese, flour];
  const creates = [...(answers.creates ?? [])];
  const stock = answers.stock ?? ((itemId: number) => answer(200, stockRow(itemId === 3 ? cheese : flour, exact('20.000'))));
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/items?')) {
      return answer(200, { items: materials, page: 1, pageSize: 100, totalCount: materials.length });
    }
    const stockMatch = /^\/api\/v1\/stock\/(\d+)$/.exec(address);
    if (method === 'GET' && stockMatch !== null) {
      return stock(Number(stockMatch[1]));
    }
    if (method === 'GET' && address === '/api/v1/returns/5') {
      return answer(200, createdReturn);
    }
    const create = method === 'POST' && address === '/api/v1/returns' ? creates.shift() : undefined;
    if (create !== undefined) {
      return create();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in as a Manager and opens the form, waiting until the raw materials are in. */
async function openForm(answers: Answers = {}) {
  await signInAs(stubs, ['Manager']);
  answerApi(answers);
  const view = openAt('/returns/new');
  await screen.findByRole('heading', { level: 1, name: 'New return' });
  if ((answers.materials ?? [cheese]).length > 0) {
    await waitFor(() => expect(picker().readOnly).toBe(false));
  }
  return view;
}

const picker = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
const quantityField = () => screen.getByLabelText<HTMLInputElement>('Quantity');
const reasonField = () => screen.getByLabelText<HTMLTextAreaElement>('Reason');
const orderField = () => screen.getByLabelText<HTMLInputElement>('Order number (optional)');
const createButton = () => within(screen.getByRole('main')).getByRole('button', { name: 'Create return' });

/** The `POST /returns` bodies sent, as their raw JSON text. */
function createBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input) === '/api/v1/returns' && init?.method === 'POST')
    .map(([, init]) => String(init?.body));
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(): (string | null)[] {
  return [...document.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** A field's own message, through its `aria-describedby` (design 12.4). */
function errorOf(input: HTMLElement): string | null | undefined {
  const errorId = (input.getAttribute('aria-describedby') ?? '').split(' ').find((id) => id.endsWith('-error')) ?? '';
  return document.getElementById(errorId)?.textContent;
}

/** The line under the picker, through its `aria-describedby` (the picker's hint). */
function pickerHint(): string | null | undefined {
  const hintId = (picker().getAttribute('aria-describedby') ?? '').split(' ').find((id) => id.endsWith('-hint'));
  return hintId === undefined ? null : document.getElementById(hintId)?.textContent;
}

/** Fills the whole form: Cheese chosen, 20, the reason, and `order` as the order number. */
async function fillForm(order = '9') {
  const user = userEvent.setup();
  await user.type(picker(), 'Chee{Enter}');
  await user.type(quantityField(), '20');
  await user.type(reasonField(), 'Order #9 cancelled, cheese not needed this week');
  if (order !== '') {
    await user.type(orderField(), order);
  }
  return user;
}

describe('New return (US-48, design 16.15)', () => {
  // AC-48.2: "A Manager opens New return: a raw material picker, the material's current free leftover beside it ("Free
  // leftover now: 20 kg"), a quantity, a required reason and an optional order number. On success the return is
  // Pending, and the screen says, for example, "Return #5 of 20 kg of Cheese is waiting for the warehouse."" Design
  // 16.15: labels, hints, `GET /stock/{itemId}` for the line, `POST /returns`, then the return opens (Back skips the
  // form, design 12.1).
  it('AC-48.2: shows the free leftover, creates the return and opens it with the banner', async () => {
    await openForm({ creates: [() => answer(201, createdReturn)] });

    expect(document.title).toBe(expectedTitle('New return'));
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Back to returns' }).getAttribute('href')).toBe('/returns');
    expect(screen.getByText('Up to 500 characters.')).toBeTruthy();
    expect(screen.getByText('The production order this leftover came from.')).toBeTruthy();
    expect(reasonField().tagName).toBe('TEXTAREA');
    expect(orderField().getAttribute('inputmode')).toBe('numeric');
    expect(quantityField().getAttribute('inputmode')).toBe('decimal');
    // Nothing chosen: no free leftover line yet.
    expect(pickerHint()).toBeNull();

    const user = await fillForm();

    // AC-48.2: the chosen material's free leftover, under the picker and read with it; the unit beside the quantity.
    await waitFor(() => expect(pickerHint()).toBe('Free leftover now: 20 kg'));
    expect(fetchStub.mock.calls.some(([input]) => String(input) === '/api/v1/stock/3')).toBe(true);
    expect(document.querySelector('#quantity-unit')?.textContent).toBe('kg');

    await user.click(createButton());

    await waitFor(() => expect(currentAddress()).toBe('/returns/5'));
    expect(createBodies()).toEqual([
      '{"itemId":3,"quantity":20,"reason":"Order #9 cancelled, cheese not needed this week","orderNumber":9}',
    ]);
    await screen.findByRole('heading', { level: 1, name: 'Return #5 Pending' });
    expect(document.querySelector('.msg--success .msg__body')?.textContent).toBe(
      'Return #5 of 20 kg of Cheese is waiting for the warehouse.',
    );
  });

  // Design 16.15: "`orderNumber` (omitted when empty)". The quantity is sent as typed (architecture 16).
  it('AC-48.2: leaves the order number out when the field is empty', async () => {
    await openForm({ creates: [() => answer(201, { ...createdReturn, orderNumber: null })] });
    const user = await fillForm('');
    await user.clear(quantityField());
    await user.type(quantityField(), '20.50');

    await user.click(createButton());

    await waitFor(() => expect(currentAddress()).toBe('/returns/5'));
    expect(createBodies()).toEqual(['{"itemId":3,"quantity":20.50,"reason":"Order #9 cancelled, cheese not needed this week"}']);
  });

  // Design 16.15, decision #214: '"Free leftover now: -" if that read fails'; the form still works.
  it('decision #214: a failed stock read shows "Free leftover now: -"', async () => {
    await openForm({ stock: () => refusal(500, 'internal', 'Something went wrong.') });
    const user = userEvent.setup();

    await user.type(picker(), 'Chee{Enter}');

    await waitFor(() => expect(pickerHint()).toBe('Free leftover now: -'));
    expect(areaLines()).toEqual([]);
    expect(createButton()).toBeTruthy();
  });

  // AC-48.2, design 12.9: the line belongs to the chosen material. Choosing another reads its own; typing over the
  // choice (nothing chosen) removes the line.
  it('AC-48.2: the line follows the chosen material', async () => {
    await openForm({ stock: (itemId) => answer(200, stockRow(itemId === 3 ? cheese : flour, itemId === 3 ? 20 : exact('1015.500'))) });
    const user = userEvent.setup();

    await user.type(picker(), 'Chee{Enter}');
    await waitFor(() => expect(pickerHint()).toBe('Free leftover now: 20 kg'));
    await user.clear(picker());
    expect(pickerHint()).toBeNull();
    await user.type(picker(), 'Flo{Enter}');
    await waitFor(() => expect(pickerHint()).toBe('Free leftover now: 1,015.5 Bag'));
  });

  // Design 12.4, 16.15: '"Item is required.", "Quantity is required.", "Reason is required."', in the order of the
  // fields, in the message area (which takes focus) and under each field; nothing is sent.
  it('design 12.4: an empty form shows the three required messages and sends nothing', async () => {
    await openForm();
    const user = userEvent.setup();

    await user.click(createButton());

    expect(areaLines()).toEqual(['Item is required.', 'Quantity is required.', 'Reason is required.']);
    expect(document.activeElement).toBe(document.querySelector('.msg--error'));
    expect(errorOf(picker())).toBe('Item is required.');
    expect(errorOf(quantityField())).toBe('Quantity is required.');
    expect(errorOf(reasonField())).toBe('Reason is required.');
    expect(orderField().getAttribute('aria-invalid')).toBeNull();
    expect(createBodies()).toEqual([]);
  });

  // F-7, F-13, decision #207: a quantity that is not digits with at most one dot, typed but unchosen material text, a
  // reason of spaces only, and an order number that is not a whole number are refused on screen, and nothing is sent.
  it('F-7, F-13, decision #207: refuses each bad value on screen, keeping the input', async () => {
    await openForm();
    const user = userEvent.setup();
    await user.type(picker(), 'Chee');
    await user.keyboard('{Escape}');
    await user.type(quantityField(), '1,5');
    await user.type(reasonField(), '   ');
    await user.type(orderField(), '12a');

    await user.click(createButton());

    expect(areaLines()).toEqual([
      'Choose a material from the list.',
      'Enter a number such as 995 or 995.5.',
      'Reason is required.',
      'Enter an order number such as 12, or leave it empty.',
    ]);
    expect(errorOf(orderField())).toBe('Enter an order number such as 12, or leave it empty.');
    expect(orderField().value).toBe('12a');
    expect(quantityField().value).toBe('1,5');
    expect(createBodies()).toEqual([]);
  });

  // Decision #207: "0" and "-3" are no order numbers either (numbers start at 1).
  it.each(['0', '-3', '1.5'])('decision #207: order number "%s" is refused on screen', async (typed) => {
    await openForm();
    const user = await fillForm(typed);

    await user.click(createButton());

    expect(areaLines()).toEqual(['Enter an order number such as 12, or leave it empty.']);
    expect(createBodies()).toEqual([]);
  });

  // AC-48.4: "Refusals follow F-1, for example a quantity above the free leftover (AC-22.2), a material on the
  // InProduction order (AC-22.3)". Design 16.15's messages, shown after "Nothing was changed." word for word; every
  // input stays and the form stays.
  it.each([
    ['AC-22.2', 'insufficient-free-leftover', 'Not enough free leftover: Cheese has 12 kg free in production storage.'],
    [
      'AC-22.3',
      'material-in-use',
      'Cheese is in use by order #12, which is in production. Return it after the order is completed or cancelled.',
    ],
  ])('AC-48.4 (%s): shows the %s refusal word for word and keeps the input', async (_criterion, code, message) => {
    await openForm({ creates: [() => refusal(409, code, message)] });
    const user = await fillForm();

    await user.click(createButton());

    await waitFor(() => expect(areaLines()).toEqual(['Nothing was changed.', message]));
    expect(currentAddress()).toBe('/returns/new');
    expect(picker().value).toBe('Cheese');
    expect(quantityField().value).toBe('20');
    expect(reasonField().value).toBe('Order #9 cancelled, cheese not needed this week');
    expect(orderField().value).toBe('9');
  });

  // AC-48.4, F-1, design 12.4: a refusal with a field message puts it under that field too ("Order #40 does not
  // exist.", under `orderNumber`, design 7.2).
  it('AC-48.4: puts the API\'s order number message under the field', async () => {
    const message = 'Order #40 does not exist.';
    await openForm({ creates: [() => refusal(400, 'validation', message, { orderNumber: [message] })] });
    const user = await fillForm('40');

    await user.click(createButton());

    await waitFor(() => expect(errorOf(orderField())).toBe(message));
    expect(orderField().getAttribute('aria-invalid')).toBe('true');
    expect(areaLines()).toEqual(['Nothing was changed.', message]);
  });

  // F-3: while the request runs, the button is busy, and a second press sends nothing.
  it('F-3: a second press while the request runs sends one request', async () => {
    let release: (response: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      release = resolve;
    });
    await openForm({ creates: [() => held] });
    const user = await fillForm();

    await user.click(createButton());
    await waitFor(() => expect(createButton().getAttribute('aria-disabled')).toBe('true'));
    await user.click(createButton());
    expect(createBodies()).toHaveLength(1);

    release(answer(201, createdReturn));
    await waitFor(() => expect(currentAddress()).toBe('/returns/5'));
  });

  // F-2, design 12.4: no answer is not a refusal: the fixed sentence, without "Nothing was changed.", every input
  // kept, the form still open, and the request is never sent again by itself.
  it('F-2: a network failure shows the fixed sentence and keeps the input', async () => {
    await openForm({ creates: [() => Promise.reject(new TypeError('Failed to fetch'))] });
    const user = await fillForm();

    await user.click(createButton());

    await waitFor(() => expect(areaLines()).toEqual(['Cannot reach the API. Check that it is running, then try again.']));
    expect(picker().value).toBe('Cheese');
    expect(quantityField().value).toBe('20');
    expect(reasonField().value).toBe('Order #9 cancelled, cheese not needed this week');
    expect(orderField().value).toBe('9');
    expect(currentAddress()).toBe('/returns/new');
    expect(createBodies()).toHaveLength(1);
  });

  // Design 12.9, 18.4: with no raw materials, "No raw materials yet. A Manager adds them." replaces the picker and the
  // button is not shown, so nothing can be sent.
  it('design 12.9: with no raw materials, shows the sentence and no button', async () => {
    await openForm({ materials: [] });

    expect(await screen.findByText('No raw materials yet. A Manager adds them.')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(within(screen.getByRole('main')).queryByRole('button', { name: 'Create return' })).toBeNull();
  });

  // F-11, AC-36.2, design 12.1: New return is Manager only (AC-22.6); every other role gets "Not allowed" and nothing
  // is requested.
  it.each<Role[]>([['Warehouse'], ['Production'], ['Warehouse', 'Production'], ['Seller']])(
    'F-11: a %s user sees Not allowed and nothing is requested',
    async (...roles) => {
      await signInAs(stubs, roles);
      openAt('/returns/new');

      await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
      expect(fetchStub).toHaveBeenCalledOnce();
    },
  );
});
