import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '../../api/customers';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Add customer and Edit customer, which share ./CustomerForm.tsx (US-50: AC-50.2, AC-50.3, AC-50.6;
// AC-37.3; SEC-28; F-1, F-4, F-11, F-12; design 16.20, 12.4, 12.8). The whole front end is drawn at /customers/new or
// /customers/4/edit (router, frame, session, the real request function); the API is a stubbed fetch, never a real
// network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** Design 5.11's example, Deli Norte (#4), active, with notes on two lines. */
const deliNorte: Customer = {
  id: 4,
  name: 'Deli Norte',
  notes: 'Deliveries before 10:00,\nask for the kitchen.',
  isActive: true,
  createdAt: '2026-12-01T08:30:00Z',
  createdBy: { id: 'e41a0000-0000-0000-0000-000000000001', email: 'sofia.vidal@example.com' },
};

/** AC-50.2, SEC-28: the line under the notes. */
const sec28Text =
  'Only the business contact details needed to deliver. Warehouse, Manager and Seller users can read these notes.';

/** A refusal as the API writes it (design 6): `errors` only for a `400` with a field message. */
function refusal(status: number, code: string, detail: string, field?: string): Response {
  const errors = field === undefined ? undefined : { [field]: [detail] };
  return answer(status, { status, code, detail, errors });
}

/** What the stubbed API answers. */
interface Answers {
  /** `GET /customers/{id}`: the customer, or a whole response (a refusal). After a save, the customer it returned. */
  readonly read?: Customer | (() => Response);
  /** Each `POST /customers` or `PUT /customers/{id}` in turn. */
  readonly saves?: (() => Response)[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const saves = [...(answers.saves ?? [])];
  let saved: unknown = null;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/customers\/\d+$/.test(address)) {
      if (saved !== null) {
        return answer(200, saved);
      }
      const read = answers.read;
      return typeof read === 'function' ? read() : answer(200, read);
    }
    const isSave =
      (method === 'POST' && address === '/api/v1/customers') ||
      (method === 'PUT' && /^\/api\/v1\/customers\/\d+$/.test(address));
    const next = isSave ? saves.shift() : undefined;
    if (next !== undefined) {
      const response = next();
      if (response.ok) {
        saved = await response.clone().json();
      }
      return response;
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API, opens `address` and waits for the h1 `heading`. */
async function openForm(address: string, answers: Answers, heading: string, roles: readonly Role[] = ['Seller']) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: heading });
  return view;
}

/** The customer changes sent, as "METHOD address body". */
function saves(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/customers') && (init?.method ?? 'GET') !== 'GET')
    .map(([input, init]) => `${init?.method} ${String(input)} ${String(init?.body)}`);
}

/** The error message area's lines, in order (design 12.4). */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...view.container.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

const main = () => within(screen.getByRole('main'));
const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
const notesField = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Notes (optional)' });
const hint = (id: string) => document.getElementById(`${id}-hint`)?.textContent ?? null;
const errorText = (id: string) => document.getElementById(`${id}-error`)?.textContent ?? null;

describe('Add customer (US-50, design 16.20)', () => {
  // AC-50.2: "Seller and Manager users see Add customer: a required name and optional notes. Below the notes the form
  // says 'Only the business contact details needed to deliver. Warehouse, Manager and Seller users can read these
  // notes.' (SEC-28)." Design 16.20: title "Add a customer", back link "Back to customers", labels and hints, the
  // notes a text area, "Add customer" (primary). Nothing is requested to open it.
  it.each<Role>(['Seller', 'Manager'])('AC-50.2, SEC-28: shows a %s user the empty form with the notes line', async (role) => {
    await openForm('/customers/new', {}, 'Add a customer', [role]);

    expect(document.title).toBe(expectedTitle('Add a customer'));
    expect(main().getByRole('link', { name: 'Back to customers' }).getAttribute('href')).toBe('/customers');
    expect(nameField().value).toBe('');
    expect(hint('name')).toBe('Up to 100 characters.');
    expect(notesField().tagName).toBe('TEXTAREA');
    expect(notesField().value).toBe('');
    expect(hint('notes')).toBe(sec28Text);
    // Design 12.4, 19: the SEC-28 line is read with the field (aria-describedby), not only shown under it.
    expect(notesField().getAttribute('aria-describedby')).toBe('notes-hint');
    expect(main().getByRole('button', { name: 'Add customer' }).className).toContain('btn--primary');
    expect(fetchStub.mock.calls.filter(([input]) => String(input).startsWith('/api/v1/customers'))).toEqual([]);
  });

  // AC-50.6, F-11: Warehouse users see no Add control; typing the address shows Not allowed (design 16.33). Production
  // users cannot open Customers at all.
  it.each<Role>(['Warehouse', 'Production'])('AC-50.6, F-11: a %s user gets Not allowed at /customers/new', async (role) => {
    await signInAs(stubs, [role]);
    answerApi({});
    openAt('/customers/new');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });

  // Design 12.4: a blank name (spaces only) shows "Name is required." in the message area (which takes focus) and
  // under the field, and nothing is sent; the notes typed stay.
  it('design 12.4: a blank name is checked on screen and nothing is sent', async () => {
    const view = await openForm('/customers/new', {}, 'Add a customer');
    const user = userEvent.setup();

    await user.type(nameField(), '   ');
    await user.type(notesField(), 'Back door');
    await user.click(main().getByRole('button', { name: 'Add customer' }));

    expect(areaLines(view)).toEqual(['Name is required.']);
    expect(errorText('name')).toBe('Name is required.');
    expect(nameField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect(notesField().value).toBe('Back door');
    expect(saves()).toEqual([]);
  });

  // AC-50.2: "On success the new customer's detail opens." Design 16.20: `POST /customers` with `name` and `notes`, the
  // notes' line breaks sent as typed; design 18.5: "Added customer Deli Norte (#4). It is Active."; design 12.1: the
  // form's history entry is replaced by the record.
  it('AC-50.2: sends the name and notes, then opens the detail with the banner', async () => {
    await openForm('/customers/new', { saves: [() => answer(201, deliNorte)] }, 'Add a customer');
    const user = userEvent.setup();
    const historyLength = window.history.length;

    await user.type(nameField(), 'Deli Norte');
    await user.type(notesField(), 'Deliveries before 10:00,{Enter}ask for the kitchen.');
    await user.click(main().getByRole('button', { name: 'Add customer' }));

    await screen.findByRole('heading', { level: 1, name: 'Deli Norte (#4) Active' });
    expect(saves()).toEqual([
      'POST /api/v1/customers {"name":"Deli Norte","notes":"Deliveries before 10:00,\\nask for the kitchen."}',
    ]);
    expect(currentAddress()).toBe('/customers/4');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Added customer Deli Norte (#4). It is Active.'));
  });

  // Design 16.20: "`null` when empty". Notes left empty (or only spaces, design 2.6) are sent as `null`.
  it('design 16.20: empty notes are sent as null', async () => {
    await openForm('/customers/new', { saves: [() => answer(201, { ...deliNorte, notes: null })] }, 'Add a customer');
    const user = userEvent.setup();

    await user.type(nameField(), 'Deli Norte');
    await user.type(notesField(), '  ');
    await user.click(main().getByRole('button', { name: 'Add customer' }));

    await screen.findByRole('heading', { level: 1, name: 'Deli Norte (#4) Active' });
    expect(saves()).toEqual(['POST /api/v1/customers {"name":"Deli Norte","notes":null}']);
  });

  // AC-50.6: 'Other refusals follow F-1, for example "A customer named 'Deli Norte' already exists." (AC-29.2).' F-1:
  // "Nothing was changed." and the API's words in the message area, which takes focus; every input stays.
  it("AC-50.6: shows a name-taken refusal word for word and keeps the input", async () => {
    const taken = "A customer named 'Deli Norte' already exists.";
    const view = await openForm(
      '/customers/new',
      { saves: [() => refusal(409, 'customer-name-taken', taken)] },
      'Add a customer',
      ['Manager'],
    );
    const user = userEvent.setup();

    await user.type(nameField(), 'deli norte');
    await user.type(notesField(), 'Side door');
    await user.click(main().getByRole('button', { name: 'Add customer' }));

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', taken]));
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect(nameField().value).toBe('deli norte');
    expect(notesField().value).toBe('Side door');
    expect(currentAddress()).toBe('/customers/new');
  });

  // AC-50.6, design 16.20, 12.4: a `400` with a field message ("Notes must be 500 characters or fewer.") is shown in
  // the message area and under the notes field.
  it('AC-50.6: puts a field refusal under its field', async () => {
    const tooLong = 'Notes must be 500 characters or fewer.';
    const view = await openForm(
      '/customers/new',
      { saves: [() => refusal(400, 'validation', tooLong, 'notes')] },
      'Add a customer',
    );
    const user = userEvent.setup();

    await user.type(nameField(), 'Deli Norte');
    await user.type(notesField(), 'x');
    await user.click(main().getByRole('button', { name: 'Add customer' }));

    await waitFor(() => expect(errorText('notes')).toBe(tooLong));
    expect(areaLines(view)).toEqual(['Nothing was changed.', tooLong]);
    expect(notesField().getAttribute('aria-invalid')).toBe('true');
    expect(notesField().getAttribute('aria-describedby')).toBe('notes-error notes-hint');
  });
});

describe('Edit customer (US-50, design 16.20)', () => {
  // AC-50.3: "On a customer's detail, Seller and Manager users see Edit, with the stored name and notes filled in."
  // Design 16.20: title "Edit Deli Norte (#4)", back link "Back to Deli Norte (#4)", "Save customer"; the notes keep
  // their line break in the field; the SEC-28 line under the notes.
  it.each<Role>(['Seller', 'Manager'])('AC-50.3: shows a %s user the stored name and notes', async (role) => {
    await openForm('/customers/4/edit', { read: deliNorte }, 'Edit Deli Norte (#4)', [role]);

    await waitFor(() => expect(document.title).toBe(expectedTitle('Edit Deli Norte (#4)')));
    const back = main().getByRole('link', { name: 'Back to Deli Norte (#4)' });
    expect(back.getAttribute('href')).toBe('/customers/4');
    expect(nameField().value).toBe('Deli Norte');
    expect(notesField().value).toBe('Deliveries before 10:00,\nask for the kitchen.');
    expect(hint('notes')).toBe(sec28Text);
    expect(main().getByRole('button', { name: 'Save customer' })).toBeTruthy();
  });

  // AC-50.3: "saving sends both. Example (AC-29.3): after 'Deli Norte' is renamed 'Deli Norte SA' ..." Design 16.20:
  // `PUT /customers/4` with both fields; success opens the detail with "Saved customer Deli Norte SA (#4).", the form's
  // history entry replaced.
  it('AC-50.3: saves both fields and opens the detail with the banner', async () => {
    const renamed: Customer = { ...deliNorte, name: 'Deli Norte SA' };
    await openForm('/customers/4/edit', { read: deliNorte, saves: [() => answer(200, renamed)] }, 'Edit Deli Norte (#4)');
    const user = userEvent.setup();
    const historyLength = window.history.length;

    await user.type(nameField(), ' SA');
    await user.click(main().getByRole('button', { name: 'Save customer' }));

    await screen.findByRole('heading', { level: 1, name: 'Deli Norte SA (#4) Active' });
    expect(saves()).toEqual([
      'PUT /api/v1/customers/4 {"name":"Deli Norte SA","notes":"Deliveries before 10:00,\\nask for the kitchen."}',
    ]);
    expect(currentAddress()).toBe('/customers/4');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Saved customer Deli Norte SA (#4).'));
  });

  // Design 16.20, 5.11: "on edit, emptying the notes clears them": the emptied field is sent as `null`.
  it('design 16.20: emptying the notes sends null, which clears them', async () => {
    await openForm(
      '/customers/4/edit',
      { read: deliNorte, saves: [() => answer(200, { ...deliNorte, notes: null })] },
      'Edit Deli Norte (#4)',
    );
    const user = userEvent.setup();

    await user.clear(notesField());
    await user.click(main().getByRole('button', { name: 'Save customer' }));

    await screen.findByRole('heading', { level: 1, name: 'Deli Norte (#4) Active' });
    expect(saves()).toEqual(['PUT /api/v1/customers/4 {"name":"Deli Norte","notes":null}']);
  });

  // AC-37.3: "an edit field (customer name or notes ...) holds the stored text exactly, and below it the form says
  // 'This text contains hidden direction characters: U+202E.'" Design 12.8: the line under each field whose stored
  // text holds one; the title shows the marker.
  it('AC-37.3: holds a stored direction character exactly and says so under each field', async () => {
    const disguised: Customer = {
      ...deliNorte,
      name: `Deli${rightToLeftOverride}etron`,
      notes: `Ring${rightToLeftOverride}twice`,
    };
    await openForm('/customers/4/edit', { read: disguised }, 'Edit Deli[U+202E]etron (#4)');

    expect(nameField().value).toBe(`Deli${rightToLeftOverride}etron`);
    expect(notesField().value).toBe(`Ring${rightToLeftOverride}twice`);
    expect(hint('name')).toBe('Up to 100 characters. This text contains hidden direction characters: U+202E.');
    expect(hint('notes')).toBe(`${sec28Text} This text contains hidden direction characters: U+202E.`);
  });

  // AC-50.6, F-11: Warehouse users have no Edit control; typing the address shows Not allowed and reads nothing.
  it('AC-50.6, F-11: a Warehouse user gets Not allowed at the edit address', async () => {
    await signInAs(stubs, ['Warehouse']);
    answerApi({ read: deliNorte });
    openAt('/customers/4/edit');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(fetchStub.mock.calls.filter(([input]) => String(input).startsWith('/api/v1/customers'))).toEqual([]);
  });

  // F-12, design 16.34: a `404` shows "Customer not found", the API's message and "See all customers", and no form.
  it('F-12: an unknown customer shows Customer not found', async () => {
    await openForm(
      '/customers/3/edit',
      { read: () => refusal(404, 'not-found', 'Customer 3 not found.') },
      'Customer not found',
    );

    expect(screen.getByText('Customer 3 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all customers' }).getAttribute('href')).toBe('/customers');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });

  // Design 12.11, F-2: a read with no answer shows the message and Try again, no form and no back link (the name is
  // not known), with the route table's title.
  it('F-2: a read with no answer shows the message and Try again, and no form', async () => {
    await signInAs(stubs, ['Seller']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/customers/4/edit');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Edit customer (#4)');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(main().queryByRole('link')).toBeNull();
  });
});
