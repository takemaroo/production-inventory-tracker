import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import { answer, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { todayLocalDate } from '../../format/times';

// Component tests of Record a receipt (US-39: AC-39.1 to AC-39.4; F-3, F-7, F-13; design 16.4, 12.4, 12.9). The whole
// front end is drawn at /receipts/new (router, frame, session, the real request function); the API is a stubbed fetch,
// never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

const dot = String.fromCodePoint(0x00b7);

/** A raw material as the API sends it (design 5.4). */
function rawMaterial(id: number, name: string, unit = 'kg'): Item {
  return { id, name, description: null, type: 'RawMaterial', unitId: 1, unit, createdAt: '2026-11-11T09:30:00Z' };
}

/** AC-39.2's example: Cheese (#3), in kg. */
const cheese = rawMaterial(3, 'Cheese');
const flour = rawMaterial(5, 'Flour', 'Bag');

/** Design 5.6: the `Received` movement the API answers `201` with. */
function receivedMovement(warehouseChange: number | string, itemName = 'Cheese', unit = 'kg') {
  return {
    id: 5012,
    type: 'Received',
    itemId: 3,
    itemName,
    unit,
    warehouseChange,
    productionStorageChange: null,
    occurredAt: '2026-11-28T10:02:00Z',
    user: { id: '8b1c', email: 'jorge.ibarra@example.com' },
    orderNumber: null,
    complementaryOrderNumber: null,
    returnNumber: null,
    salesOrderNumber: null,
    receiptDate: '2026-11-28',
    note: null,
    reason: null,
  };
}

/** Design 7.2: a `400` validation refusal with one field message. */
function validation(field: string, message: string): Response {
  return answer(400, { status: 400, code: 'validation', detail: message, errors: { [field]: [message] } });
}

/**
 * Answers the raw-material list with `materials` (one page, design 2.5), and each `POST /receipts` with the next of
 * `receipts` (a promise of a response, so a test can hold one back). Any other request fails the test.
 */
function answerApi(materials: readonly Item[], receipts: (() => Promise<Response>)[] = []) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    if (address.startsWith('/api/v1/items?')) {
      return answer(200, { items: materials, page: 1, pageSize: 100, totalCount: materials.length });
    }
    if (address === '/api/v1/receipts' && init?.method === 'POST') {
      const next = receipts.shift();
      if (next !== undefined) {
        return next();
      }
    }
    throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${address}`);
  });
}

/** Signs in as Warehouse and opens the form, waiting until the raw materials are in. */
async function openForm(materials: readonly Item[] = [cheese, flour], receipts: (() => Promise<Response>)[] = []) {
  await signInAs(stubs, ['Warehouse'], 'jorge.ibarra@example.com');
  answerApi(materials, receipts);
  const view = openAt('/receipts/new');
  await screen.findByRole('heading', { level: 1, name: 'Record a receipt' });
  return view;
}

async function waitForPicker(): Promise<HTMLInputElement> {
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
  await waitFor(() => expect(input.readOnly).toBe(false));
  return input;
}

const quantityField = () => screen.getByLabelText<HTMLInputElement>('Quantity');
const dateField = () => screen.getByLabelText<HTMLInputElement>('Receipt date');
const noteField = () => screen.getByLabelText<HTMLTextAreaElement>('Note (optional)');
const sendButton = () => within(screen.getByRole('main')).getByRole('button', { name: 'Record receipt' });

/** The receipt requests sent, as their bodies (the raw JSON text). */
function receiptBodies(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input) === '/api/v1/receipts' && init?.method === 'POST')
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

/** Chooses a material by typing part of its name and pressing Enter (design 12.9). */
async function chooseMaterial(typed: string): Promise<void> {
  const user = userEvent.setup();
  await user.type(await waitForPicker(), `${typed}{Enter}`);
}

describe('Record a receipt (US-39, design 16.4)', () => {
  // AC-39.1: "a raw material picker (raw materials only, F-13), a quantity field with the chosen item's unit shown
  // beside it, a receipt date (today's local date to start with) and an optional note." Design 16.4: the labels,
  // hints and button; the picker reads every page of GET /items?type=RawMaterial (design 12.9).
  it('AC-39.1: shows the picker, the quantity with its unit, today as the date, the note and the button', async () => {
    const view = await openForm();
    const picker = await waitForPicker();

    const itemReads = fetchStub.mock.calls.map(([input]) => String(input)).filter((a) => a.startsWith('/api/v1/items'));
    // A Set, because StrictMode (as in src/main.tsx) runs each effect twice while testing, as in the Stock tests.
    expect(new Set(itemReads)).toEqual(new Set(['/api/v1/items?type=RawMaterial&page=1&pageSize=100']));
    expect(picker.getAttribute('name')).toBe('itemId');
    // The unit place beside the quantity is blank until a material is chosen.
    expect(quantityField().getAttribute('inputmode')).toBe('decimal');
    expect(quantityField().className).toBe('input input--qty');
    expect(view.container.querySelector('.with-unit .unit')?.textContent).toBe('');
    expect(dateField().type).toBe('date');
    expect(dateField().value).toBe(todayLocalDate());
    expect(document.getElementById('receiptDate-hint')?.textContent).toBe('The day the delivery arrived.');
    expect(noteField().tagName).toBe('TEXTAREA');
    expect(document.getElementById('note-hint')?.textContent).toBe(
      'Up to 500 characters, for example the delivery note number.',
    );
    expect(sendButton().className).toBe('btn btn--primary');
    expect(sendButton().getAttribute('type')).toBe('submit');
    // Design 16.4: a menu screen, so no back link.
    expect(view.container.querySelector('.back')).toBeNull();
    await waitFor(() => expect(document.title).toBe(expectedTitle('Record a receipt')));

    await chooseMaterial('flo');
    expect(picker.value).toBe('Flour');
    expect(document.getElementById('itemId-suffix')?.textContent).toBe(`(#5) ${dot} Bag`);
    expect(view.container.querySelector('.with-unit .unit')?.textContent).toBe('Bag');
    // The unit is read with the quantity field.
    expect(quantityField().getAttribute('aria-describedby')).toBe('quantity-unit');
  });

  // AC-39.2: 'On success the screen says, for example, "Received 1,000 kg of Cheese." and empties the item, quantity
  // note fields, keeping the date.' Design 16.4: focus returns to the picker; the user stays on the form. Architecture
  // 16: the typed digits are sent as a JSON number; F-13: the chosen record's id is sent.
  it('AC-39.2: records the receipt, says "Received 1,000 kg of Cheese.", empties fields, keeps the date', async () => {
    const user = userEvent.setup();
    const view = await openForm(undefined, [() => Promise.resolve(answer(201, receivedMovement(1000)))]);
    await chooseMaterial('chee');
    await user.type(quantityField(), '1000');
    await user.clear(dateField());
    await user.type(dateField(), '2026-11-27');
    await user.type(noteField(), 'Delivery note 4471');
    await user.click(sendButton());

    const banner = await screen.findByText(/^Received/);
    expect(banner.closest('[role="status"]')?.textContent).toContain('Received 1,000 kg of Cheese.');
    expect(banner.textContent).toBe('Received 1,000 kg of Cheese.');
    expect(receiptBodies()).toEqual([
      '{"itemId":3,"quantity":1000,"receiptDate":"2026-11-27","note":"Delivery note 4471"}',
    ]);
    const picker = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
    expect([picker.value, quantityField().value, noteField().value]).toEqual(['', '', '']);
    expect(document.getElementById('itemId-suffix')).toBeNull();
    expect(dateField().value).toBe('2026-11-27');
    expect(document.activeElement).toBe(picker);
    expect(view.container.querySelector('.msg--error')).toBeNull();
    expect(window.location.pathname).toBe('/receipts/new');
  });

  // Design 16.4: the note is left out when empty; architecture 16: decimals are sent exactly as typed (a JavaScript
  // number would turn 999999999999999.999 into 1000000000000000).
  it('sends the typed digits exactly and leaves out an empty note', async () => {
    const user = userEvent.setup();
    await openForm(undefined, [() => Promise.resolve(answer(201, receivedMovement('999999999999999.999')))]);
    await chooseMaterial('#3');
    await user.type(quantityField(), ' 999999999999999.999 ');
    await user.click(sendButton());

    expect((await screen.findByText(/^Received/)).textContent).toBe('Received 999,999,999,999,999.999 kg of Cheese.');
    expect(receiptBodies()).toEqual([
      `{"itemId":3,"quantity":999999999999999.999,"receiptDate":"${todayLocalDate()}"}`,
    ]);
  });

  // AC-39.3: "Refusals are shown by F-1 with the input kept, for example a receipt date later than today (UTC), a
  // quantity of 0, more than 3 decimal places, or a note over 500 characters." Each message is the API's (design 7.2),
  // after "Nothing was changed.", and also under its field; focus moves to the message area (design 12.4).
  it.each([
    ['receiptDate', 'Receipt date cannot be later than today (UTC).'],
    ['quantity', 'Quantity must be greater than 0.'],
    ['quantity', 'Quantity can have at most 3 decimal places.'],
    ['note', 'Note must be 500 characters or fewer.'],
  ])('AC-39.3: a refusal on %s shows "%s" and keeps the input', async (field, message) => {
    const user = userEvent.setup();
    const view = await openForm(undefined, [() => Promise.resolve(validation(field, message))]);
    await chooseMaterial('chee');
    await user.type(quantityField(), '0.0001');
    await user.type(noteField(), 'Delivery note 4471');
    await user.click(sendButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', message]));
    await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('.msg--error')));
    const input = { receiptDate: dateField(), quantity: quantityField(), note: noteField() }[field];
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(errorOf(input as HTMLElement)).toBe(message);
    // F-1: everything typed stays, the chosen material included.
    const picker = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
    expect([picker.value, quantityField().value, dateField().value, noteField().value]).toEqual([
      'Cheese',
      '0.0001',
      todayLocalDate(),
      'Delivery note 4471',
    ]);
    expect(document.getElementById('itemId-suffix')?.textContent).toBe(`(#3) ${dot} kg`);
    expect(screen.queryByText(/^Received/)).toBeNull();
  });

  // AC-39.4: 'With no raw materials, the picker says "No raw materials yet. A Manager adds them." and nothing can be
  // saved.' Design 16.4, 12.9: the sentence replaces the picker and the button is not shown.
  it('AC-39.4: with no raw materials, shows the sentence and no button', async () => {
    await openForm([]);
    expect(await screen.findByText('No raw materials yet. A Manager adds them.')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(within(screen.getByRole('main')).queryByRole('button', { name: 'Record receipt' })).toBeNull();
  });

  // F-13, design 12.9 and 18.3: typed text that was not chosen from the list is refused with "Choose a material from
  // the list." and nothing is sent; an empty picker gives the API's "Item is required." (design 12.4).
  it('F-13: refuses typed but unchosen text, and an empty picker, sending nothing', async () => {
    const user = userEvent.setup();
    const view = await openForm();
    const picker = await waitForPicker();
    await user.type(quantityField(), '10');

    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Item is required.']);
    expect(errorOf(picker)).toBe('Item is required.');

    // Typed, even exactly a name, but never chosen: no id to send.
    await user.type(picker, 'Cheese');
    await user.keyboard('{Escape}');
    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Choose a material from the list.']);
    expect(errorOf(picker)).toBe('Choose a material from the list.');
    expect(picker.getAttribute('aria-invalid')).toBe('true');
    expect(receiptBodies()).toEqual([]);
    // A failed check is not a refusal: no "Nothing was changed." line (design 12.4).
    expect(view.container.querySelector('.msg__lead')).toBeNull();
  });

  // F-7, design 12.7 and 18.3: "1,5", "1 000", "-5" and "1e3" show "Enter a number such as 995 or 995.5." under the
  // quantity, nothing is sent; an empty quantity and date give the API's required wording.
  it.each(['1,5', '1 000', '-5', '1e3'])('F-7: the quantity "%s" is refused, nothing sent', async (typed) => {
    const user = userEvent.setup();
    const view = await openForm();
    await chooseMaterial('chee');
    await user.type(quantityField(), typed);
    await user.click(sendButton());

    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(errorOf(quantityField())).toBe('Enter a number such as 995 or 995.5.');
    expect(quantityField().value).toBe(typed);
    expect(receiptBodies()).toEqual([]);
  });

  // Design 12.4: the required checks, in the order of the fields, with the API's own wording.
  it('checks the required quantity and date before sending', async () => {
    const user = userEvent.setup();
    const view = await openForm();
    await chooseMaterial('chee');
    await user.clear(dateField());
    await user.click(sendButton());
    expect(areaLines(view)).toEqual(['Quantity is required.', 'Receipt date is required.']);
    expect(errorOf(dateField())).toBe('Receipt date is required.');
    expect(receiptBodies()).toEqual([]);
  });

  // F-3: "Pressing it twice, or pressing Enter twice, sends one request." The button is busy meanwhile.
  it('F-3: a double click and a double Enter send one request', async () => {
    const user = userEvent.setup();
    let release: (response: Response) => void = () => {};
    const held = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    await openForm(undefined, [held, held]);
    await chooseMaterial('chee');
    await user.type(quantityField(), '5');

    await user.dblClick(sendButton());
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    expect(receiptBodies()).toHaveLength(1);
    release(answer(201, receivedMovement(5)));
    await screen.findByText(/^Received/);

    await chooseMaterial('chee');
    await user.type(quantityField(), '6{Enter}{Enter}');
    expect(receiptBodies()).toHaveLength(2);
    release(answer(201, receivedMovement(6)));
    await waitFor(() => expect(sendButton().getAttribute('aria-disabled')).toBeNull());
  });
});
