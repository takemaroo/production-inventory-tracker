import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Unit } from '../../api/units';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Unit detail (US-56: AC-56.3, AC-56.4, AC-56.5; AC-37.3; F-1, F-4, F-5, F-12; design 16.25,
// 12.4, 12.5, 12.8). The whole front end is drawn at /units/1 (router, frame, session, the real request function); the
// API is a stubbed fetch, never a real network. The browser's modal dialog is the test stand-in of
// src/components/dialogTestSupport.ts.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;
standInForModalDialogs();

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point (src/format/direction.ts explains why it is never typed). */
const rightToLeftOverride = String.fromCodePoint(0x202e);

/** Design 16.25's example: kg (#1). */
const kg: Unit = { id: 1, name: 'kg' };

/** A refusal as the API writes it (design 6): `errors` only for a `400` with a field message. */
function refusal(status: number, code: string, detail: string, field?: string): Response {
  const errors = field === undefined ? undefined : { [field]: [detail] };
  return answer(status, { status, code, detail, errors });
}

/** What the stubbed API answers: the unit read, and each change in turn. */
interface Answers {
  /** `GET /units/{id}`: the unit, or a whole response (a refusal). */
  readonly read: Unit | (() => Response);
  readonly renames?: (() => Response)[];
  readonly deletes?: (() => Response)[];
  /** `GET /units?...`, for the Units list that opens after a delete. */
  readonly list?: readonly Unit[];
}

/** Answers the API as `answers` says. Any other request fails the test. */
function answerApi(answers: Answers) {
  const renames = [...(answers.renames ?? [])];
  const deletes = [...(answers.deletes ?? [])];
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/units\/\d+$/.test(address)) {
      return typeof answers.read === 'function' ? answers.read() : answer(200, answers.read);
    }
    if (method === 'GET' && address.startsWith('/api/v1/units?')) {
      const items = answers.list ?? [];
      return answer(200, { items, page: 1, pageSize: 50, totalCount: items.length });
    }
    const next = method === 'PUT' ? renames.shift() : method === 'DELETE' ? deletes.shift() : undefined;
    if (next !== undefined && /^\/api\/v1\/units\/\d+$/.test(address)) {
      return next();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in with `roles`, answers the API and opens `address`, waiting for the unit's title (or another h1). */
async function openUnit(roles: readonly Role[], answers: Answers, heading: string | RegExp = 'Unit kg (#1)', address = '/units/1') {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: heading });
  return view;
}

/** The requests that changed something, as "METHOD address body". */
function changes(): string[] {
  return fetchStub.mock.calls
    .filter(([, init]) => init?.method === 'PUT' || init?.method === 'DELETE')
    .map(([input, init]) => `${init?.method} ${String(input)}${init?.body === undefined ? '' : ` ${String(init.body)}`}`);
}

/** The error message area's lines, in order (design 12.4), inside `scope`. */
function areaLines(scope: ParentNode): (string | null)[] {
  return [...scope.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

// By role: the Name panel (a `section` labelled by its heading) has the same name as the field.
const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
const main = () => within(screen.getByRole('main'));
const dialog = () => screen.getByRole('dialog');

describe('Unit (US-56, design 16.25)', () => {
  // Design 16.25: back link "Back to units", title "Unit kg (#1)" (also the document title, design 12.2). AC-56.3: "A
  // Manager sees Rename on each unit, with the stored name filled in": the Name panel, its field and "Save name"
  // (secondary); and "Delete unit" (secondary, AC-56.4); Refresh last (design 19).
  it('AC-56.3, AC-56.4: shows a Manager the title, the Name panel with the stored name, Save name and Delete unit', async () => {
    await openUnit(['Manager'], { read: kg });

    // The title is set in an effect, just after the heading is drawn.
    await waitFor(() => expect(document.title).toBe(expectedTitle('Unit kg (#1)')));
    expect(main().getByRole('link', { name: 'Back to units' }).getAttribute('href')).toBe('/units');
    expect(main().getByRole('heading', { level: 2, name: 'Name' })).toBeTruthy();
    expect(nameField().value).toBe('kg');
    expect(main().getByRole('button', { name: 'Save name' }).className).toBe('btn btn--secondary');
    const actions = screen.getByRole('main').querySelector('.page-head .actions');
    expect([...(actions?.querySelectorAll('button') ?? [])].map((b) => `${b.textContent} ${b.className}`)).toEqual([
      'Delete unit btn btn--secondary',
      'Refresh btn btn--secondary',
    ]);
  });

  // AC-56.5: "Warehouse, Production and Seller users see the list only, with no Add, Rename or Delete control (F-11)."
  it.each<Role>(['Warehouse', 'Production', 'Seller'])('AC-56.5: a %s user sees the unit without Rename or Delete', async (role) => {
    await openUnit([role], { read: kg });

    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Save name' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Delete unit' })).toBeNull();
    expect(main().getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  // AC-56.3: "On success the unit shows its new name." Design 16.25: `PUT /units/{id}` with `name`, no dialog (F-5),
  // banner "Saved unit kilogram (#1)." (design 18.5).
  it('AC-56.3: saves a new name with no dialog; the title and the banner show it', async () => {
    const view = await openUnit(['Manager'], { read: kg, renames: [() => answer(200, { id: 1, name: 'kilogram' })] });

    const user = userEvent.setup();
    await user.clear(nameField());
    await user.type(nameField(), '  kilogram ');
    await user.click(main().getByRole('button', { name: 'Save name' }));

    await waitFor(() => expect(bannerText()).toBe('Saved unit kilogram (#1).'));
    expect(changes()).toEqual(['PUT /api/v1/units/1 {"name":"  kilogram "}']);
    expect(screen.queryByRole('dialog')).toBeNull();
    // F-4: the unit as the API returned it (trimmed), in the title, the tab and the field.
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Unit kilogram (#1)');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Unit kilogram (#1)')));
    expect(nameField().value).toBe('kilogram');
    expect(view.container.querySelector('.msg--error')).toBeNull();
  });

  // AC-56.3 "Refusals follow AC-56.2": "Nothing was changed." and the API's message word for word (F-1), a field
  // message also under the field, the typed name kept. Design 12.4: a blank name is checked first, with nothing sent.
  it('AC-56.3: shows the API refusals word for word, keeps the typed name, and checks a blank name itself', async () => {
    const view = await openUnit(['Manager'], {
      read: kg,
      renames: [
        () => refusal(409, 'unit-name-taken', "A unit named 'Bag' already exists."),
        () => refusal(400, 'validation', 'Name must be 50 characters or fewer.', 'name'),
      ],
    });
    const user = userEvent.setup();
    const save = () => user.click(main().getByRole('button', { name: 'Save name' }));

    await user.clear(nameField());
    await save();
    expect(areaLines(view.container)).toEqual(['Name is required.']);
    expect(document.getElementById('name-error')?.textContent).toBe('Name is required.');
    expect(changes()).toEqual([]);

    await user.type(nameField(), 'Bag');
    await save();
    await waitFor(() => expect(areaLines(view.container)).toEqual(['Nothing was changed.', "A unit named 'Bag' already exists."]));
    expect(nameField().value).toBe('Bag');
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));

    await user.clear(nameField());
    await user.type(nameField(), 'y'.repeat(51));
    await save();
    await waitFor(() => expect(document.getElementById('name-error')?.textContent).toBe('Name must be 50 characters or fewer.'));
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', 'Name must be 50 characters or fewer.']);
    expect(nameField().value).toBe('y'.repeat(51));
    // The title still shows the stored name: nothing was changed.
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Unit kg (#1)');
    expect(bannerText()).toBeNull();
  });

  // AC-37.3: "an edit field (... unit name) holds the stored text exactly, and below it the form says 'This text
  // contains hidden direction characters: U+202E.'" Design 12.8: the line is tied to the field; the title shows the
  // marker instead of obeying the character.
  it('AC-37.3: holds a stored name with a direction character exactly, with the hidden-direction line under it', async () => {
    const stored = `Milk${rightToLeftOverride}gnp`;
    await openUnit(['Manager'], { read: { id: 2, name: stored } }, 'Unit Milk[U+202E]gnp (#2)', '/units/2');

    expect(nameField().value).toBe(stored);
    const line = document.getElementById('name-hint');
    expect(line?.textContent).toBe('This text contains hidden direction characters: U+202E.');
    expect(nameField().getAttribute('aria-describedby')).toBe('name-hint');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Unit Milk[U+202E]gnp (#2)')));
  });

  // AC-37.3: a name without direction characters gets no line.
  it('AC-37.3: shows no hidden-direction line for an ordinary name', async () => {
    await openUnit(['Manager'], { read: kg });

    expect(document.getElementById('name-hint')).toBeNull();
    expect(nameField().getAttribute('aria-describedby')).toBeNull();
  });

  // AC-37.3, design 12.8: the line is about the stored text. Typing a direction character into the field, without
  // saving, does not show it: the stored name "kg" holds none.
  it('AC-37.3: shows no hidden-direction line for a typed, unsaved name with a direction character', async () => {
    await openUnit(['Manager'], { read: kg });

    const user = userEvent.setup();
    await user.clear(nameField());
    await user.paste(`Milk${rightToLeftOverride}gnp`);

    expect(nameField().value).toBe(`Milk${rightToLeftOverride}gnp`);
    expect(document.getElementById('name-hint')).toBeNull();
    expect(nameField().getAttribute('aria-describedby')).toBeNull();
    expect(changes()).toEqual([]);
  });

  // F-14, design 12.4 and 12.11: Refresh shows the unit as stored now. After a refused rename, the field gets the
  // stored name back, and the refusal's field message, aria-invalid and the message area go with the typed name.
  it('AC-56.3, F-14: Refresh after a refused rename puts the stored name back with no field error', async () => {
    const view = await openUnit(['Manager'], {
      read: kg,
      renames: [() => refusal(400, 'validation', 'Name must be 50 characters or fewer.', 'name')],
    });
    const user = userEvent.setup();
    await user.clear(nameField());
    await user.type(nameField(), 'y'.repeat(51));
    await user.click(main().getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(document.getElementById('name-error')?.textContent).toBe('Name must be 50 characters or fewer.'));

    await user.click(main().getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(nameField().value).toBe('kg'));
    expect(document.getElementById('name-error')).toBeNull();
    expect(nameField().getAttribute('aria-invalid')).toBeNull();
    expect(areaLines(view.container)).toEqual([]);
  });

  // AC-56.4: "A Manager sees Delete on each unit, with the F-5 dialog. On success the unit is no longer listed." Design
  // 16.25, 18.6: title "Delete unit kg (#1)?", the body, "Go back" and the red "Delete unit"; focus on Go back (design
  // 12.5); Go back sends nothing (F-5). Success: Units opens, history entry replaced, banner "Deleted unit kg (#1).".
  it('AC-56.4: deletes the unit after the dialog; Units opens without it, with the banner', async () => {
    await openUnit(['Manager'], { read: kg, deletes: [() => new Response(null, { status: 204 })], list: [{ id: 3, name: 'Bag' }] });
    const user = userEvent.setup();
    const deleteButton = main().getByRole('button', { name: 'Delete unit' });

    await user.click(deleteButton);
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe('Delete unit kg (#1)?');
    expect(within(dialog()).getByText('This cannot be undone. A unit used by an item cannot be deleted.')).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(within(dialog()).getByRole('button', { name: 'Delete unit' }).className).toBe('btn btn--danger');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);

    const historyLength = window.history.length;
    await user.click(deleteButton);
    await user.click(within(dialog()).getByRole('button', { name: 'Delete unit' }));

    await screen.findByRole('heading', { level: 1, name: 'Units' });
    expect(changes()).toEqual(['DELETE /api/v1/units/1']);
    expect(currentAddress()).toBe('/units');
    expect(window.history.length).toBe(historyLength);
    await waitFor(() => expect(bannerText()).toBe('Deleted unit kg (#1).'));
    expect(screen.queryByRole('link', { name: 'kg' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // AC-56.4: 'A unit used by an item is refused with "Unit is used by one or more items." (AC-06.4), and the unit
  // stays.' Design 12.5: the refusal shows in the dialog, which stays open; on Go back it is copied to the screen.
  it('AC-56.4: shows "Unit is used by one or more items." in the dialog, and the unit stays', async () => {
    const view = await openUnit(['Manager'], {
      read: kg,
      deletes: [() => refusal(409, 'unit-in-use', 'Unit is used by one or more items.')],
    });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Delete unit' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Delete unit' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', 'Unit is used by one or more items.']));
    expect(currentAddress()).toBe('/units/1');

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(['Nothing was changed.', 'Unit is used by one or more items.']);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Unit kg (#1)');
    expect(changes()).toEqual(['DELETE /api/v1/units/1']);
  });

  // F-12, design 16.25 and 16.34: "Not found: 'Unit 9 not found.' with 'See all units'", titled "Unit not found".
  it('F-12: shows "Unit not found" with the API message and a link to every unit', async () => {
    await openUnit(['Manager'], { read: () => refusal(404, 'not-found', 'Unit 9 not found.') }, 'Unit not found', '/units/9');

    expect(screen.getByText('Unit 9 not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all units' }).getAttribute('href')).toBe('/units');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Unit not found')));
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, the route table's title, and no unit.
  it('F-2: a read with no answer shows the message and Try again, and no unit', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/units/1');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('Unit (#1)');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(main().queryByRole('button', { name: 'Delete unit' })).toBeNull();
  });
});
