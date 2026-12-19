import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { User } from '../../api/users';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { isOwnAccount, rolesInWords } from './UserScreen';

// Component tests of the User detail (US-59: AC-59.1, AC-59.4 to AC-59.8; F-1, F-2, F-4, F-5, F-11, F-12; design
// 16.32, 12.4, 12.5). The whole front end is drawn at /users/{id} (router, frame, session, the real request function);
// the API is a stubbed fetch, never a real network. The browser's modal dialog is the test stand-in of
// src/components/dialogTestSupport.ts. Every password here is made up for the test.
const stubs = stubApiForEachTest();
const { fetchStub, loadPage } = stubs;
standInForModalDialogs();

/** Made-up passwords that meet the policy's shape; never real ones. */
const madeUpPassword = 'Made-up-Pw9';
const otherPassword = 'Other-Pw42x';

/** The signed-in Manager of src/app/testSupport.tsx's `signInAs`. */
const signedInEmail = 'maria.lopez@example.com';

/** Design 16.32's example: another user, active, Warehouse and Production. */
const jorge: User = {
  id: '8b1c2f9e-4d3a-4c55-9a0e-2f6b7d1e3a90',
  email: 'jorge.ibarra@example.com',
  roles: ['Warehouse', 'Production'],
  isActive: true,
  createdAt: '2026-11-11T09:12:00Z',
};
const jorgePath = `/users/${jorge.id}`;

/** The signed-in Manager's own account, stored with other letter case (decision #205: compared ignoring case). */
const maria: User = {
  id: '1f0c7a52-9b3e-4d21-8e6f-0a1b2c3d4e5f',
  email: 'Maria.Lopez@Example.com',
  roles: ['Manager'],
  isActive: true,
  createdAt: '2026-11-01T08:00:00Z',
};
const mariaPath = `/users/${maria.id}`;

/** Design 7.1: the API's words for the last active Manager (AC-59.6, AC-03.8). */
const lastManagerText = 'At least one active Manager is required.';

/** The API's password policy message (design 7.1), shown word for word (AC-59.7). */
const policyText =
  'Password must be at least 8 characters and include an upper-case letter, a lower-case letter and a digit.';

/** A refusal as the API writes it (design 6). */
function refusal(status: number, code: string, detail: string, field?: string): Response {
  const errors = field === undefined ? undefined : { [field]: [detail] };
  return answer(status, { status, code, detail, errors });
}

/**
 * What the stubbed API answers: the user read (a function is asked at each read, so it can answer differently once a
 * change was made) and each change in turn. React's StrictMode reads twice when the screen opens (src/main.tsx runs
 * it too), so a read cannot be answered by its position.
 */
interface Answers {
  readonly read: User | (() => User | Response);
  readonly changes?: (() => Response)[];
}

/** Answers the API as `answers` says. Any other request fails (the frame's unread count then shows nothing). */
function answerApi(answers: Answers) {
  const changeAnswers = [...(answers.changes ?? [])];
  fetchStub.mockImplementation(async (input, init) => {
    const address = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && /^\/api\/v1\/users\/[0-9a-f-]+$/.test(address)) {
      const read = typeof answers.read === 'function' ? answers.read() : answers.read;
      return read instanceof Response ? read : answer(200, read);
    }
    const next = method !== 'GET' && address.startsWith('/api/v1/users') ? changeAnswers.shift() : undefined;
    if (next !== undefined) {
      return next();
    }
    throw new Error(`Unexpected request ${method} ${address}`);
  });
}

/** Signs in as a Manager (or `roles`), answers the API and opens `address`, waiting for the h1 `heading`. */
async function openUser(
  answers: Answers,
  address = jorgePath,
  heading: string | RegExp = 'jorge.ibarra@example.com Active',
  roles: readonly Role[] = ['Manager'],
) {
  await signInAs(stubs, roles);
  answerApi(answers);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: heading });
  return view;
}

/** The user requests sent, as "METHOD address body" (the sign-in and the frame's unread count are not this screen's). */
function userRequests(): string[] {
  return fetchStub.mock.calls
    .filter(([input]) => String(input).startsWith('/api/v1/users'))
    .map(([input, init]) => `${init?.method ?? 'GET'} ${String(input)} ${String(init?.body ?? '')}`);
}

/** The user requests that changed something. */
function changes(): string[] {
  return userRequests().filter((line) => !line.startsWith('GET '));
}

/** The error message area's lines, in order (design 12.4), inside `scope`. */
function areaLines(scope: ParentNode): (string | null)[] {
  return [...scope.querySelectorAll('.msg--error p')].map((line) => line.textContent);
}

/** The confirmation banner's sentence (design 18.5), without its tick and close button; null when there is none. */
function bannerText(): string | null {
  return document.querySelector('.msg--success .msg__body')?.textContent ?? null;
}

/** The Account panel's facts, as "term: value" (design 16.32). */
function facts(): string[] {
  return [...document.querySelectorAll('.facts > div')].map(
    (fact) => `${fact.querySelector('dt')?.textContent}: ${fact.querySelector('dd')?.textContent}`,
  );
}

/** A panel (a `section` named by its h2), by its heading. */
function panel(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

/** The no-password guard: neither made-up password is in the markup, the text, any input, the address or the title. */
function expectNoPasswordShown() {
  for (const secret of [madeUpPassword, otherPassword]) {
    expect(document.documentElement.outerHTML).not.toContain(secret);
    expect(document.body.textContent).not.toContain(secret);
    expect(currentAddress()).not.toContain(secret);
    expect(document.title).not.toContain(secret);
    for (const input of document.querySelectorAll('input')) {
      expect(input.value).not.toContain(secret);
    }
  }
}

const main = () => within(screen.getByRole('main'));
const dialog = () => screen.getByRole('dialog');
const dialogTitle = () => within(dialog()).getByRole('heading', { level: 2 }).textContent;
const roleBox = (role: Role) => within(panel('Roles')).getByRole<HTMLInputElement>('checkbox', { name: role });
const newPasswordField = () => screen.getByLabelText<HTMLInputElement>('New password');
const againField = () => screen.getByLabelText<HTMLInputElement>('New password again');

describe('User (US-59, design 16.32)', () => {
  // AC-59.1: "Selecting a user opens their detail with the same fields. No screen ever shows a password." Design 16.32:
  // back link, title (email and badge, also the document title), the Account facts, the Roles panel with the current
  // roles ticked and its hint, the Password panel (two `type="password"`, `autocomplete="new-password"` fields, the
  // policy hint, "Set password" secondary), and the Access panel's line with "Deactivate user". Only the read is sent.
  it('AC-59.1: shows the user, the four panels and nothing but the read', async () => {
    await openUser({ read: jorge });

    await waitFor(() => expect(document.title).toBe(expectedTitle('jorge.ibarra@example.com')));
    expect(main().getByRole('link', { name: 'Back to users' }).getAttribute('href')).toBe('/users');
    expect(main().getByText('Active', { selector: 'h1 .badge' }).className).toBe('badge badge--done');
    expect(main().getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Account',
      'Roles',
      'Password',
      'Access',
    ]);
    expect(facts()).toEqual(['Roles: Warehouse, Production', 'Status: Active', `Created: ${formatLocalTime(jorge.createdAt)}`]);

    const group = within(panel('Roles')).getByRole('group', { name: 'Roles this user holds' });
    const boxes = within(group).getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes.map((box) => `${box.labels?.[0]?.textContent} ${box.checked}`)).toEqual([
      'Warehouse true',
      'Production true',
      'Manager false',
      'Seller false',
    ]);
    expect(document.getElementById(boxes[0]?.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'New roles apply from the user\'s next sign-in.',
    );
    expect(within(panel('Roles')).getByRole('button', { name: 'Save roles' }).className).toBe('btn btn--primary');

    for (const field of [newPasswordField(), againField()]) {
      expect(field.type).toBe('password');
      expect(field.getAttribute('autocomplete')).toBe('new-password');
    }
    expect(document.getElementById(newPasswordField().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'At least 8 characters, with an upper-case letter, a lower-case letter and a digit.',
    );
    expect(within(panel('Password')).getByRole('button', { name: 'Set password' }).className).toBe('btn btn--secondary');

    expect(within(panel('Access')).getByText(
      'Deactivating signs this user out at once and stops every sign-in until a Manager reactivates the account.',
    )).toBeTruthy();
    expect(within(panel('Access')).getByRole('button', { name: 'Deactivate user' }).className).toBe('btn btn--secondary');
    expect(new Set(userRequests())).toEqual(new Set([`GET /api/v1/users/${jorge.id} `]));
  });

  // Decision #342 f, F-4, design 16.31: Add user hands "Added user {email}. The account is Active." to this screen's
  // path. Through the real Add user flow and this real detail (no stand-in), the banner shows on the detail.
  it('F-4, #342 f: shows the banner Add user hands over, through the real Add user flow', async () => {
    await signInAs(stubs, ['Manager']);
    answerApi({ read: jorge, changes: [() => answer(201, jorge)] });
    openAt('/users/new');
    await screen.findByRole('heading', { level: 1, name: 'Add a user' });
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Email'), jorge.email);
    await user.type(screen.getByLabelText('Password'), madeUpPassword);
    await user.type(screen.getByLabelText('Password again'), madeUpPassword);
    await user.click(screen.getByRole('checkbox', { name: 'Warehouse' }));
    await user.click(screen.getByRole('checkbox', { name: 'Production' }));
    await user.click(main().getByRole('button', { name: 'Add user' }));

    await screen.findByRole('heading', { level: 1, name: 'jorge.ibarra@example.com Active' });
    expect(currentAddress()).toBe(jorgePath);
    await waitFor(() => expect(bannerText()).toBe('Added user jorge.ibarra@example.com. The account is Active.'));
    expectNoPasswordShown();
  });

  // AC-59.4 (as AC-59.2), design 16.32: "No role ticked: 'At least one role is required.'" In the panel's message area
  // (which takes focus) and under the group, every box marked invalid; no dialog opens and nothing is sent.
  it('AC-59.4: no role ticked shows "At least one role is required." and opens nothing', async () => {
    await openUser({ read: jorge });
    const user = userEvent.setup();

    await user.click(roleBox('Warehouse'));
    await user.click(roleBox('Production'));
    await user.click(within(panel('Roles')).getByRole('button', { name: 'Save roles' }));

    expect(areaLines(panel('Roles'))).toEqual(['At least one role is required.']);
    expect(document.activeElement).toBe(panel('Roles').querySelector('.msg--error'));
    expect(document.getElementById('roles-error')?.textContent).toBe('At least one role is required.');
    expect(roleBox('Seller').getAttribute('aria-invalid')).toBe('true');
    expect(roleBox('Seller').getAttribute('aria-describedby')).toBe('roles-error roles-hint');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([]);
  });

  // AC-59.4: "Change roles shows the four checkboxes with the current roles ticked. Saving asks for confirmation (F-5).
  // On success the screen says 'The new roles apply from this user's next sign-in. To remove access now, deactivate the
  // user.'" Design 16.32, 18.6: the dialog's title names the ticked roles, its body, "Go back" (focused, sends
  // nothing) and the green "Change roles". `PUT /users/{id}/roles` with the roles in role order; the facts show the
  // answer (F-4).
  it('AC-59.4: changes the roles after the dialog and shows the banner', async () => {
    await openUser({ read: jorge, changes: [() => answer(200, { ...jorge, roles: ['Warehouse', 'Seller'] })] });
    const user = userEvent.setup();

    await user.click(roleBox('Seller'));
    await user.click(roleBox('Production'));
    const save = within(panel('Roles')).getByRole('button', { name: 'Save roles' });
    await user.click(save);
    expect(dialogTitle()).toBe('Change the roles of jorge.ibarra@example.com to Warehouse and Seller?');
    expect(
      within(dialog()).getByText('The new roles apply from this user\'s next sign-in. You can change them again later.'),
    ).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(within(dialog()).getByRole('button', { name: 'Change roles' }).className).toBe('btn btn--primary');

    // F-5: Go back sends nothing; focus returns to Save roles.
    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(save));
    expect(changes()).toEqual([]);

    await user.click(save);
    await user.click(within(dialog()).getByRole('button', { name: 'Change roles' }));

    await waitFor(() =>
      expect(bannerText()).toBe(
        'The new roles apply from this user\'s next sign-in. To remove access now, deactivate the user.',
      ),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([`PUT /api/v1/users/${jorge.id}/roles {"roles":["Warehouse","Seller"]}`]);
    expect(facts()[0]).toBe('Roles: Warehouse, Seller');
    expect(roleBox('Seller').checked).toBe(true);
    expect(roleBox('Production').checked).toBe(false);
  });

  // AC-59.6: "Removing the Manager role from, or deactivating, the last active Manager is refused with 'At least one
  // active Manager is required.' (AC-03.8), and nothing changes." Design 12.5: "Nothing was changed." and the message
  // in the dialog, which stays open; Go back copies it to the screen's message area; the user is shown unchanged.
  // The old long-email `500` (#326, no ProblemDetails body) follows the ordinary F-1 path the same way.
  it.each<[string, string, string, () => Response, readonly (string | null)[]]>([
    [
      'removing Manager from the last Manager',
      'Save roles',
      'Change roles',
      () => refusal(409, 'last-manager', lastManagerText),
      ['Nothing was changed.', lastManagerText],
    ],
    [
      'deactivating the last Manager',
      'Deactivate user',
      'Deactivate user',
      () => refusal(409, 'last-manager', lastManagerText),
      ['Nothing was changed.', lastManagerText],
    ],
    [
      'a 500 without a message',
      'Save roles',
      'Change roles',
      () => new Response('', { status: 500 }),
      ['The API answered with status 500 and no message. Try again.'],
    ],
  ])('AC-59.6: %s shows the message in the dialog and copies it on Go back', async (_case, opener, confirm, response, lines) => {
    const manager: User = { ...jorge, roles: ['Manager'] };
    const view = await openUser({ read: manager, changes: [response] });
    const user = userEvent.setup();

    if (opener === 'Save roles') {
      await user.click(roleBox('Manager'));
      await user.click(roleBox('Seller'));
    }
    await user.click(main().getByRole('button', { name: opener }));
    await user.click(within(dialog()).getByRole('button', { name: confirm }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(lines));
    expect(document.activeElement).toBe(dialog().querySelector('.msg--error'));

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(areaLines(view.container)).toEqual(lines);
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('jorge.ibarra@example.com Active');
    expect(facts()[0]).toBe('Roles: Manager');
    expect(bannerText()).toBeNull();
    expect(changes()).toHaveLength(1);
  });

  // AC-59.5: "Deactivate (for an active user) ... ask[s] for confirmation (F-5). On success the status shows the change
  // (AC-03.6)." Design 16.32, 18.6: "Deactivate jorge.ibarra@example.com?", the body without the own-account sentence,
  // the red "Deactivate user". `POST /users/{id}/deactivate`, no body; the badge, the Status fact and the button change;
  // banner "User jorge.ibarra@example.com is now Inactive."; nothing is read again for another user.
  it('AC-59.5: deactivates another user after the dialog and shows Inactive with the banner', async () => {
    await openUser({ read: jorge, changes: [() => answer(200, { ...jorge, isActive: false })] });
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Deactivate user' }));
    expect(dialogTitle()).toBe('Deactivate jorge.ibarra@example.com?');
    expect(dialog().querySelector('.dialog__body p')?.textContent).toBe(
      'They are signed out at once and cannot sign in until the account is reactivated. You can reactivate it later.',
    );
    expect(within(dialog()).getByRole('button', { name: 'Deactivate user' }).className).toBe('btn btn--danger');
    await user.click(within(dialog()).getByRole('button', { name: 'Deactivate user' }));

    await waitFor(() => expect(bannerText()).toBe('User jorge.ibarra@example.com is now Inactive.'));
    expect(main().getByRole('heading', { level: 1 }).textContent).toBe('jorge.ibarra@example.com Inactive');
    expect(facts()[1]).toBe('Status: Inactive');
    expect(within(panel('Access')).getByRole('button', { name: 'Reactivate user' })).toBeTruthy();
    expect(within(panel('Access')).queryByText(/^Deactivating signs/)).toBeNull();
    // Another user's deactivation ends nobody's session here: nothing is read again after it.
    expect(userRequests().at(-1)).toBe(`POST /api/v1/users/${jorge.id}/deactivate `);
    expect(changes()).toEqual([`POST /api/v1/users/${jorge.id}/deactivate `]);
    expect(loadPage).not.toHaveBeenCalled();
  });

  // AC-59.5: "... and Reactivate (for an inactive one) ask for confirmation (F-5)." Design 16.32, 18.6: "Reactivate
  // jorge.ibarra@example.com?", its body, the green "Reactivate user"; banner "User ... is now Active.".
  it('AC-59.5: reactivates an inactive user after the dialog and shows Active with the banner', async () => {
    await openUser({ read: { ...jorge, isActive: false }, changes: [() => answer(200, jorge)] }, jorgePath, /Inactive$/);
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Reactivate user' }));
    expect(dialogTitle()).toBe('Reactivate jorge.ibarra@example.com?');
    expect(
      within(dialog()).getByText('They can sign in again with their current password. You can deactivate the account later.'),
    ).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Reactivate user' }).className).toBe('btn btn--primary');
    await user.click(within(dialog()).getByRole('button', { name: 'Reactivate user' }));

    await waitFor(() => expect(bannerText()).toBe('User jorge.ibarra@example.com is now Active.'));
    expect(facts()[1]).toBe('Status: Active');
    expect(changes()).toEqual([`POST /api/v1/users/${jorge.id}/reactivate `]);
  });

  // AC-59.5: "When a Manager deactivates their own account, the dialog also says 'You will be signed out at once.';
  // after confirming, the next request is answered 401 and AC-34.6 applies." Own account by email, ignoring case
  // (decision #205). The screen reads the user again at once; that read's `401` `not-authenticated` ends the session
  // at the sign-in screen (decision #344 a).
  it('AC-59.5: deactivating one\'s own account warns, then ends the session at sign-in through the 401', async () => {
    await openUser(
      {
        // Before the deactivate the token works; after it, every request with it is answered 401 (architecture 6).
        read: () =>
          changes().length === 0
            ? maria
            : refusal(401, 'not-authenticated', 'Your sign-in is missing or has expired. Sign in again.'),
        changes: [() => answer(200, { ...maria, isActive: false })],
      },
      mariaPath,
      'Maria.Lopez@Example.com Active',
    );
    const user = userEvent.setup();

    await user.click(main().getByRole('button', { name: 'Deactivate user' }));
    expect(dialog().querySelector('.dialog__body p')?.textContent).toBe(
      'They are signed out at once and cannot sign in until the account is reactivated. You can reactivate it later. ' +
        'You will be signed out at once.',
    );
    await user.click(within(dialog()).getByRole('button', { name: 'Deactivate user' }));

    await waitFor(() => expect(loadPage).toHaveBeenCalledWith(`/sign-in?ended=expired&return=${mariaPath}`));
    // The read sent after the deactivate is the one answered 401.
    expect(userRequests().slice(-2)).toEqual([
      `POST /api/v1/users/${maria.id}/deactivate `,
      `GET /api/v1/users/${maria.id} `,
    ]);
  });

  // AC-59.7: "On the Manager's own detail, Set password is not offered; the Manager uses Change password (US-35)."
  // Design 16.32: the panel holds "To change your own password, use Change password." with the link; no password field.
  it('AC-59.7: the own detail replaces the password fields with the Change password line', async () => {
    await openUser({ read: maria }, mariaPath, 'Maria.Lopez@Example.com Active');

    expect(panel('Password').textContent).toBe('PasswordTo change your own password, use Change password.');
    expect(within(panel('Password')).getByRole('link', { name: 'Change password' }).getAttribute('href')).toBe(
      '/change-password',
    );
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set password' })).toBeNull();
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0);
  });

  // AC-59.7: "Different entries show 'The passwords do not match.' and send nothing." Design 12.4: in the panel's
  // message area and under "New password again"; no dialog opens; what was typed stays (decision #262 a). An empty
  // password gets the API's own "New password is required.".
  it('AC-59.7: different or empty passwords are checked on screen and open nothing', async () => {
    await openUser({ read: jorge });
    const user = userEvent.setup();
    const setButton = within(panel('Password')).getByRole('button', { name: 'Set password' });

    await user.click(setButton);
    expect(areaLines(panel('Password'))).toEqual(['New password is required.']);
    expect(document.getElementById('newPassword-error')?.textContent).toBe('New password is required.');

    await user.type(newPasswordField(), madeUpPassword);
    await user.type(againField(), otherPassword);
    await user.click(setButton);

    expect(areaLines(panel('Password'))).toEqual(['The passwords do not match.']);
    expect(document.getElementById('newPasswordAgain-error')?.textContent).toBe('The passwords do not match.');
    expect(againField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(panel('Password').querySelector('.msg--error'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(newPasswordField().value).toBe(madeUpPassword);
    expect(changes()).toEqual([]);
    // Decision #343: kept in the fields' live values, but never in the page markup or its text.
    expect(document.documentElement.outerHTML).not.toContain(madeUpPassword);
    expect(document.body.textContent).not.toContain(otherPassword);
  });

  // AC-59.7: "Set password takes a new password entered twice and asks for confirmation (F-5) ... On success the screen
  // says 'Password set. Tell the user to sign in with it and change it.'" Design 16.32, 18.6: "Set a new password for
  // jorge.ibarra@example.com?", its body, the green "Set password"; `PUT /users/{id}/password` with `newPassword` only;
  // both fields emptied; no password anywhere on screen.
  it('AC-59.7: sets another user\'s password after the dialog, empties both fields and shows the banner', async () => {
    await openUser({ read: jorge, changes: [() => new Response(null, { status: 204 })] });
    const user = userEvent.setup();

    await user.type(newPasswordField(), madeUpPassword);
    await user.type(againField(), madeUpPassword);
    await user.click(within(panel('Password')).getByRole('button', { name: 'Set password' }));
    expect(dialogTitle()).toBe('Set a new password for jorge.ibarra@example.com?');
    expect(within(dialog()).getByText('Their current password stops working. You can set another one later.')).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Set password' }).className).toBe('btn btn--primary');
    await user.click(within(dialog()).getByRole('button', { name: 'Set password' }));

    await waitFor(() => expect(bannerText()).toBe('Password set. Tell the user to sign in with it and change it.'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changes()).toEqual([`PUT /api/v1/users/${jorge.id}/password {"newPassword":"${madeUpPassword}"}`]);
    expect(newPasswordField().value).toBe('');
    expect(againField().value).toBe('');
    expectNoPasswordShown();
  });

  // AC-59.7: "a password that fails the policy shows the policy message." F-1, design 12.5: in the dialog, which stays
  // open; both fields are emptied (design 12.4). Pressing Set password again in the dialog sends nothing and asks for
  // the password again (decision #344 d). Go back leaves no password anywhere.
  it('AC-59.7: a policy refusal shows the message in the dialog and empties both fields', async () => {
    await openUser({ read: jorge, changes: [() => refusal(400, 'weak-password', policyText, 'newPassword')] });
    const user = userEvent.setup();

    await user.type(newPasswordField(), madeUpPassword);
    await user.type(againField(), madeUpPassword);
    await user.click(within(panel('Password')).getByRole('button', { name: 'Set password' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Set password' }));

    await waitFor(() => expect(areaLines(dialog())).toEqual(['Nothing was changed.', policyText]));
    expect(newPasswordField().value).toBe('');
    expect(againField().value).toBe('');

    await user.click(within(dialog()).getByRole('button', { name: 'Set password' }));
    expect(areaLines(dialog())).toEqual(['New password is required.']);
    expect(changes()).toHaveLength(1);

    await user.click(within(dialog()).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expectNoPasswordShown();
  });

  // F-2, decision #342 a: no answer shows the F-2 sentence in the dialog; the password fields are emptied as after a
  // refusal, and the change is not sent again by itself.
  it('F-2: no answer to Set password shows the message and empties both fields', async () => {
    await openUser({ read: jorge, changes: [
        () => {
          // fetch rejects when no answer comes (the network is down or the API stopped).
          throw new TypeError('Failed to fetch');
        },
      ], });
    const user = userEvent.setup();

    await user.type(newPasswordField(), madeUpPassword);
    await user.type(againField(), madeUpPassword);
    await user.click(within(panel('Password')).getByRole('button', { name: 'Set password' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Set password' }));

    await waitFor(() =>
      expect(areaLines(dialog())).toEqual(['Cannot reach the API. Check that it is running, then try again.']),
    );
    expect(newPasswordField().value).toBe('');
    expect(againField().value).toBe('');
    expect(changes()).toHaveLength(1);
    expectNoPasswordShown();
  });

  // F-12, design 16.32 and 16.34: a `404` shows "User not found", the API's "User not found." and "See all users".
  it('F-12: shows "User not found" with the API message and a link to every user', async () => {
    await signInAs(stubs, ['Manager']);
    answerApi({ read: () => refusal(404, 'not-found', 'User not found.') });
    openAt(jorgePath);

    await screen.findByRole('heading', { level: 1, name: 'User not found' });
    expect(main().getByText('User not found.')).toBeTruthy();
    expect(main().getByRole('link', { name: 'See all users' }).getAttribute('href')).toBe('/users');
    await waitFor(() => expect(document.title).toBe(expectedTitle('User not found')));
  });

  // F-11, AC-59.8, design 16.33: a user without the Manager role gets "Not allowed", and no user is requested.
  it.each<Role>(['Warehouse', 'Production', 'Seller'])('F-11, AC-59.8: a %s user gets Not allowed and nothing is requested', async (role) => {
    await signInAs(stubs, [role]);
    answerApi({ read: jorge });
    openAt(jorgePath);

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(userRequests()).toEqual([]);
  });
});

describe('the user detail\'s helpers', () => {
  // Design 18.6: the Change roles title joins the roles with ", " and the last with " and ".
  it('design 18.6: names the roles in words', () => {
    expect(rolesInWords(['Seller'])).toBe('Seller');
    expect(rolesInWords(['Warehouse', 'Production'])).toBe('Warehouse and Production');
    expect(rolesInWords(['Warehouse', 'Production', 'Manager', 'Seller'])).toBe(
      'Warehouse, Production, Manager and Seller',
    );
  });

  // Decision #205: "own account" is the signed-in email, ignoring case; no session means no own account.
  it('#205: decides "own account" by email, ignoring case', () => {
    expect(isOwnAccount(maria, signedInEmail)).toBe(true);
    expect(isOwnAccount(jorge, signedInEmail)).toBe(false);
    expect(isOwnAccount(maria, undefined)).toBe(false);
  });
});
