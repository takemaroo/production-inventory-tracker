import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '../../api/customers';
import type { Item } from '../../api/items';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of New sales order (US-52: AC-52.1 to AC-52.4; F-1, F-2, F-3, F-4, F-7, F-11, F-13; design 16.22,
// 12.4, 12.9). The whole front end is drawn at /sales-orders/new (router, frame, session, the real request function);
// the API is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

const dot = String.fromCodePoint(0x00b7);

const sofia = { id: 'e41a', email: 'sofia.vidal@example.com' };

/** A customer as the API sends it (design 5.11). The picker reads active ones only, so every one here is active. */
function customer(id: number, name: string): Customer {
  return { id, name, notes: null, isActive: true, createdAt: '2026-12-01T09:00:00Z', createdBy: sofia };
}

/** An item as the API sends it (design 5.4). */
function item(id: number, name: string, type: Item['type'], unit: string): Item {
  return { id, name, description: null, type, unitId: 1, unit, createdAt: '2026-11-11T09:30:00Z' };
}

/** Design 16.22's examples: Deli Norte (#4), and two items of both types (AC-24.8). */
const deliNorte = customer(4, 'Deli Norte');
const cafeSur = customer(7, 'Cafe Sur');
const shreddedCheese = item(7, 'Shredded cheese 1 kg bag', 'FinishedProduct', 'Bag');
const cheese = item(3, 'Cheese', 'RawMaterial', 'kg');
const gratedCheese = item(9, 'Grated cheese 200 g bag', 'FinishedProduct', 'Bag');

/** Design 5.12: sales order #3 as the `201` answer and the detail's read give it, Created. */
const createdOrder = {
  number: 3,
  customer: { id: 4, name: 'Deli Norte', isActive: true },
  customerReference: 'PO-2291',
  status: 'Created',
  createdAt: '2026-12-01T09:00:00Z',
  createdBy: sofia,
  shipmentNote: null,
  cancellationReason: null,
  lines: [
    { itemId: 7, itemName: 'Shredded cheese 1 kg bag', itemType: 'FinishedProduct', unit: 'Bag', quantity: 600 },
    { itemId: 3, itemName: 'Cheese', itemType: 'RawMaterial', unit: 'kg', quantity: 2.5 },
  ],
  history: [{ status: 'Created', at: '2026-12-01T09:00:00Z', by: sofia, note: null }],
};

/** A refusal as the API writes it (design 6, 7.2), with `errors` only when given. */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** One page of a list, as every picker read gets it (design 2.5). */
function page(records: readonly unknown[]): Response {
  return answer(200, { items: records, page: 1, pageSize: 100, totalCount: records.length });
}

/** What {@link answerApi} answers with. */
interface Answers {
  readonly customers?: readonly Customer[];
  readonly items?: readonly Item[];
  /** Each `POST /sales-orders` takes the next one (a promise, so a test can hold one back). */
  readonly creates?: (() => Promise<Response>)[];
}

/**
 * Answers the active-customer list, the item list, each `POST /sales-orders` with the next of `creates`, and
 * `GET /sales-orders/3` with the created order. Any other request is answered with a thrown error, which the screen
 * shows as "Cannot reach the API" (F-2); that alone does not fail a test. A stock read (AC-52.4) is caught by the
 * address checks in the first test (only the two picker lists are read) and the third (no `/stock` address).
 */
function answerApi({ customers = [deliNorte, cafeSur], items = [shreddedCheese, cheese, gratedCheese], creates = [] }: Answers) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/customers?')) {
      return page(customers);
    }
    if (method === 'GET' && address.startsWith('/api/v1/items?')) {
      return page(items);
    }
    if (method === 'POST' && address === '/api/v1/sales-orders') {
      const next = creates.shift();
      if (next !== undefined) {
        return next();
      }
    }
    if (method === 'GET' && address === '/api/v1/sales-orders/3') {
      return answer(200, createdOrder);
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in (a Seller unless told otherwise) and opens the form, waiting for its title. */
async function openForm(answers: Answers = {}, roles: readonly Role[] = ['Seller']) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt('/sales-orders/new');
  await screen.findByRole('heading', { level: 1, name: 'New sales order' });
  return view;
}

const main = () => within(screen.getByRole('main'));
const button = (name: string) => main().getByRole('button', { name });
const sendButton = () => button('Create sales order');
const customerPicker = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Customer' });
const referenceField = () => screen.getByLabelText<HTMLInputElement>('Customer reference (optional)');
const itemPicker = (line: number) => screen.getByRole<HTMLInputElement>('combobox', { name: `Item Line ${line}` });
const quantityInput = (line: number) => screen.getByRole<HTMLInputElement>('textbox', { name: `Quantity Line ${line}` });

/** Waits until both pickers' lists are in (a picker is read-only while its records load, design 12.9). */
async function waitForPickers(): Promise<void> {
  await waitFor(() => expect(customerPicker().readOnly).toBe(false));
  await waitFor(() => expect(itemPicker(1).readOnly).toBe(false));
}

/** Chooses a record by typing part of its name (or "#id") and pressing Enter (design 12.9). */
async function choose(picker: HTMLInputElement, typed: string): Promise<void> {
  await userEvent.setup().type(picker, `${typed}{Enter}`);
}

/** The create requests sent, as their bodies (the raw JSON text). */
function createBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input) === '/api/v1/sales-orders' && init?.method === 'POST')
    .map(([, init]) => String(init?.body));
}

/** Every address requested after sign-in. */
function requestedAddresses(): string[] {
  return fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => !address.includes('/auth/'));
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...view.container.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** A field's own message, through its `aria-describedby` (design 12.4); undefined when it has none. */
function errorOf(input: HTMLElement): string | null | undefined {
  const errorId = (input.getAttribute('aria-describedby') ?? '').split(' ').find((id) => id.endsWith('-error')) ?? '';
  return document.getElementById(errorId)?.textContent;
}

/** The confirmation banner's sentence (design 18.5); null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

/** Fills the form with design 16.22's example: Deli Norte, "PO-2291", 600 Bag of shredded cheese and 2.5 kg of Cheese. */
async function fillExample(): Promise<void> {
  const user = userEvent.setup();
  await waitForPickers();
  await choose(customerPicker(), 'Deli');
  await user.type(referenceField(), 'PO-2291');
  await choose(itemPicker(1), 'shred');
  await user.type(quantityInput(1), '600');
  await user.click(button('Add line'));
  await choose(itemPicker(2), '#3');
  await user.type(quantityInput(2), '2.5');
}

describe('New sales order (US-52, design 16.22)', () => {
  // AC-52.1: "a customer picker offering active customers only (F-10, F-13), an optional customer reference, and lines.
  // Each line has an item picker (any item, raw material or finished product, AC-24.8) and a quantity with the item's
  // unit beside it. [...] the form starts with one line." Design 16.22: the back link, the title, the labels and hints,
  // the line table's names ("Item Line 1", "Remove line 1"), Add line, the primary "Create sales order". AC-52.4: the
  // line saying no stock is checked.
  it('AC-52.1, AC-52.4: shows the customer picker, the reference, one line and the buttons', async () => {
    const view = await openForm();
    await waitForPickers();

    // AC-52.1: active customers only; every item, of both types (design 12.9: every page of 100). A Set, because
    // StrictMode (as in src/main.tsx) runs each effect twice while testing. No stock is read (AC-52.4).
    expect(new Set(requestedAddresses())).toEqual(
      new Set(['/api/v1/customers?isActive=true&page=1&pageSize=100', '/api/v1/items?page=1&pageSize=100']),
    );
    const back = main().getByRole('link', { name: 'Back to sales orders' });
    expect(back.getAttribute('href')).toBe('/sales-orders');
    await waitFor(() => expect(document.title).toBe(expectedTitle('New sales order')));
    expect(customerPicker().getAttribute('name')).toBe('customerId');
    expect(document.getElementById('customerId-hint')?.textContent).toBe(
      'Active customers only. Type part of the name or the id.',
    );
    expect(document.getElementById('customerReference-hint')?.textContent).toBe(
      "Up to 100 characters, for example the customer's order number.",
    );
    expect(main().getByRole('group', { name: 'Lines' })).toBeTruthy();
    expect(main().getByRole('table', { name: 'Lines of the new sales order' })).toBeTruthy();
    expect(main().getAllByRole('combobox', { name: /^Item Line/ })).toHaveLength(1);
    expect(quantityInput(1).getAttribute('inputmode')).toBe('decimal');
    expect(button('Remove line 1').textContent).toBe('Remove');
    expect(button('Add line').className).toBe('btn btn--secondary');
    expect(sendButton().className).toBe('btn btn--primary');
    expect(sendButton().getAttribute('type')).toBe('submit');
    expect(
      main().getByText(
        'Stock is not checked or reserved when a sales order is created. The Warehouse ships it when the goods are there.',
      ),
    ).toBeTruthy();

    // AC-24.8: the item picker offers both types; the customer picker the active customers (F-10: name and id).
    await userEvent.setup().click(itemPicker(1));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      `Shredded cheese 1 kg bag(#7) ${dot} Bag`,
      `Cheese(#3) ${dot} kg`,
      `Grated cheese 200 g bag(#9) ${dot} Bag`,
    ]);
    // The unit place beside the quantity is blank until an item is chosen, then shows the item's unit.
    expect(view.container.querySelector('#quantity-0-unit')?.textContent).toBe('');
    await userEvent.setup().keyboard('{Escape}');
    await choose(itemPicker(1), '#3');
    expect(document.getElementById('item-0-suffix')?.textContent).toBe(`(#3) ${dot} kg`);
    expect(view.container.querySelector('#quantity-0-unit')?.textContent).toBe('kg');
    await choose(customerPicker(), '#4');
    expect(document.getElementById('customerId-suffix')?.textContent).toBe('(#4)');
  });

  // AC-52.1: "Lines can be added and removed." Design 16.22: "Add line adds an empty row at the end and moves focus to
  // its item picker; Remove takes focus to the next row's picker, or to Add line when none is left."
  it('AC-52.1: Add line and Remove follow the focus rules', async () => {
    const user = userEvent.setup();
    await openForm();
    await waitForPickers();

    await user.click(button('Add line'));
    expect(document.activeElement).toBe(itemPicker(2));
    await user.click(button('Add line'));
    expect(document.activeElement).toBe(itemPicker(3));
    await user.type(quantityInput(1), '1');
    await user.type(quantityInput(2), '2');
    await user.type(quantityInput(3), '3');

    // Removing line 1: the line after it (was line 2, now line 1) takes focus in its picker; the names renumber.
    await user.click(button('Remove line 1'));
    expect(document.activeElement).toBe(itemPicker(1));
    expect([quantityInput(1).value, quantityInput(2).value]).toEqual(['2', '3']);
    // Removing the last line: no line follows, so Add line takes focus.
    await user.click(button('Remove line 2'));
    expect(document.activeElement).toBe(button('Add line'));
    // Removing the only line: Add line again; no empty table is left (design 17.5).
    await user.click(button('Remove line 1'));
    expect(document.activeElement).toBe(button('Add line'));
    expect(main().queryByRole('table')).toBeNull();
    // Add line from nothing brings a fresh line 1 with focus in its picker.
    await user.click(button('Add line'));
    expect(document.activeElement).toBe(itemPicker(1));
    expect(quantityInput(1).value).toBe('');
  });

  // AC-52.1: "On success the new sales order's detail opens, Created." Design 16.22: POST /sales-orders with
  // customerId, customerReference and the lines in screen order; banner "Sales order #3 is now Created." (design 18.5);
  // design 12.1: the detail replaces the form's history entry. AC-52.4: 600 Bag is sent without any stock read.
  it('AC-52.1, AC-52.4: creates the sales order and opens its detail in place of the form, with the banner', async () => {
    const user = userEvent.setup();
    await openForm({ creates: [() => Promise.resolve(answer(201, createdOrder))] });
    await fillExample();
    const historyLength = window.history.length;
    await user.click(sendButton());

    await screen.findByRole('heading', { level: 1, name: 'Sales order #3 Created' });
    expect(createBodies()).toEqual([
      '{"customerId":4,"customerReference":"PO-2291","lines":[{"itemId":7,"quantity":600},{"itemId":3,"quantity":2.5}]}',
    ]);
    expect(currentAddress()).toBe('/sales-orders/3');
    // Replaced, not pushed: the history has the same number of entries as before the click.
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Sales order #3 is now Created.'));
    // AC-52.4: nothing but the two picker lists, the create and the detail was requested: no stock.
    expect(requestedAddresses().filter((address) => address.includes('/stock'))).toEqual([]);
  });

  // Design 16.22: "customerReference (omitted when empty)". Spaces only count as empty (the API trims and stores
  // blank as none). Architecture 16: the typed digits go as a JSON number, exactly.
  it('design 16.22: leaves an empty reference out and sends the typed digits exactly', async () => {
    const user = userEvent.setup();
    await openForm({ creates: [() => Promise.resolve(answer(201, createdOrder))] });
    await waitForPickers();
    await choose(customerPicker(), 'Deli');
    await user.type(referenceField(), '   ');
    await choose(itemPicker(1), 'shred');
    await user.type(quantityInput(1), ' 999999999999999.999 ');
    await user.click(sendButton());

    await screen.findByRole('heading', { level: 1, name: 'Sales order #3 Created' });
    expect(createBodies()).toEqual(['{"customerId":4,"lines":[{"itemId":7,"quantity":999999999999999.999}]}']);
  });

  // AC-52.2: 'A line with no item or no quantity shows "Choose an item and enter a quantity, or remove the line." and
  // nothing is sent.' Design 16.22: "Customer is required." too. Design 12.4: each message under its field, the message
  // area listing each different message once, focus on it, everything typed kept.
  it('AC-52.2: incomplete lines and no customer are refused on screen, nothing sent', async () => {
    const user = userEvent.setup();
    const view = await openForm();
    await waitForPickers();
    await choose(itemPicker(1), 'shred');
    await user.click(button('Add line'));
    await user.type(quantityInput(2), '5');
    await user.click(button('Add line'));
    await user.click(sendButton());

    expect(areaLines(view)).toEqual([
      'Customer is required.',
      'Choose an item and enter a quantity, or remove the line.',
    ]);
    expect(errorOf(customerPicker())).toBe('Customer is required.');
    // Line 1 has its item but no quantity: under the quantity. Lines 2 and 3 have no item: under the item.
    expect(errorOf(quantityInput(1))).toBe('Choose an item and enter a quantity, or remove the line.');
    expect(errorOf(itemPicker(1))).toBeUndefined();
    expect(errorOf(itemPicker(2))).toBe('Choose an item and enter a quantity, or remove the line.');
    expect(errorOf(itemPicker(3))).toBe('Choose an item and enter a quantity, or remove the line.');
    expect(itemPicker(2).getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('.msg--error')));
    // A failed check is not a refusal: no "Nothing was changed." line (design 12.4).
    expect(view.container.querySelector('.msg__lead')).toBeNull();
    expect([itemPicker(1).value, quantityInput(2).value]).toEqual(['Shredded cheese 1 kg bag', '5']);
    expect(createBodies()).toEqual([]);
  });

  // Design 16.22, 18.3: "no lines at all, 'At least one line is required.' (the API's wording, decision #211)". It
  // sits under the lines, and nothing is sent.
  it('design 16.22: every line removed shows "At least one line is required." and sends nothing', async () => {
    const user = userEvent.setup();
    const view = await openForm();
    await waitForPickers();
    await choose(customerPicker(), 'Deli');
    await user.click(button('Remove line 1'));
    await user.click(sendButton());

    expect(areaLines(view)).toEqual(['At least one line is required.']);
    expect(document.getElementById('lines-error')?.textContent).toBe('At least one line is required.');
    expect(createBodies()).toEqual([]);
  });

  // F-13, design 12.9 and 18.3: typed but unchosen text in either picker is refused with "Choose a customer from the
  // list." / "Choose an item from the list.", and nothing is sent: only a chosen record's id ever is.
  it('F-13: typed but unchosen customer and item are refused, nothing sent', async () => {
    const user = userEvent.setup();
    const view = await openForm();
    await waitForPickers();
    await user.type(customerPicker(), 'Deli Norte');
    await user.keyboard('{Escape}');
    await user.type(itemPicker(1), 'Cheese');
    await user.keyboard('{Escape}');
    await user.type(quantityInput(1), '5');
    await user.click(sendButton());

    expect(areaLines(view)).toEqual(['Choose a customer from the list.', 'Choose an item from the list.']);
    expect(errorOf(customerPicker())).toBe('Choose a customer from the list.');
    expect(errorOf(itemPicker(1))).toBe('Choose an item from the list.');
    expect(createBodies()).toEqual([]);
  });

  // F-7, design 12.7 and 18.3: a quantity that is not digits with at most one dot shows "Enter a number such as 995 or
  // 995.5." under it, and nothing is sent.
  it.each(['1,5', '1 000', '-5', '1e3'])('F-7: the quantity "%s" is refused under its line, nothing sent', async (typed) => {
    const user = userEvent.setup();
    const view = await openForm();
    await waitForPickers();
    await choose(customerPicker(), 'Deli');
    await choose(itemPicker(1), 'shred');
    await user.type(quantityInput(1), typed);
    await user.click(sendButton());

    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(errorOf(quantityInput(1))).toBe('Enter a number such as 995 or 995.5.');
    expect(quantityInput(1).value).toBe(typed);
    expect(createBodies()).toEqual([]);
  });

  // AC-52.3: "Refusals follow F-1, for example the same item on two lines (AC-24.3)". Design 16.22: "Shredded cheese 1
  // kg bag appears on more than one line." under the second line. The API names the line by its body position
  // (`lines[1].itemId`); a line removed before sending must not move the message to the wrong line (decision #317 b).
  it('AC-52.3: the same item on two lines is shown word for word under the second line, input kept', async () => {
    const user = userEvent.setup();
    const message = 'Shredded cheese 1 kg bag appears on more than one line.';
    const view = await openForm({
      creates: [() => Promise.resolve(refusal(400, 'validation', message, { 'lines[1].itemId': [message] }))],
    });
    await waitForPickers();
    await choose(customerPicker(), 'Deli');
    // A first line that is removed again, so screen line 1 and 2 are not the form's first two line keys.
    await user.click(button('Add line'));
    await user.click(button('Add line'));
    await user.click(button('Remove line 1'));
    await choose(itemPicker(1), 'shred');
    await user.type(quantityInput(1), '500');
    await choose(itemPicker(2), 'shred');
    await user.type(quantityInput(2), '50');
    await user.click(sendButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', message]));
    await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('.msg--error')));
    expect(errorOf(itemPicker(2))).toBe(message);
    expect(errorOf(itemPicker(1))).toBeUndefined();
    // F-1: everything typed stays, the chosen items included; nothing is shown as saved.
    expect([itemPicker(1).value, quantityInput(1).value, itemPicker(2).value, quantityInput(2).value]).toEqual([
      'Shredded cheese 1 kg bag',
      '500',
      'Shredded cheese 1 kg bag',
      '50',
    ]);
    expect(customerPicker().value).toBe('Deli Norte');
    expect(currentAddress()).toBe('/sales-orders/new');
    expect(bannerText()).toBeNull();
  });

  // AC-52.3: "a customer deactivated by someone else in the meantime: 'Customer Deli Norte is deactivated. Reactivate
  // the customer or choose another one.' (AC-24.4)". Design 16.22: under the customer. The API's `409`
  // `customer-inactive` has no `errors` key, so the form puts the message there itself.
  it('AC-52.3: a customer deactivated meanwhile is shown word for word under the customer, input kept', async () => {
    const user = userEvent.setup();
    const message = 'Customer Deli Norte is deactivated. Reactivate the customer or choose another one.';
    const view = await openForm({ creates: [() => Promise.resolve(refusal(409, 'customer-inactive', message))] });
    await fillExample();
    await user.click(sendButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', message]));
    expect(errorOf(customerPicker())).toBe(message);
    expect(customerPicker().getAttribute('aria-invalid')).toBe('true');
    expect([customerPicker().value, referenceField().value, quantityInput(1).value, quantityInput(2).value]).toEqual([
      'Deli Norte',
      'PO-2291',
      '600',
      '2.5',
    ]);
  });

  // AC-52.3, design 16.22: "At most 500 lines are allowed." (the API's `too-many-lines`, under `lines`) is shown word
  // for word in the message area and under the lines.
  it('AC-52.3: "At most 500 lines are allowed." is shown under the lines', async () => {
    const user = userEvent.setup();
    const message = 'At most 500 lines are allowed.';
    const view = await openForm({
      creates: [() => Promise.resolve(refusal(400, 'too-many-lines', message, { lines: [message] }))],
    });
    await fillExample();
    await user.click(sendButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', message]));
    expect(document.getElementById('lines-error')?.textContent).toBe(message);
  });

  // F-2, design 12.4: no answer is not a refusal: the fixed sentence, without "Nothing was changed.", the input kept,
  // and the request is never sent again by itself.
  it('F-2: a network failure shows the fixed sentence and keeps the input', async () => {
    const user = userEvent.setup();
    const view = await openForm({ creates: [() => Promise.reject(new TypeError('Failed to fetch'))] });
    await fillExample();
    await user.click(sendButton());

    await waitFor(() =>
      expect(areaLines(view)).toEqual(['Cannot reach the API. Check that it is running, then try again.']),
    );
    expect(quantityInput(1).value).toBe('600');
    expect(createBodies()).toHaveLength(1);
  });

  // F-3: "Pressing it twice, or pressing Enter twice, sends one request." The button is busy meanwhile.
  it('F-3: a double click sends one request', async () => {
    const user = userEvent.setup();
    let release: (response: Response) => void = () => {};
    const held = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    await openForm({ creates: [held] });
    await fillExample();

    await user.dblClick(sendButton());
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    expect(createBodies()).toHaveLength(1);
    release(answer(201, createdOrder));
    await screen.findByRole('heading', { level: 1, name: 'Sales order #3 Created' });
    expect(createBodies()).toHaveLength(1);
  });

  // Design 16.22, 18.4: 'no active customers, "No active customers. Add or reactivate one on the Customers screen."
  // with a link to Customers [...] no send button.'
  it('design 16.22: with no active customers, shows the sentence, a link to Customers and no button', async () => {
    await openForm({ customers: [] });
    expect(
      await screen.findByText('No active customers. Add or reactivate one on the Customers screen.'),
    ).toBeTruthy();
    expect(main().getByRole('link', { name: 'Go to Customers' }).getAttribute('href')).toBe('/customers');
    expect(screen.queryByRole('combobox', { name: 'Customer' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Create sales order' })).toBeNull();
  });

  // Design 16.22, 18.4: 'no items, "No items yet. A Manager adds them." [...] no send button.' The sentence replaces
  // the lines and Add line.
  it('design 16.22: with no items, shows the sentence in place of the lines and no button', async () => {
    await openForm({ items: [] }, ['Manager']);
    expect(await screen.findByText('No items yet. A Manager adds them.')).toBeTruthy();
    expect(main().queryByRole('table')).toBeNull();
    expect(main().queryByRole('button', { name: 'Add line' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Create sales order' })).toBeNull();
  });

  // F-11, PRD 4.2, design 12.1: New sales order is for Seller and Manager only. A Manager opens it (the other tests
  // sign in as a Seller); Warehouse and Production users typing the address see Not allowed, and nothing is read.
  it('F-11: a Manager opens the form', async () => {
    await openForm({}, ['Manager']);
    await waitForPickers();
    expect(sendButton()).toBeTruthy();
  });

  it.each<Role>(['Warehouse', 'Production'])('F-11: a %s user gets Not allowed and nothing is read', async (role) => {
    await signInAs(stubs, [role]);
    answerApi({});
    openAt('/sales-orders/new');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(requestedAddresses().filter((address) => /\/(customers|items|sales-orders)/.test(address))).toEqual([]);
  });
});
