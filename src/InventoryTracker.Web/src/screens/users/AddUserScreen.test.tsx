import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { User } from '../../api/users';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of Add user (US-59: AC-59.2, AC-59.3, AC-59.8; F-1, F-2, F-4, F-11; design 16.31, 12.4). The whole
// front end is drawn at /users/new (router, frame, session, the real request function); the API is a stubbed fetch,
// never a real network. Every password here is made up for the test.

// vi.mock swaps the user detail's module for this test file only, so these tests stay about Add user alone: the real
// detail would read the user and draw its panels. The stand-in takes and shows the flash exactly as a record screen
// does (useBanner, BannerArea), so the tests see the banner Add user hands to the detail's own path. The real hand-over,
// from this form into the real detail, is proven in UserScreen.test.tsx (decision #342 f).
vi.mock('./UserScreen', async () => {
  const { BannerArea, useBanner } = await import('../../components/Banner');
  return {
    UserScreen: function UserDetailStandIn() {
      const banner = useBanner();
      return (
        <>
          <h1 className="title">User</h1>
          <BannerArea slot={banner} />
        </>
      );
    },
  };
});

const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** Made-up passwords that meet the policy's shape; never real ones. */
const firstPassword = 'Made-up-Pw9';
const otherPassword = 'Other-Pw42x';

/** Design 5.2: what the API answers to the add, a new active user, without any password. */
const jorge: User = {
  id: '8b1c2f9e-4d3a-4c55-9a0e-2f6b7d1e3a90',
  email: 'jorge.ibarra@example.com',
  roles: ['Warehouse', 'Production'],
  isActive: true,
  createdAt: '2026-12-19T09:12:00Z',
};

/** A refusal as the API writes it (design 6): `errors` only for a `400` with a field message. */
function refusal(status: number, code: string, detail: string, field?: string): Response {
  const errors = field === undefined ? undefined : { [field]: [detail] };
  return answer(status, { status, code, detail, errors });
}

/** Answers `POST /users` with each response in turn; any other request fails the test. */
function answerAdds(...responses: (() => Response)[]) {
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const next = init?.method === 'POST' && address === '/api/v1/users' ? responses.shift() : undefined;
    if (next !== undefined) {
      return next();
    }
    throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${address}`);
  });
}

/** Signs in with `roles`, opens Add user and waits for its title. */
async function openAddUser(roles: readonly Role[] = ['Manager']) {
  await signInAs(stubs, roles);
  const view = openAt('/users/new');
  await screen.findByRole('heading', { level: 1, name: 'Add a user' });
  return view;
}

/**
 * The user requests sent, as "METHOD address body". (The frame's own reads, the sign-in and a Manager's unread count,
 * are not this screen's.)
 */
function userRequests(): string[] {
  return fetchStub.mock.calls
    .filter(([input]) => String(input).startsWith('/api/v1/users'))
    .map(([input, init]) => `${init?.method ?? 'GET'} ${String(input)} ${String(init?.body ?? '')}`);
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
const emailField = () => screen.getByLabelText<HTMLInputElement>('Email');
const passwordField = () => screen.getByLabelText<HTMLInputElement>('Password');
const againField = () => screen.getByLabelText<HTMLInputElement>('Password again');
const roleBox = (role: Role) => screen.getByRole<HTMLInputElement>('checkbox', { name: role });
const addButton = () => main().getByRole('button', { name: 'Add user' });
const errorText = (id: string) => document.getElementById(`${id}-error`)?.textContent ?? null;

/** Fills the form: each text typed only when not empty, then each role ticked in the order given. */
async function fill(email: string, password: string, again: string, roles: readonly Role[]) {
  const user = userEvent.setup();
  for (const [input, text] of [
    [emailField(), email],
    [passwordField(), password],
    [againField(), again],
  ] as const) {
    if (text !== '') {
      await user.type(input, text);
    }
  }
  for (const role of roles) {
    await user.click(roleBox(role));
  }
  return user;
}

/**
 * The no-password guard: neither password appears anywhere in the page's markup (text, attribute values, input values
 * as React writes them), the address or the document title.
 */
function expectNoPasswordShown() {
  for (const secret of [firstPassword, otherPassword]) {
    expect(document.documentElement.outerHTML).not.toContain(secret);
    expect(document.body.textContent).not.toContain(secret);
    expect(currentAddress()).not.toContain(secret);
    expect(document.title).not.toContain(secret);
    for (const input of document.querySelectorAll('input')) {
      expect(input.value).not.toContain(secret);
    }
  }
}

describe('Add user (US-59, design 16.31)', () => {
  // AC-59.2: "Add user takes an email, an initial password entered twice, and one or more of the four roles, chosen
  // with one checkbox per role (Warehouse, Production, Manager, Seller)." Design 16.31: back link, title, Email
  // (`type="email"`, `autocomplete="off"`), Password and Password again (`type="password"`,
  // `autocomplete="new-password"`, the hint), the "Roles" fieldset in role order, "Add user". Nothing is requested.
  it('AC-59.2: shows the form the design specifies, with nothing requested', async () => {
    await openAddUser();

    expect(document.title).toBe(expectedTitle('Add a user'));
    expect(main().getByRole('link', { name: 'Back to users' }).getAttribute('href')).toBe('/users');
    expect(emailField().type).toBe('email');
    expect(emailField().getAttribute('autocomplete')).toBe('off');
    expect(emailField().value).toBe('');
    for (const field of [passwordField(), againField()]) {
      expect(field.type).toBe('password');
      expect(field.getAttribute('autocomplete')).toBe('new-password');
      expect(field.value).toBe('');
    }
    expect(document.getElementById(passwordField().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'At least 8 characters, with an upper-case letter, a lower-case letter and a digit.',
    );
    // Design 19: the checkboxes are a group named by its legend, in role order (PRD row 95), none ticked.
    const group = screen.getByRole('group', { name: 'Roles' });
    expect(group.tagName).toBe('FIELDSET');
    const boxes = within(group).getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes.map((box) => box.labels?.[0]?.textContent)).toEqual(['Warehouse', 'Production', 'Manager', 'Seller']);
    expect(boxes.map((box) => box.checked)).toEqual([false, false, false, false]);
    expect(addButton().className).toContain('btn--primary');
    expect(userRequests()).toEqual([]);
  });

  // AC-59.2: "On success the new user's detail opens, active, with exactly the roles chosen (AC-03.1)." Design 16.31:
  // `POST /users` with `email`, `password`, `roles`; on `201` the detail opens with "Added user
  // jorge.ibarra@example.com. The account is Active." (F-4). Roles ticked out of order are sent in role order.
  it('AC-59.2, F-4: adds the user with the roles chosen and opens their detail with the banner', async () => {
    const view = await openAddUser();
    answerAdds(() => answer(201, jorge));

    const user = await fill('jorge.ibarra@example.com', firstPassword, firstPassword, ['Production', 'Warehouse']);
    await user.click(addButton());

    await waitFor(() => expect(currentAddress()).toBe(`/users/${jorge.id}`));
    expect(userRequests()).toEqual([
      `POST /api/v1/users {"email":"jorge.ibarra@example.com","password":"${firstPassword}","roles":["Warehouse","Production"]}`,
    ]);
    await waitFor(() => expect(bannerText()).toBe('Added user jorge.ibarra@example.com. The account is Active.'));
    expect(areaLines(view)).toEqual([]);
  });

  // AC-59.1, AC-03.4 and the task's guard: after a successful submit, no password text is anywhere in the page, the
  // address or the title (the detail replaces the form, and the banner names only the email).
  it('AC-59.1: no password text is in the DOM after a successful submit', async () => {
    await openAddUser();
    answerAdds(() => answer(201, jorge));

    const user = await fill('jorge.ibarra@example.com', firstPassword, firstPassword, ['Warehouse']);
    await user.click(addButton());
    await waitFor(() => expect(bannerText()).toBe('Added user jorge.ibarra@example.com. The account is Active.'));

    expectNoPasswordShown();
  });

  // AC-59.2: "When the two passwords differ the form shows 'The passwords do not match.' and sends nothing." Design
  // 12.4: in the message area (which takes focus) and under Password again; nothing was sent, so what was typed stays
  // (decision #262 a), and the message never repeats either password.
  it('AC-59.2: different passwords show "The passwords do not match." and send nothing', async () => {
    const view = await openAddUser();

    const user = await fill('jorge.ibarra@example.com', firstPassword, otherPassword, ['Warehouse']);
    await user.click(addButton());

    expect(areaLines(view)).toEqual(['The passwords do not match.']);
    expect(errorText('passwordAgain')).toBe('The passwords do not match.');
    expect(againField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    expect(userRequests()).toEqual([]);
    expect(emailField().value).toBe('jorge.ibarra@example.com');
    expect(roleBox('Warehouse').checked).toBe(true);
    expect(view.container.querySelector('.msg--error')?.textContent).not.toContain(firstPassword);
  });

  // AC-59.2: "with no role chosen it shows 'At least one role is required.' and sends nothing." Design 12.4: under the
  // group too, each checkbox marked invalid and described by it.
  it('AC-59.2: no role ticked shows "At least one role is required." and sends nothing', async () => {
    const view = await openAddUser();

    const user = await fill('jorge.ibarra@example.com', firstPassword, firstPassword, []);
    await user.click(addButton());

    expect(areaLines(view)).toEqual(['At least one role is required.']);
    expect(errorText('roles')).toBe('At least one role is required.');
    for (const role of ['Warehouse', 'Production', 'Manager', 'Seller'] as const) {
      expect(roleBox(role).getAttribute('aria-invalid')).toBe('true');
      expect(roleBox(role).getAttribute('aria-describedby')).toBe('roles-error');
    }
    expect(userRequests()).toEqual([]);
    expect(passwordField().value).toBe(firstPassword);
  });

  // Design 16.31, 12.4: "Email is required." (an email of only spaces is blank, as the API judges it) and "Password is
  // required." in field order, with the role check after them; nothing is sent. With no password there is nothing to
  // match, so "The passwords do not match." is not added.
  it('design 16.31: a blank email and an empty password give the API\'s sentences and send nothing', async () => {
    const view = await openAddUser();

    const user = await fill('   ', '', '', []);
    await user.click(addButton());

    expect(areaLines(view)).toEqual(['Email is required.', 'Password is required.', 'At least one role is required.']);
    expect(errorText('email')).toBe('Email is required.');
    expect(errorText('password')).toBe('Password is required.');
    expect(errorText('passwordAgain')).toBeNull();
    expect(userRequests()).toEqual([]);
  });

  // AC-59.3: "Refusals on Add user follow F-1, for example 'A user with this email already exists.' (AC-03.2), 'Email
  // is not a valid email address.' and the password policy message (AC-03.3)." Design 16.31: "both password fields
  // emptied". F-1: "Nothing was changed." and the message word for word, also under its field; the email and roles
  // stay; focus moves to the message area. No password is left in the page.
  it.each<[string, () => Response, string | null]>([
    ['the email taken', () => refusal(409, 'email-taken', 'A user with this email already exists.'), null],
    [
      'a bad email',
      () => refusal(400, 'validation', 'Email is not a valid email address.', 'email'),
      'email',
    ],
    [
      'a weak password',
      () =>
        refusal(
          400,
          'weak-password',
          'Password must be at least 8 characters and include an upper-case letter, a lower-case letter and a digit.',
          'password',
        ),
      'password',
    ],
  ])('AC-59.3, F-1: %s is refused word for word, both passwords emptied', async (_case, response, field) => {
    const view = await openAddUser();
    answerAdds(response);
    const detail = ((await response().json()) as { detail: string }).detail;

    const user = await fill('jorge.ibarra@example.com', firstPassword, firstPassword, ['Seller']);
    await user.click(addButton());

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect(document.activeElement).toBe(view.container.querySelector('.msg--error'));
    if (field !== null) {
      expect(errorText(field)).toBe(detail);
    }
    expect(passwordField().value).toBe('');
    expect(againField().value).toBe('');
    expect(emailField().value).toBe('jorge.ibarra@example.com');
    expect(roleBox('Seller').checked).toBe(true);
    expect(currentAddress()).toBe('/users/new');
    expectNoPasswordShown();
  });

  // F-2, decision #262 a: no answer shows the F-2 sentence; the passwords are emptied as after a refusal (password
  // fields never keep their text after a send), the email and roles stay.
  it('F-2: no answer shows the message and empties both passwords', async () => {
    const view = await openAddUser();
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));

    const user = await fill('jorge.ibarra@example.com', firstPassword, firstPassword, ['Manager']);
    await user.click(addButton());

    await waitFor(() =>
      expect(areaLines(view)).toEqual(['Cannot reach the API. Check that it is running, then try again.']),
    );
    expect(passwordField().value).toBe('');
    expect(againField().value).toBe('');
    expect(emailField().value).toBe('jorge.ibarra@example.com');
    expect(roleBox('Manager').checked).toBe(true);
    expectNoPasswordShown();
  });

  // PRD 18 (keyboard), design 19: the roles are reached with Tab and ticked with Space, and Enter in a field sends.
  it('PRD 18: the roles can be ticked and the form sent with the keyboard alone', async () => {
    await openAddUser();
    answerAdds(() => answer(201, { ...jorge, roles: ['Manager'] }));
    const user = await fill('jorge.ibarra@example.com', firstPassword, firstPassword, []);

    // From Password again, Tab goes to the first checkbox, then the next ones in role order.
    againField().focus();
    await user.tab();
    expect(document.activeElement).toBe(roleBox('Warehouse'));
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(roleBox('Manager'));
    await user.keyboard(' ');
    expect(roleBox('Manager').checked).toBe(true);
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(addButton());
    await user.keyboard('{Enter}');

    await waitFor(() => expect(currentAddress()).toBe(`/users/${jorge.id}`));
    expect(userRequests()[0]).toContain('"roles":["Manager"]');
  });

  // AC-59.8, F-11: only a Manager may open Add user; every other role gets "Not allowed" (design 16.33) with no form
  // and nothing requested.
  it.each<Role>(['Warehouse', 'Production', 'Seller'])(
    'AC-59.8, F-11: a %s user gets Not allowed at /users/new, with nothing requested',
    async (role) => {
      await signInAs(stubs, [role]);
      openAt('/users/new');

      await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
      expect(screen.queryByLabelText('Password')).toBeNull();
      expect(userRequests()).toEqual([]);
    },
  );
});
