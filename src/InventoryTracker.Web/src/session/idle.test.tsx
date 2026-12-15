import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiRequest } from '../api/http';
import { idleWarningLine, idleWarningTitle, staySignedInText } from '../app/IdleWarning';
import { answer, currentAddress, openAt, signInAs, stubApiForEachTest } from '../app/testSupport';
import { Dialog } from '../components/Dialog';
import { standInForModalDialogs, topLayer } from '../components/dialogTestSupport';
import { activityEvents, idleSignOutAfterMs, idleWarningAfterMs } from './idle';
import { startSession } from './session';

// The idle warning and the idle sign-out (T-046; AC-34.7, AC-34.7a; design 12.3, 19; decisions #200, #215 to #219),
// drawn through the whole App: the real router, frame, session module and request function, with fetch stubbed.
//
// **Fake timers.** Vitest can replace the clock (`Date`) and `setInterval` with stand-ins the test moves by hand:
// `vi.advanceTimersByTime(ms)` moves the clock forward and runs every interval that falls due on the way, in order, so
// 14 minutes pass in a moment. `vi.setSystemTime(time)` moves the clock alone, running nothing, which is what a
// sleeping computer or a background tab looks like to the page. `setTimeout` stays real: React and Testing Library
// use it to finish their own work.
const stubs = stubApiForEachTest();
standInForModalDialogs();

const minute = 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Signs in as a Manager and opens Stock, the screen after sign-in (AC-34.2), with the frame drawn. */
async function openStock() {
  await signInAs(stubs, ['Manager']);
  stubs.fetchStub.mockImplementation(async () => answer(200, { items: [], page: 1, pageSize: 50, totalCount: 0 }));
  const view = openAt('/stock');
  await screen.findByRole('heading', { level: 1, name: 'Stock' });
  return view;
}

/** How many requests were sent that are not the frame's 60-second unread count read (AC-49.5, T-059). */
function requestsOtherThanTheCount(): number {
  return stubs.fetchStub.mock.calls.filter(
    ([input]) => String(input) !== '/api/v1/notifications?unreadOnly=true&page=1&pageSize=1',
  ).length;
}

/** Lets the clock run on, as if no one touched the page. */
function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function warning(): HTMLElement | null {
  return screen.queryByRole('alertdialog', { name: idleWarningTitle });
}

/** Waits for the next task: what runs after the current event has finished its way through the page. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Activity of one kind (design 12.3), on whatever element the event reaches, then lets the page finish: the warning
 * closes one task later (src/session/idle.ts), and a closed dialog gives focus back once React is done.
 */
async function activity(name: (typeof activityEvents)[number], target: EventTarget = document.body) {
  await act(async () => {
    target.dispatchEvent(new Event(name, { bubbles: true }));
    await nextTask();
  });
}

/** Lets the dialog give focus back (it does so once React has finished its change, in a microtask). */
async function settle(): Promise<void> {
  await act(async () => {});
}

describe('AC-34.7a: the warning after 14 minutes without activity', () => {
  // AC-34.7a, design 12.3, 18.1, 19: the title, the line and one button, "Stay signed in", in a modal alertdialog
  // labelled by its title and described by its line, with focus on the button. Not before 14 minutes.
  it('opens at 14 minutes, with its text, role and focus', async () => {
    await openStock();

    wait(idleWarningAfterMs - 1);
    expect(warning()).toBeNull();
    wait(1);

    const dialog = warning();
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(dialog?.getAttribute('aria-describedby') ?? '')?.textContent).toBe(idleWarningLine);
    expect(dialog?.querySelector('h2')?.textContent).toBe("You'll be signed out in 1 minute.");
    expect(idleWarningLine).toBe(
      'No one has used this screen for 14 minutes. Anything typed and not yet saved is lost when you are signed out.',
    );
    const buttons = within(dialog as HTMLElement).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Stay signed in']);
    expect(document.activeElement).toBe(buttons[0]);
    expect(topLayer).toEqual([dialog]);
    expect(stubs.loadPage).not.toHaveBeenCalled();
  });

  // AC-34.7a: "any input closes the warning and restarts the 15 minutes." Each activity type of design 12.3.
  it.each(activityEvents)('%s closes it and restarts the time', async (name) => {
    await openStock();
    wait(idleWarningAfterMs);
    expect(warning()).not.toBeNull();

    await activity(name, screen.getByRole('button', { name: staySignedInText }));

    expect(warning()).toBeNull();
    // The 15 minutes start again from the activity: no warning for another 14 minutes, then the warning again.
    wait(idleWarningAfterMs - 1);
    expect(warning()).toBeNull();
    expect(stubs.loadPage).not.toHaveBeenCalled();
    wait(1);
    expect(warning()).not.toBeNull();
  });

  /** A mouse press or click dispatched on an element, as the browser sends it; returns the event to inspect. */
  function press(type: 'mousedown' | 'click', target: Element): MouseEvent {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  }

  // Decision #310 (T-046 review): a pointer or touch that closes the warning is the start of a press whose mouse press
  // and click arrive after the warning is gone, on whatever is behind it. Those two are swallowed, once: nothing
  // behind runs (Refresh sends no request), and the next click is the user's own again.
  it.each(['pointerdown', 'pointermove', 'touchstart'] as const)(
    'after %s closes it, the mouse press and click that follow never reach the page behind',
    async (name) => {
      await openStock();
      wait(idleWarningAfterMs);
      await activity(name, screen.getByRole('button', { name: staySignedInText }));
      expect(warning()).toBeNull();
      const refresh = screen.getByRole('button', { name: 'Refresh' });
      const requestsBefore = stubs.fetchStub.mock.calls.length;

      expect(press('mousedown', refresh).defaultPrevented).toBe(true);
      expect(press('click', refresh).defaultPrevented).toBe(true);
      expect(stubs.fetchStub.mock.calls.length).toBe(requestsBefore);

      expect(press('click', refresh).defaultPrevented).toBe(false);
    },
  );

  // Decision #310: a key closes it with no press to follow (Enter clicks the button while the warning is still there),
  // so nothing is swallowed afterwards.
  it('after a key closes it, the next click is not swallowed', async () => {
    await openStock();
    wait(idleWarningAfterMs);
    await activity('keydown', screen.getByRole('button', { name: staySignedInText }));

    expect(press('click', screen.getByRole('button', { name: 'Refresh' })).defaultPrevented).toBe(false);
  });

  // Decision #310: the guard goes with the frame; a page that is left swallows nothing more.
  it('stops swallowing when the frame is removed', async () => {
    const view = await openStock();
    wait(idleWarningAfterMs);
    await activity('pointerdown', screen.getByRole('button', { name: staySignedInText }));

    view.unmount();

    expect(press('click', document.body).defaultPrevented).toBe(false);
  });

  // AC-34.7a: the button closes it and restarts the time; no request is sent (design 12.3). Only the button's click,
  // as a screen reader's "activate" sends it, with no key or pointer event before it.
  //
  // The frame reads a Manager's unread count every 60 seconds (AC-49.5, T-059) whatever happens, so over these 28
  // minutes those reads are the only requests allowed. The press itself sends nothing at all, the count included.
  it('"Stay signed in" closes it, restarts the time and sends nothing', async () => {
    await openStock();
    const otherRequestsBefore = requestsOtherThanTheCount();
    wait(idleWarningAfterMs);
    const requestsAtTheWarning = stubs.fetchStub.mock.calls.length;

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: staySignedInText }));
    });

    expect(warning()).toBeNull();
    expect(stubs.fetchStub.mock.calls.length).toBe(requestsAtTheWarning);
    wait(idleWarningAfterMs - 1);
    expect(warning()).toBeNull();
    expect(requestsOtherThanTheCount()).toBe(otherRequestsBefore);
  });

  // AC-34.7a, design 12.3: activity before 14 minutes restarts the time too, so the warning comes 14 minutes after it.
  it('comes 14 minutes after the last activity', async () => {
    await openStock();
    wait(10 * minute);
    await activity('pointermove');

    wait(idleWarningAfterMs - 1);
    expect(warning()).toBeNull();
    wait(1);
    expect(warning()).not.toBeNull();
  });

  // AC-49.5: "This refresh does not count as activity for AC-34.7." The notification refresh (T-059) is a request made
  // by a timer, with no input; any such request, answered, leaves the time running.
  it('is not put off by the notification refresh or any other request', async () => {
    await openStock();
    wait(10 * minute);

    await act(async () => {
      await apiRequest('GET', '/notifications', { query: { unreadOnly: true, pageSize: 1 } });
    });
    wait(4 * minute);

    expect(warning()).not.toBeNull();
  });

  // Design 12.3, 19: closing it returns focus to the element that had it before it opened.
  it('gives focus back to where it was when it closes', async () => {
    await openStock();
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    refresh.focus();
    wait(idleWarningAfterMs);
    expect(document.activeElement).not.toBe(refresh);

    await activity('keydown', screen.getByRole('button', { name: staySignedInText }));

    expect(document.activeElement).toBe(refresh);
  });
});

describe('AC-34.7: the sign-out after 15 minutes without activity', () => {
  // AC-34.7, design 12.3: an ignored warning closes at 15 minutes and the session ends as every end does, at
  // /sign-in?ended=idle. Decision #200: after signing in again, Stock opens (the next person is often someone else).
  it('signs out at 15 minutes to ended=idle, and opens Stock after signing in again', async () => {
    const view = await openStock();
    wait(idleWarningAfterMs);
    expect(warning()).not.toBeNull();

    wait(idleSignOutAfterMs - idleWarningAfterMs - 1);
    expect(stubs.loadPage).not.toHaveBeenCalled();
    wait(1);

    expect(stubs.loadPage).toHaveBeenCalledTimes(1);
    expect(stubs.loadPage).toHaveBeenCalledWith('/sign-in?ended=idle');
    // The page is blank: the warning, the frame and the screen are gone, and nothing keeps running.
    expect(view.container.innerHTML).toBe('');
    expect(topLayer).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);

    // The sign-in screen as the new document loads it: a fresh session module at that address.
    view.unmount();
    const stopAgain = startSession({ loadPage: stubs.loadPage });
    try {
      openAt('/sign-in?ended=idle');
      expect((await screen.findByRole('status')).textContent).toBe(
        'iYou were signed out after 15 minutes without activity.',
      );
      stubs.fetchStub.mockImplementation(async (input) =>
        String(input).includes('/auth/sign-in')
          ? answer(200, {
              accessToken: 'token-456',
              tokenType: 'Bearer',
              expiresAt: '2026-11-28T22:05:00Z',
              email: 'jorge.ibarra@example.com',
              roles: ['Warehouse'],
            })
          : answer(200, { items: [], page: 1, pageSize: 50, totalCount: 0 }),
      );
      const user = userEvent.setup();
      await user.type(screen.getByLabelText('Email'), 'jorge.ibarra@example.com');
      await user.type(screen.getByLabelText('Password'), 'Sample-pass1');
      await user.click(screen.getByRole('button', { name: 'Sign in' }));

      await screen.findByRole('heading', { level: 1, name: 'Stock' });
      expect(currentAddress()).toBe('/stock');
    } finally {
      cleanup();
      stopAgain();
    }
  });
});

describe('decision #216: a background tab or a sleeping computer is judged by the clock', () => {
  // Decision #216, design 12.3: when the page becomes visible again between 14 and 15 minutes, the warning opens for
  // the time that is left. The clock moved on with no timer running, as in a background tab.
  it('shows the warning after a gap of 14.5 minutes, on visibilitychange', async () => {
    await openStock();

    act(() => {
      vi.setSystemTime(Date.now() + 14.5 * minute);
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(warning()).not.toBeNull();
    expect(stubs.loadPage).not.toHaveBeenCalled();
    // Half a minute is left, by the clock.
    wait(30 * 1000);
    expect(stubs.loadPage).toHaveBeenCalledWith('/sign-in?ended=idle');
  });

  // Decision #216: at 15 minutes or later the sign-out happens at once and no warning is shown.
  it.each([15, 60])('signs out at once with no warning after a gap of %i minutes', async (gap) => {
    await openStock();
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');

    act(() => {
      vi.setSystemTime(Date.now() + gap * minute);
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(stubs.loadPage).toHaveBeenCalledWith('/sign-in?ended=idle');
    expect(showModal).not.toHaveBeenCalled();
  });
});

describe('decision #217: above everything, and nothing behind it changes', () => {
  /** A confirmation dialog with a field, open on the page, as a screen's F-5 dialog would be. */
  function ReasonDialog() {
    const [reason, setReason] = useState('');
    return (
      <Dialog title="Cancel order #12 for 500 kg of Cheese?" description="This cannot be undone."
        confirmLabel="Cancel order" destructive onConfirm={() => {}} onGoBack={() => {}}>
        <label htmlFor="reason">Reason</label>
        <input id="reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Dialog>
    );
  }

  // Decision #217, design 12.3: the warning opens above an open dialog (opened after it, so the browser stacks it on
  // top), and the dialog stays open with what was typed, before and after the warning.
  it('opens above an open dialog, which keeps its input', async () => {
    await openStock();
    // No screen opens a dialog yet (T-048 on), so one is drawn beside the app, in its own React root.
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    try {
      act(() => {
        root.render(<ReasonDialog />);
      });
      const reasonDialog = screen.getByRole('dialog', { name: 'Cancel order #12 for 500 kg of Cheese?' });
      await userEvent.setup().type(screen.getByLabelText('Reason'), 'Wrong item');

      wait(idleWarningAfterMs);

      expect(topLayer).toEqual([reasonDialog, warning()]);
      expect((screen.getByLabelText('Reason') as HTMLInputElement).value).toBe('Wrong item');

      await activity('keydown', screen.getByRole('button', { name: staySignedInText }));

      expect(warning()).toBeNull();
      expect(topLayer).toEqual([reasonDialog]);
      expect((screen.getByLabelText('Reason') as HTMLInputElement).value).toBe('Wrong item');
      expect(document.activeElement).toBe(screen.getByLabelText('Reason'));
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  // Decision #217, design 12.3, 13: above the open menu panel. Escape is activity: it closes the warning, and only the
  // warning; the panel behind stays open (the dialog marks the key as handled for the menu).
  it('opens above the open menu panel, and Escape closes the warning but not the panel', async () => {
    await openStock();
    const menuButton = within(screen.getByRole('banner')).getByRole('button', { name: 'Menu' });
    await userEvent.setup().click(menuButton);
    const menu = screen.getByRole('navigation', { name: 'Main menu' });
    expect(menu.classList.contains('is-open')).toBe(true);

    wait(idleWarningAfterMs);
    expect(warning()).not.toBeNull();
    // The warning is not inside an element that is inert behind the panel (an inert ancestor would make it inert).
    expect(warning()?.closest('[inert]')).toBeNull();

    // A real browser runs pending microtasks between two listeners of one event, and React draws in one of them; a
    // simulated event (dispatchEvent) does not. This capture listener on the window, added after the frame's, so run
    // just after the idle listener, makes React draw at that moment, as Edge does. Without it this test passed while
    // the menu panel closed in Edge (the warning was gone before the Escape reached it).
    const drawNowAsTheBrowserDoes = () => {
      flushSync(() => {});
    };
    window.addEventListener('keydown', drawNowAsTheBrowserDoes, true);
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: staySignedInText }), { key: 'Escape' });
    } finally {
      window.removeEventListener('keydown', drawNowAsTheBrowserDoes, true);
    }
    await act(nextTask);
    await settle();

    expect(warning()).toBeNull();
    expect(menu.classList.contains('is-open')).toBe(true);
    expect(document.activeElement).toBe(within(menu).getByRole('button', { name: 'Close menu' }));
  });
});

describe('design 12.3: nothing runs on the sign-in screen', () => {
  // Design 12.3: "The warning never shows on the sign-in screen, where there is no session." No timer even runs.
  it('shows no warning and signs nothing out on the sign-in screen', async () => {
    openAt('/sign-in');
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });

    expect(vi.getTimerCount()).toBe(0);
    wait(idleSignOutAfterMs * 2);

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(stubs.loadPage).not.toHaveBeenCalled();
  });
});
