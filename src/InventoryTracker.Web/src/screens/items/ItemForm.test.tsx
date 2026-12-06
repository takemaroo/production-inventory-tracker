import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item } from '../../api/items';
import type { Unit } from '../../api/units';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Add item and Edit item, which share ./ItemForm.tsx (US-57: AC-57.2, AC-57.3, AC-57.5; AC-37.3;
// F-1, F-4, F-12, F-13; design 16.27, 12.4, 12.8, 12.9). The whole front end is drawn at /items/new or /items/3/edit
// (router, frame, session, the real request function); the API is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** Design 5.3: two units, newest first. */
const units: readonly Unit[] = [
  { id: 2, name: 'Bag' },
  { id: 1, name: 'kg' },
];

/** AC-57.3's example (AC-07.3): Cheese (#3), a raw material in kg. */
const cheese: Item = {
  id: 3,
  name: 'Cheese',
  description: 'Mozzarella, 10 kg blocks',
  type: 'RawMaterial',
  unitId: 1,
  unit: 'kg',
  createdAt: '2026-11-11T09:30:00Z',
};

/** A refusal as the API writes it (design 6): `errors` only for a `400` with a field message. */
function refusal(status: number, code: string, detail: string, field?: string): Response {
  const errors = field === undefined ? undefined : { [field]: [detail] };
  return answer(status, { status, code, detail, errors });
}

/** What the stubbed API answers. */
interface Answers {
  /** `GET /units?...` (all pages, one page here). */
  readonly units?: readonly Unit[];
  /** `GET /items/{id}`: the item, or a whole response (a refusal). After a save, the item the save returned. */
  readonly read?: Item | (() => Response);
  /** Each `POST /items` or `PUT /items/{id}` in turn. */
  readonly saves?: (() => Response)[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const saves = [...(answers.saves ?? [])];
  let saved: unknown = null;
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && address.startsWith('/api/v1/units?')) {
      const items = answers.units ?? units;
      return answer(200, { items, page: 1, pageSize: 100, totalCount: items.length });
    }
    if (method === 'GET' && /^\/api\/v1\/items\/\d+$/.test(address)) {
      if (saved !== null) {
        return answer(200, saved);
      }
      const read = answers.read;
      return typeof read === 'function' ? read() : answer(200, read);
    }
    if ((method === 'POST' && address === '/api/v1/items') || (method === 'PUT' && /^\/api\/v1\/items\/\d+$/.test(address))) {
      const next = saves.shift();
      if (next !== undefined) {
        const response = next();
        if (response.ok) {
          saved = await response.clone().json();
        }
        return response;
      }
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in as a Manager, answers the API, opens `address` and waits for the h1 `heading`. */
async function openForm(address: string, answers: Answers, heading: string) {
  await signInAs(stubs, ['Manager']);
  answerApi(answers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: heading });
  return view;
}

/** The unit picker, once its units are in (it is read-only while they load, design 12.9). */
async function unitPicker(): Promise<HTMLInputElement> {
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Unit' });
  await waitFor(() => expect(input.readOnly).toBe(false));
  return input;
}

/** The item changes sent, as "METHOD address body". */
function saves(): string[] {
  return fetchStub.mock.calls
    .filter(([input, init]) => String(input).startsWith('/api/v1/items') && (init?.method === 'POST' || init?.method === 'PUT'))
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
const descriptionField = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Description (optional)' });
const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
const sendButton = (name: string) => main().getByRole('button', { name });
const errorText = (id: string) => document.getElementById(`${id}-error`)?.textContent ?? null;

describe('Add item (US-57, design 16.27)', () => {
  // AC-57.2: "A Manager sees Add item: name (required), description (optional), type (raw material or finished product)
  // and unit (a unit picker, F-13)." Design 16.27: labels, hints, the radio buttons in a fieldset, the picker over every
  // unit (`GET /units`, all pages), "Add item" (primary); design 12.2: the back link.
  it('AC-57.2: shows the four fields with their labels and hints, empty, and the Add item button', async () => {
    await openForm('/items/new', {}, 'Add an item');
    const picker = await unitPicker();

    expect(document.title).toBe(expectedTitle('Add an item'));
    expect(main().getByRole('link', { name: 'Back to items' }).getAttribute('href')).toBe('/items');
    const unitReads = fetchStub.mock.calls.map(([input]) => String(input)).filter((a) => a.startsWith('/api/v1/units'));
    expect(new Set(unitReads)).toEqual(new Set(['/api/v1/units?page=1&pageSize=100']));
    expect(nameField().value).toBe('');
    expect(document.getElementById('name-hint')?.textContent).toBe('Up to 100 characters.');
    expect(descriptionField().tagName).toBe('TEXTAREA');
    expect(document.getElementById('description-hint')?.textContent).toBe('Up to 500 characters.');
    expect(screen.getByRole('group', { name: 'Type' }).tagName).toBe('FIELDSET');
    expect([radio('Raw material').checked, radio('Finished product').checked]).toEqual([false, false]);
    expect(picker.value).toBe('');
    expect(sendButton('Add item').className).toBe('btn btn--primary');
    expect(sendButton('Add item').getAttribute('type')).toBe('submit');
  });

  // AC-57.2: 'With no units, the unit picker says "No units yet. Add a unit first." and nothing can be saved.' Design
  // 16.27: with a link to Units, and no button.
  it('AC-57.2: with no units, says "No units yet. Add a unit first." with a link to Units, and shows no button', async () => {
    await openForm('/items/new', { units: [] }, 'Add an item');

    expect(await screen.findByText('No units yet. Add a unit first.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Go to Units' }).getAttribute('href')).toBe('/units');
    expect(screen.queryByRole('combobox', { name: 'Unit' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Add item' })).toBeNull();
    // The other fields stay, so the empty picker is the only thing that stops the form.
    expect(nameField()).toBeTruthy();
  });

  // Design 16.27, 12.4: "Name is required.", "Unit is required.", and with no type chosen "Type must be RawMaterial or
  // FinishedProduct." (the API's wording), in the message area in field order and under each field; nothing is sent.
  // Design 12.9: typed but unchosen unit text gives "Choose a unit from the list.".
  it('design 16.27: checks the name, type and unit itself, and sends nothing', async () => {
    const view = await openForm('/items/new', {}, 'Add an item');
    const picker = await unitPicker();
    const user = userEvent.setup();

    await user.click(sendButton('Add item'));

    expect(areaLines(view)).toEqual(['Name is required.', 'Type must be RawMaterial or FinishedProduct.', 'Unit is required.']);
    expect(errorText('name')).toBe('Name is required.');
    expect(errorText('type')).toBe('Type must be RawMaterial or FinishedProduct.');
    expect(radio('Raw material').getAttribute('aria-invalid')).toBe('true');
    expect(radio('Raw material').getAttribute('aria-describedby')).toBe('type-error');
    expect(errorText('unitId')).toBe('Unit is required.');
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));

    await user.type(nameField(), 'Cheese');
    await user.click(radio('Raw material'));
    await user.type(picker, 'gram');
    await user.click(sendButton('Add item'));

    expect(areaLines(view)).toEqual(['Choose a unit from the list.']);
    expect(radio('Raw material').getAttribute('aria-invalid')).toBeNull();
    expect(saves()).toEqual([]);
  });

  // AC-57.2: "On success the new item's detail opens (US-07)." Design 16.27: `POST /items` with all four fields; F-4,
  // design 18.5: banner "Added item Cheese (#3)."; design 12.1: the form's history entry is replaced by the record.
  it('AC-57.2: adds the item with the four fields and opens its detail with the banner', async () => {
    const added: Item = { ...cheese, description: 'Mozzarella' };
    await openForm('/items/new', { saves: [() => answer(201, added)] }, 'Add an item');
    const picker = await unitPicker();
    const user = userEvent.setup();

    await user.type(nameField(), ' Cheese ');
    await user.type(descriptionField(), 'Mozzarella');
    await user.click(radio('Raw material'));
    await user.type(picker, 'kg{Enter}');
    expect(picker.value).toBe('kg');
    const historyLength = window.history.length;
    await user.click(sendButton('Add item'));

    await screen.findByRole('heading', { level: 1, name: 'Cheese (#3)' });
    expect(saves()).toEqual([
      'POST /api/v1/items {"name":" Cheese ","description":"Mozzarella","type":"RawMaterial","unitId":1}',
    ]);
    expect(currentAddress()).toBe('/items/3');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Added item Cheese (#3).'));
  });

  // AC-57.5: "Other refusals follow F-1, for example "An item named 'Cheese' already exists." (AC-07.2), "Name must be
  // 100 characters or fewer." and "Description must be 500 characters or fewer."" F-1: "Nothing was changed." and the
  // message word for word, a field message also under its field, every input kept.
  it('AC-57.5: shows the API refusals word for word under the right field, and keeps every input', async () => {
    const view = await openForm(
      '/items/new',
      {
        saves: [
          () => refusal(409, 'item-name-taken', "An item named 'Cheese' already exists."),
          () => refusal(400, 'validation', 'Name must be 100 characters or fewer.', 'name'),
          () => refusal(400, 'validation', 'Description must be 500 characters or fewer.', 'description'),
        ],
      },
      'Add an item',
    );
    const picker = await unitPicker();
    const user = userEvent.setup();
    await user.type(nameField(), 'cheese');
    await user.type(descriptionField(), 'Soft');
    await user.click(radio('Finished product'));
    await user.type(picker, 'Bag{Enter}');

    await user.click(sendButton('Add item'));
    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', "An item named 'Cheese' already exists."]));
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect([nameField().value, descriptionField().value, radio('Finished product').checked, picker.value]).toEqual([
      'cheese',
      'Soft',
      true,
      'Bag',
    ]);

    await user.click(sendButton('Add item'));
    await waitFor(() => expect(errorText('name')).toBe('Name must be 100 characters or fewer.'));
    expect(areaLines(view)).toEqual(['Nothing was changed.', 'Name must be 100 characters or fewer.']);

    await user.click(sendButton('Add item'));
    await waitFor(() => expect(errorText('description')).toBe('Description must be 500 characters or fewer.'));
    expect(errorText('name')).toBeNull();
    expect(saves()).toHaveLength(3);
    expect(currentAddress()).toBe('/items/new');
    expect(bannerText()).toBeNull();
  });
});

describe('Edit item (US-57, design 16.27)', () => {
  // AC-57.3: "On an item's detail a Manager sees Edit, with the stored name, description, type and unit filled in."
  // Design 16.27: title "Edit Cheese (#3)" (also the document title), "Save item"; the unit is chosen, its id in the
  // picker's suffix (design 12.9). The back link follows 16.29's "Back to {item} (#{id})".
  it('AC-57.3: fills in the stored name, description, type and unit', async () => {
    await openForm('/items/3/edit', { read: cheese }, 'Edit Cheese (#3)');
    const picker = await unitPicker();

    await waitFor(() => expect(document.title).toBe(expectedTitle('Edit Cheese (#3)')));
    expect(main().getByRole('link', { name: 'Back to Cheese (#3)' }).getAttribute('href')).toBe('/items/3');
    expect(nameField().value).toBe('Cheese');
    expect(descriptionField().value).toBe('Mozzarella, 10 kg blocks');
    expect([radio('Raw material').checked, radio('Finished product').checked]).toEqual([true, false]);
    expect(picker.value).toBe('kg');
    expect(document.getElementById('unitId-suffix')?.textContent).toBe('(#1)');
    expect(sendButton('Save item').className).toBe('btn btn--primary');
  });

  // AC-57.3: "saving sends all four (a full replacement, design 5.4)"; "for Cheese, which has movements, a change of
  // name or description is accepted". Design 18.5: "Saved item Cheese (#3)."; the detail opens in place of the form.
  it('AC-57.3: saves a changed name with all four fields and opens the detail with the banner', async () => {
    const renamed: Item = { ...cheese, name: 'Mozzarella cheese' };
    await openForm('/items/3/edit', { read: cheese, saves: [() => answer(200, renamed)] }, 'Edit Cheese (#3)');
    await unitPicker();
    const user = userEvent.setup();

    await user.clear(nameField());
    await user.type(nameField(), 'Mozzarella cheese');
    const historyLength = window.history.length;
    await user.click(sendButton('Save item'));

    await screen.findByRole('heading', { level: 1, name: 'Mozzarella cheese (#3)' });
    expect(saves()).toEqual([
      'PUT /api/v1/items/3 {"name":"Mozzarella cheese","description":"Mozzarella, 10 kg blocks","type":"RawMaterial","unitId":1}',
    ]);
    expect(currentAddress()).toBe('/items/3');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Saved item Mozzarella cheese (#3).'));
  });

  // AC-57.3: "a change of unit from kg to Bag is refused with "Type and unit cannot change once the item is in use.";
  // the form keeps the input." F-1: "Nothing was changed." first; no field of its own, so in the message area only.
  it('AC-57.3: shows "Type and unit cannot change once the item is in use." and keeps the input', async () => {
    const view = await openForm(
      '/items/3/edit',
      { read: cheese, saves: [() => refusal(409, 'item-in-use', 'Type and unit cannot change once the item is in use.')] },
      'Edit Cheese (#3)',
    );
    const picker = await unitPicker();
    const user = userEvent.setup();

    await user.clear(picker);
    await user.type(picker, 'Bag{Enter}');
    await user.clear(descriptionField());
    await user.type(descriptionField(), 'Sold by the bag');
    await user.click(sendButton('Save item'));

    await waitFor(() =>
      expect(areaLines(view)).toEqual(['Nothing was changed.', 'Type and unit cannot change once the item is in use.']),
    );
    expect(saves()).toEqual([
      'PUT /api/v1/items/3 {"name":"Cheese","description":"Sold by the bag","type":"RawMaterial","unitId":2}',
    ]);
    expect([nameField().value, descriptionField().value, radio('Raw material').checked, picker.value]).toEqual([
      'Cheese',
      'Sold by the bag',
      true,
      'Bag',
    ]);
    expect(document.getElementById('unitId-suffix')?.textContent).toBe('(#2)');
    expect(currentAddress()).toBe('/items/3/edit');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Edit Cheese (#3)');
  });

  // AC-37.3: "an edit field (... item name or description) holds the stored text exactly, and below it the form says
  // "This text contains hidden direction characters: U+202E."" Design 12.8: the line sits under the field, tied to it.
  it('AC-37.3: holds a stored name and description with direction characters exactly, each with the line under it', async () => {
    const disguised: Item = {
      ...cheese,
      name: `Milk${rightToLeftOverride}gnp`,
      description: `Fresh${String.fromCodePoint(0x2066)} milk${rightToLeftOverride}`,
    };
    await openForm('/items/3/edit', { read: disguised }, 'Edit Milk[U+202E]gnp (#3)');

    expect(nameField().value).toBe(disguised.name);
    expect(descriptionField().value).toBe(disguised.description);
    expect(document.getElementById('name-hint')?.textContent).toBe(
      'Up to 100 characters. This text contains hidden direction characters: U+202E.',
    );
    expect(document.getElementById('description-hint')?.textContent).toBe(
      'Up to 500 characters. This text contains hidden direction characters: U+2066, U+202E.',
    );
    expect(nameField().getAttribute('aria-describedby')).toBe('name-hint');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Edit Milk[U+202E]gnp (#3)')));
  });

  // AC-37.3, design 12.8: the line is about the stored text. A direction character typed (not saved) shows no line.
  it('AC-37.3: shows no hidden-direction line for an ordinary stored name, even after typing a direction character', async () => {
    await openForm('/items/3/edit', { read: cheese }, 'Edit Cheese (#3)');
    const user = userEvent.setup();

    expect(document.getElementById('name-hint')?.textContent).toBe('Up to 100 characters.');
    await user.click(nameField());
    await user.paste(rightToLeftOverride);

    expect(nameField().value).toBe(`Cheese${rightToLeftOverride}`);
    expect(document.getElementById('name-hint')?.textContent).toBe('Up to 100 characters.');
  });

  // F-12, design 16.34: an item that does not exist shows "Item not found" with the API message and "See all items".
  it('F-12: shows "Item not found" with the API message and a link to every item', async () => {
    await openForm('/items/9/edit', { read: () => refusal(404, 'not-found', 'Item 9 not found.') }, 'Item not found');

    expect(screen.getByText('Item 9 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all items' }).getAttribute('href')).toBe('/items');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });

  // Design 12.11, F-2 (T-049 review follow-up): a read with no answer shows the F-2 sentence and Try again, the route
  // table's title, and no form, so nothing can be saved over an item that was never read. With no item there is no
  // name for the back link either, so none is shown (decision #316 d).
  it('F-2: a read with no answer shows the message and Try again, and no form', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/items/3/edit');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Edit item (#3)');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Save item' })).toBeNull();
    expect(main().queryByRole('link', { name: /^Back to/ })).toBeNull();
  });
});
