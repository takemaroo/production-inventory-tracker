import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { countRefreshMs } from '../../app/notificationCount';
import { answer, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';
import { standInForModalDialogs } from '../../components/dialogTestSupport';
import { idleSignOutAfterMs, idleWarningAfterMs } from '../../session/idle';
import type { Role } from '../../session/session';

// Component tests of the Manager's unread count in the header and the menu (AC-49.3, AC-49.5; design 13, 12.3; the
// provider in src/app/notificationCount.tsx). The whole front end is drawn (router, frame, session, idle watcher, the
// real request function); the API is a stubbed fetch, never a real network.
//
// **Fake timers.** As in src/session/idle.test.tsx, Vitest replaces the clock (`Date`) and `setInterval` with stand-ins
// the test moves by hand: `vi.advanceTimersByTime(ms)` moves the clock and runs every interval that falls due on the
// way, so 60 seconds or 15 minutes pass in a moment. `setTimeout` stays real, because React and Testing Library use it
// to finish their own work.
const stubs = stubApiForEachTest();
const { fetchStub, loadPage } = stubs;
// The idle warning is a modal <dialog>, which the simulated page cannot open by itself (src/components/dialogTestSupport.ts).
standInForModalDialogs();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Design 13: the one count request, `GET /notifications?unreadOnly=true&pageSize=1` (page 1 is always sent). */
const countAddress = '/api/v1/notifications?unreadOnly=true&page=1&pageSize=1';

/** An empty page, the answer to every other read (Stock, Units), so each screen settles without a message. */
const emptyPage = { items: [], page: 1, pageSize: 50, totalCount: 0 };

/**
 * What the stubbed API answers to the count request: a number is the unread count; a function answers each request
 * itself (a failure, say). Changed by a test while the page is open, as another user's new notification would.
 */
let countAnswer: number | (() => Promise<Response>) = 0;

function answerApi() {
  fetchStub.mockImplementation(async (input) => {
    if (String(input) === countAddress) {
      return typeof countAnswer === 'number'
        ? answer(200, { items: [], page: 1, pageSize: 1, totalCount: countAnswer })
        : countAnswer();
    }
    return answer(200, emptyPage);
  });
}

/** How many requests went to `/notifications` (any of them) since the sign-in. */
function notificationRequests(): number {
  return fetchStub.mock.calls.filter(([input]) => String(input).startsWith('/api/v1/notifications')).length;
}

/** Signs in with `roles` and opens Stock (AC-34.2) with the frame drawn and the first answers in. */
async function openStock(roles: readonly Role[]) {
  await signInAs(stubs, roles);
  answerApi();
  const view = openAt('/stock');
  await screen.findByRole('heading', { level: 1, name: 'Stock' });
  await settle();
  return view;
}

/** Lets the answers already on their way arrive and React draw them. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

/** Lets the clock run on by `ms`, running every interval that falls due, then lets the answers arrive. */
async function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
  await settle();
}

const banner = () => screen.getByRole('banner');
const menu = () => screen.getByRole('navigation', { name: 'Main menu' });

/** The Notifications link's words in the header and in the menu (design 13: the same in both). */
function linkTexts(): [string | null, string | null] {
  const inHeader = within(banner()).queryByRole('link', { name: /^Notifications/ });
  const inMenu = within(menu()).queryByRole('link', { name: /^Notifications/ });
  return [inHeader?.textContent ?? null, inMenu?.textContent ?? null];
}

beforeEach(() => {
  countAnswer = 0;
});

describe('AC-49.3: the Manager\'s count in the header and the menu', () => {
  // AC-49.3, design 13: "Notifications (3)" with the number of unread notifications, read with the one count request.
  it('shows "Notifications (3)" in the header and the menu, from the count request', async () => {
    countAnswer = 3;
    await openStock(['Manager']);

    expect(linkTexts()).toEqual(['Notifications (3)', 'Notifications (3)']);
    const addresses = new Set(fetchStub.mock.calls.map(([input]) => String(input)).filter((a) => a.includes('/notifications')));
    expect(addresses).toEqual(new Set([countAddress]));
    expect(within(banner()).getByRole('link', { name: 'Notifications (3)' }).getAttribute('href')).toBe('/notifications');
  });

  // AC-49.3: "or 'Notifications' when there are none".
  it('shows "Notifications" when none are unread', async () => {
    countAnswer = 0;
    await openStock(['Manager']);

    expect(linkTexts()).toEqual(['Notifications', 'Notifications']);
  });

  // AC-49.3: a user with several roles, one of them Manager, gets the count.
  it('counts for a Manager who has other roles too', async () => {
    countAnswer = 2;
    await openStock(['Production', 'Manager', 'Seller']);

    expect(linkTexts()).toEqual(['Notifications (2)', 'Notifications (2)']);
  });

  // Design 13, 19: the count is not a live region, so a screen reader is not interrupted every minute.
  it('is not a live region', async () => {
    countAnswer = 3;
    await openStock(['Manager']);

    const link = within(banner()).getByRole('link', { name: 'Notifications (3)' });
    expect(link.closest('[role="status"], [aria-live]')).toBeNull();
  });
});

describe('AC-49.3: no count control and no count request for other roles', () => {
  // AC-49.3: "Users without the Manager role see no notification control." Nor is anything requested for them: not
  // when the frame appears, not when another screen opens, not after the 60 seconds.
  it.each([
    [['Warehouse']],
    [['Production']],
    [['Seller']],
    [['Warehouse', 'Production', 'Seller']],
  ] as const)('%j: no Notifications link and no request', async (roles) => {
    countAnswer = 3;
    await openStock(roles);

    await userEvent.setup().click(within(menu()).getByRole('link', { name: 'Units' }));
    await screen.findByRole('heading', { level: 1, name: 'Units' });
    await wait(3 * countRefreshMs);

    expect(linkTexts()).toEqual([null, null]);
    expect(notificationRequests()).toBe(0);
  });
});

describe('AC-49.5: when the count is read', () => {
  // AC-49.5: "The count is refreshed whenever the Manager opens a screen."
  it('reads it again on every screen opened', async () => {
    countAnswer = 3;
    await openStock(['Manager']);
    const before = notificationRequests();

    countAnswer = 4;
    await userEvent.setup().click(within(menu()).getByRole('link', { name: 'Units' }));
    await screen.findByRole('heading', { level: 1, name: 'Units' });
    await settle();

    expect(notificationRequests()).toBeGreaterThan(before);
    expect(linkTexts()).toEqual(['Notifications (4)', 'Notifications (4)']);
  });

  // AC-49.5: "and every 60 seconds while signed in. A notification created by another user appears in the count within
  // 60 seconds without any action."
  it('reads it every 60 seconds, so a new notification shows within 60 seconds without any action', async () => {
    countAnswer = 3;
    await openStock(['Manager']);
    const before = notificationRequests();

    countAnswer = 4;
    await wait(countRefreshMs - 1);
    expect(notificationRequests()).toBe(before);
    expect(linkTexts()).toEqual(['Notifications (3)', 'Notifications (3)']);

    await wait(1);
    expect(notificationRequests()).toBe(before + 1);
    expect(linkTexts()).toEqual(['Notifications (4)', 'Notifications (4)']);

    await wait(countRefreshMs);
    expect(notificationRequests()).toBe(before + 2);
  });

  // AC-49.5, AC-34.7, design 12.3: "This refresh does not count as activity." With nobody touching the page, the
  // 15-minute idle sign-out still happens while the count is read every 60 seconds.
  it('never counts as activity: the 15-minute idle sign-out still happens while it polls', async () => {
    countAnswer = 3;
    await openStock(['Manager']);
    const before = notificationRequests();

    await wait(idleWarningAfterMs);
    expect(screen.queryByRole('alertdialog')).not.toBeNull();
    await wait(idleSignOutAfterMs - idleWarningAfterMs - 1);
    expect(loadPage).not.toHaveBeenCalled();
    // One read a minute ran all along: 14 of them in the 15 minutes so far, none of which put the time off.
    expect(notificationRequests() - before).toBe(14);

    await wait(1);

    expect(loadPage).toHaveBeenCalledExactlyOnceWith('/sign-in?ended=idle');
  });
});

describe('AC-49.5: only the newest count is shown', () => {
  // AC-49.5, design 13: reads can overlap (a slow 60-second read, then a screen opened). Answers may come back in any
  // order, so the provider numbers each read and shows only the newest one's answer: an older, staler count arriving
  // late must not overwrite the fresher one. (Proven to fail with that check in notificationCount.tsx taken out.)
  it('drops an older answer that arrives after a newer one', async () => {
    countAnswer = 1;
    await openStock(['Manager']);

    // The next count read (the 60-second one) is held until the test lets it answer; the read after it answers 2.
    let release: (response: Response) => void = () => {};
    const held = new Promise<Response>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    countAnswer = () => {
      reads += 1;
      return reads === 1 ? held : Promise.resolve(answer(200, { items: [], page: 1, pageSize: 1, totalCount: 2 }));
    };

    await wait(countRefreshMs);
    expect(reads).toBe(1);
    await userEvent.setup().click(within(menu()).getByRole('link', { name: 'Units' }));
    await screen.findByRole('heading', { level: 1, name: 'Units' });
    await settle();
    expect(reads).toBe(2);
    expect(linkTexts()).toEqual(['Notifications (2)', 'Notifications (2)']);

    // The older read now answers 3: too late, it is not the newest.
    await act(async () => {
      release(answer(200, { items: [], page: 1, pageSize: 1, totalCount: 3 }));
      await held;
    });
    await settle();

    expect(linkTexts()).toEqual(['Notifications (2)', 'Notifications (2)']);
  });
});

describe('Design 12.3, 13: a failed count read and a 401', () => {
  // Design 13: "A failed refresh keeps the last count and shows nothing." An API error and no answer at all.
  it.each([
    ['an API error', () => Promise.resolve(answer(500, { status: 500, code: 'unexpected', detail: 'An unexpected error occurred.' }))],
    ['no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const)('keeps the last count and shows nothing after %s', async (_name, failure) => {
    countAnswer = 3;
    await openStock(['Manager']);

    countAnswer = failure;
    await wait(countRefreshMs);

    expect(linkTexts()).toEqual(['Notifications (3)', 'Notifications (3)']);
    expect(document.querySelector('.msg--error')).toBeNull();
    expect(screen.queryByText(/An unexpected error occurred|Cannot reach the API/)).toBeNull();
    expect(loadPage).not.toHaveBeenCalled();
  });

  // Design 13: a failed first read leaves the count unknown, shown as "Notifications"; the screen still works.
  it('shows "Notifications" when the first read fails', async () => {
    countAnswer = () => Promise.resolve(answer(502, ''));
    await openStock(['Manager']);

    expect(linkTexts()).toEqual(['Notifications', 'Notifications']);
    expect(document.querySelector('.msg--error')).toBeNull();
  });

  // Design 12.3: "This includes a 401 on the notification refresh." The session ends and the sign-in screen opens with
  // a return to the screen that was open.
  it('ends the session on a 401 not-authenticated', async () => {
    countAnswer = 3;
    await openStock(['Manager']);

    countAnswer = () =>
      Promise.resolve(answer(401, { status: 401, code: 'not-authenticated', detail: 'Your sign-in is missing or has expired. Sign in again.' }));
    await wait(countRefreshMs);

    expect(loadPage).toHaveBeenCalledExactlyOnceWith('/sign-in?ended=expired&return=/stock');
  });
});

describe('No timer leak: the polling stops with the frame', () => {
  // The interval is cleared when the frame leaves the page, so nothing is requested afterwards.
  it('stops when the page is unmounted', async () => {
    const view = await openStock(['Manager']);
    const before = notificationRequests();

    view.unmount();
    await wait(5 * countRefreshMs);

    expect(notificationRequests()).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  // AC-34.4: Sign out ends the session; the frame, and the polling with it, leave the page at once.
  it('stops on sign-out', async () => {
    await openStock(['Manager']);
    const before = notificationRequests();

    await userEvent.setup().click(within(banner()).getByRole('button', { name: 'Sign out' }));
    await wait(5 * countRefreshMs);

    expect(loadPage).toHaveBeenCalledExactlyOnceWith('/sign-in');
    expect(notificationRequests()).toBe(before);
  });
});
