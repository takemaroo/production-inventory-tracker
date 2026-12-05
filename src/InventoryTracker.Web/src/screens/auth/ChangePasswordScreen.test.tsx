import { describe, expect, it } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { noAnswerText } from '../../api/http';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { closeMessageText } from '../../components/Banner';
import { startSession } from '../../session/session';

// Change password (US-35, design 16.2) drawn through the whole App, so the frame, the router, the session module and
// the request function are the real ones. The API is a stubbed fetch (never a real network); the page loader is a
// stand-in, because the simulated page cannot load another document.
const stubs = stubApiForEachTest();
const { fetchStub, loadPage } = stubs;

// The API's own messages (design 7.1), typed out in full as the tests' expectations.
const currentPasswordIncorrect = 'Current password is incorrect.';
const weakPassword =
  'Password must be at least 8 characters and include an upper-case letter, a lower-case letter and a digit.';
const accountLocked = 'Account temporarily locked. Try again later.';

/** Signs in as a Warehouse user and opens Change password, waiting for its heading. */
async function openChangePassword() {
  await signInAs(stubs, ['Warehouse'], 'jorge.ibarra@example.com');
  const view = openAt('/change-password');
  await screen.findByRole('heading', { level: 1, name: 'Change your password' });
  return view;
}

function currentField(): HTMLInputElement {
  return screen.getByLabelText('Current password');
}

function newField(): HTMLInputElement {
  return screen.getByLabelText('New password');
}

function againField(): HTMLInputElement {
  return screen.getByLabelText('New password again');
}

function changeButton(): HTMLElement {
  return within(screen.getByRole('main')).getByRole('button', { name: 'Change password' });
}

/** The error message area (design 12.4), found by its class, as the mockups draw it. */
function errorArea(view: { container: HTMLElement }): HTMLElement | null {
  return view.container.querySelector('.msg--error');
}

/** The message area's lines, in order. */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...(errorArea(view)?.querySelectorAll('p') ?? [])].map((line) => line.textContent);
}

/** The text of the field's error message, through its `aria-describedby` (design 12.4). */
function errorOf(input: HTMLElement): string | null | undefined {
  const errorId = (input.getAttribute('aria-describedby') ?? '').split(' ').find((id) => id.endsWith('-error')) ?? '';
  return document.getElementById(errorId)?.textContent;
}

async function fillAndSend(current: string, next: string, again: string): Promise<void> {
  const user = userEvent.setup();
  for (const [input, text] of [
    [currentField(), current],
    [newField(), next],
    [againField(), again],
  ] as const) {
    if (text !== '') {
      await user.type(input, text);
    }
  }
  await user.click(changeButton());
}

/** The requests sent after the sign-in (the first call is the sign-in itself). */
function requestsAfterSignIn() {
  return fetchStub.mock.calls.slice(1);
}

/** Design 7.1: a change-password refusal with its field message. */
function refusal(status: number, code: string, detail: string, errors?: Record<string, string[]>): Response {
  return answer(status, { status, code, detail, errors });
}

/** Design 7.1, AC-04.2: the refusal for a wrong current password, with its message under `currentPassword`. */
function wrongCurrentPassword(): Response {
  return refusal(400, 'current-password-incorrect', currentPasswordIncorrect, {
    currentPassword: [currentPasswordIncorrect],
  });
}

/** Expects all three fields emptied (AC-35.3, row 84). */
function expectFieldsEmptied(): void {
  expect([currentField().value, newField().value, againField().value]).toEqual(['', '', '']);
}

describe('Change password layout (design 16.2)', () => {
  // Design 16.2, 18.2, 18.7: back link, title, the three fields with their types and autocomplete, the hint, the
  // primary send button; the document title of design 12.2. AC-35.1: three fields.
  it('shows the form the design specifies', async () => {
    const view = await openChangePassword();

    const back = screen.getByRole('link', { name: 'Back to Stock' });
    expect(back.getAttribute('href')).toBe('/stock');
    expect(back.className).toBe('back');
    expect([currentField().type, newField().type, againField().type]).toEqual(['password', 'password', 'password']);
    expect(currentField().getAttribute('autocomplete')).toBe('current-password');
    expect(newField().getAttribute('autocomplete')).toBe('new-password');
    expect(againField().getAttribute('autocomplete')).toBe('new-password');
    expect(view.container.querySelectorAll('form input')).toHaveLength(3);
    // Design 16.2, 18.7: the hint under New password, tied to it.
    expect(document.getElementById(newField().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'At least 8 characters, with an upper-case letter, a lower-case letter and a digit.',
    );
    expect(changeButton().className).toBe('btn btn--primary');
    expect(changeButton().getAttribute('type')).toBe('submit');
    // Design 19: no message area until there is something to say; nothing is invalid.
    expect(errorArea(view)).toBeNull();
    expect(view.container.querySelector('[aria-invalid]')).toBeNull();
    await waitFor(() => expect(document.title).toBe(expectedTitle('Change your password')));
    // Opening the form sends nothing.
    expect(requestsAfterSignIn()).toEqual([]);
  });
});

describe('AC-35.1: a change the API accepts ends the session', () => {
  // AC-35.1, AC-04.1, architecture 15: POST /auth/change-password with the two passwords (not the second entry),
  // carrying the session's token; on 204 the session ends to /sign-in?ended=password-changed, whose screen says
  // "Password changed. Sign in with your new password."
  it('sends the change, then opens the sign-in screen with the password-changed message', async () => {
    await openChangePassword();
    fetchStub.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await fillAndSend('Old-pass1', 'New-pass2', 'New-pass2');

    await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/sign-in?ended=password-changed'));
    const [address, init] = requestsAfterSignIn()[0] ?? [];
    expect(address).toBe('/api/v1/auth/change-password');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"currentPassword":"Old-pass1","newPassword":"New-pass2"}');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token-123');
    expect(requestsAfterSignIn()).toHaveLength(1);
    // Architecture 15: the page is blanked before the sign-in screen loads.
    expect(screen.queryByRole('main')).toBeNull();
    expect(loadPage).toHaveBeenCalledOnce();

    // The address the session end loads shows the message (design 16.1, 18.1). It is a new document, so the session
    // module starts again with no one signed in, as src/main.tsx starts it.
    cleanup();
    const stopNewDocument = startSession({ loadPage });
    try {
      openAt('/sign-in?ended=password-changed');
      await screen.findByRole('heading', { level: 1, name: 'Sign in' });
      expect(screen.getByRole('status').textContent).toBe('iPassword changed. Sign in with your new password.');
    } finally {
      stopNewDocument();
    }
  });
});

describe('AC-35.2 and design 16.2: checks on screen', () => {
  // AC-35.2: different new entries show "The new passwords do not match." under "New password again" and in the
  // message area, without "Nothing was changed."; nothing is sent; focus on the message area; the input stays
  // (decision #262 a: nothing was sent, so it is not a refusal).
  it('shows "The new passwords do not match." and sends nothing', async () => {
    const view = await openChangePassword();

    await fillAndSend('Old-pass1', 'New-pass2', 'New-pass3');

    expect(requestsAfterSignIn()).toEqual([]);
    expect(areaLines(view)).toEqual(['The new passwords do not match.']);
    expect(againField().getAttribute('aria-invalid')).toBe('true');
    expect(errorOf(againField())).toBe('The new passwords do not match.');
    expect(newField().getAttribute('aria-invalid')).toBeNull();
    const values = [currentField().value, newField().value, againField().value];
    expect(values).toEqual(['Old-pass1', 'New-pass2', 'New-pass3']);
    await waitFor(() => expect(document.activeElement).toBe(errorArea(view)));
  });

  // Design 16.2, 12.4: empty fields get the API's own sentences, in the form's order, under their fields; nothing sent.
  it('shows "Current password is required." and "New password is required." for empty fields', async () => {
    const view = await openChangePassword();

    await userEvent.setup().click(changeButton());

    expect(requestsAfterSignIn()).toEqual([]);
    expect(areaLines(view)).toEqual(['Current password is required.', 'New password is required.']);
    expect(errorOf(currentField())).toBe('Current password is required.');
    expect(errorOf(newField())).toBe('New password is required.');
    // With no new password there is nothing to match yet (decision #298).
    expect(againField().getAttribute('aria-invalid')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(errorArea(view)));
  });

  // AC-35.2, design 16.2: a new password with the second entry left empty does not match.
  it('treats an empty second entry as not matching', async () => {
    const view = await openChangePassword();

    await fillAndSend('Old-pass1', 'New-pass2', '');

    expect(requestsAfterSignIn()).toEqual([]);
    expect(areaLines(view)).toEqual(['The new passwords do not match.']);
  });
});

describe('AC-35.3: refusals empty all three fields', () => {
  // AC-35.3, AC-04.2, design 16.2: a wrong current password shows "Current password is incorrect." next to the current
  // password field, after "Nothing was changed."; all three fields are emptied; focus moves to the message area.
  it('shows "Current password is incorrect." under Current password', async () => {
    const view = await openChangePassword();
    fetchStub.mockResolvedValueOnce(wrongCurrentPassword());

    await fillAndSend('Wrong-pass1', 'New-pass2', 'New-pass2');

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', currentPasswordIncorrect]));
    expect(currentField().getAttribute('aria-invalid')).toBe('true');
    expect(errorOf(currentField())).toBe(currentPasswordIncorrect);
    expect(newField().getAttribute('aria-invalid')).toBeNull();
    expectFieldsEmptied();
    // The answer arrives from a resolved fetch, so React runs the focus effect in a later task (decision #286).
    await waitFor(() => expect(document.activeElement).toBe(errorArea(view)));
    expect(loadPage).not.toHaveBeenCalled();
    // F-4 is for successes only: nothing is shown as saved (F-1).
    expect(screen.queryByRole('button', { name: closeMessageText })).toBeNull();
  });

  // AC-35.3, AC-04.1: a new password that fails the policy shows the policy message next to New password, which keeps
  // its hint after the message.
  it('shows the policy message under New password', async () => {
    const view = await openChangePassword();
    fetchStub.mockResolvedValueOnce(refusal(400, 'weak-password', weakPassword, { newPassword: [weakPassword] }));

    await fillAndSend('Old-pass1', 'weakpass', 'weakpass');

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', weakPassword]));
    expect(newField().getAttribute('aria-invalid')).toBe('true');
    expect(newField().getAttribute('aria-describedby')).toBe('newPassword-error newPassword-hint');
    expect(errorOf(newField())).toBe(weakPassword);
    expect(currentField().getAttribute('aria-invalid')).toBeNull();
    expectFieldsEmptied();
  });

  // AC-35.3, AC-01.4, decision #71: a locked account shows the lock-out message in the message area only.
  it('shows "Account temporarily locked. Try again later." in the message area', async () => {
    const view = await openChangePassword();
    fetchStub.mockResolvedValueOnce(refusal(401, 'account-locked', accountLocked));

    await fillAndSend('Old-pass1', 'New-pass2', 'New-pass2');

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', accountLocked]));
    expect(view.container.querySelector('[aria-invalid]')).toBeNull();
    expectFieldsEmptied();
    // Design 12.3: a 401 that is not `not-authenticated` is a refusal in the form, not the end of the session.
    expect(loadPage).not.toHaveBeenCalled();
    expect(currentAddress()).toBe('/change-password');
  });

  // F-2, row 84: no answer shows the F-2 sentence, without "Nothing was changed." (it is not known), and the password
  // fields do not keep their text.
  it('shows the F-2 message when the API does not answer', async () => {
    const view = await openChangePassword();
    fetchStub.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await fillAndSend('Old-pass1', 'New-pass2', 'New-pass2');

    await waitFor(() => expect(areaLines(view)).toEqual([noAnswerText]));
    expectFieldsEmptied();
  });

  // Design 12.4: an answer with no ProblemDetails body shows the status sentence.
  it('shows the no-message sentence for an answer without a message', async () => {
    const view = await openChangePassword();
    fetchStub.mockResolvedValueOnce(new Response(null, { status: 500 }));

    await fillAndSend('Old-pass1', 'New-pass2', 'New-pass2');

    await waitFor(() =>
      expect(areaLines(view)).toEqual(['The API answered with status 500 and no message. Try again.']),
    );
  });

  // AC-34.6, design 12.3: a 401 not-authenticated (the session ended elsewhere) ends this session too, back to this
  // screen after signing in; the form shows nothing.
  it('ends the session on 401 not-authenticated', async () => {
    const view = await openChangePassword();
    fetchStub.mockResolvedValueOnce(
      refusal(401, 'not-authenticated', 'Your sign-in is missing or has expired. Sign in again.'),
    );

    await fillAndSend('Old-pass1', 'New-pass2', 'New-pass2');

    await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/sign-in?ended=expired&return=/change-password'));
    expect(errorArea(view)).toBeNull();
  });
});

describe('F-3: one click, one request', () => {
  // F-3, design 12.4: a double click and a double Enter send one change; while it runs the button is aria-disabled
  // with the spinner and its unchanged label; after the answer it is usable again.
  it('sends one request for a double click and a double Enter', async () => {
    const view = await openChangePassword();
    let release: (response: Response) => void = () => {};
    fetchStub.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    const user = userEvent.setup();
    await user.type(currentField(), 'Old-pass1');
    await user.type(newField(), 'New-pass2');
    await user.type(againField(), 'New-pass2');

    await user.dblClick(changeButton());
    await user.type(againField(), '{Enter}{Enter}');

    expect(requestsAfterSignIn()).toHaveLength(1);
    expect(changeButton().getAttribute('aria-disabled')).toBe('true');
    expect(changeButton().querySelector('.spin')).toBeTruthy();
    expect(changeButton().textContent).toBe('Change password');

    release(wrongCurrentPassword());
    await waitFor(() => expect(errorArea(view)).toBeTruthy());
    expect(changeButton().getAttribute('aria-disabled')).toBeNull();
    expect(changeButton().querySelector('.spin')).toBeNull();
  });

  // F-3: "pressing Enter twice sends one request", literally: an idle, filled form, nothing pressed before, then two
  // Enter presses in a field.
  it('sends one request for two Enter presses on an idle form', async () => {
    const view = await openChangePassword();
    let release: (response: Response) => void = () => {};
    fetchStub.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    const user = userEvent.setup();
    await user.type(currentField(), 'Old-pass1');
    await user.type(newField(), 'New-pass2');
    await user.type(againField(), 'New-pass2');
    expect(requestsAfterSignIn()).toEqual([]);

    await user.keyboard('{Enter}{Enter}');

    expect(document.activeElement).toBe(againField());
    expect(requestsAfterSignIn()).toHaveLength(1);
    expect(changeButton().getAttribute('aria-disabled')).toBe('true');

    release(wrongCurrentPassword());
    await waitFor(() => expect(errorArea(view)).toBeTruthy());
    expect(requestsAfterSignIn()).toHaveLength(1);
  });
});
