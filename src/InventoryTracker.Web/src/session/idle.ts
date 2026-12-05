/**
 * The idle sign-out and its warning (US-34: AC-34.7, AC-34.7a; architecture 15; design 12.3; decisions #200, #215 to
 * #219, #239). Staff share one computer, so a session nobody uses ends after 15 minutes (Q106), and one minute before
 * that a warning lets the person still there stay signed in (Q110, WCAG 2.2.1).
 *
 * **Activity** is a key, a pointer pressed or moved, the wheel, or a touch, anywhere in the page. Nothing else counts:
 * the notification refresh (AC-49.5) and every other request are not input, so they never keep a session alive.
 *
 * **Timers versus the clock.** A timer (`setTimeout`, `setInterval`) asks the browser to run code after a delay, but
 * the browser does not promise when: it slows timers down in a background tab (to once a minute or less), and while
 * the computer sleeps no timer runs at all. A 15-minute timer could therefore fire an hour late and leave a shared
 * computer signed in. So no timer measures the 15 minutes. The time of the last activity is kept (`Date.now()`, the
 * computer's clock, which keeps going during sleep), and a check compares the clock with it: every second, and at
 * once when the tab becomes visible again (`visibilitychange`). A tab woken after 20 minutes is judged on that first
 * check: it signs out at once, with no warning (decision #216).
 *
 * **`visibilitychange`** is the event the browser fires on `document` when the page is hidden (another tab chosen,
 * the window minimised, the screen locked) or shown again; `document.visibilityState` then says which.
 *
 * It runs only while the page frame is drawn (src/app/IdleWarning.tsx is part of it), and the frame is drawn only
 * with a session, so nothing runs on the sign-in screen (design 12.3).
 */
import { useEffect, useRef, useState } from 'react';
import { endSession } from './session';

/** AC-34.7a: the warning opens after 14 minutes without activity. */
export const idleWarningAfterMs = 14 * 60 * 1000;

/** AC-34.7: the session ends after 15 minutes without activity. */
export const idleSignOutAfterMs = 15 * 60 * 1000;

/** How often the clock is checked. The warning and the sign-out are on time to within this. */
const checkEveryMs = 1000;

/**
 * Design 12.3, decision #239: the input events that count as activity (keyboard; mouse and pen; wheel; touch). A key
 * pressed in the warning, Escape included, is activity too, so it closes the warning.
 */
export const activityEvents = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;

/**
 * Decision #310: after a pointer or touch closes the warning, the events of that same press that the window swallows,
 * so they cannot reach the page behind. The click would follow a link or press a button; the mouse press before it
 * would move focus there (a touch tap sends both too, after the finger lifts).
 */
const swallowedEvents = ['mousedown', 'click'] as const;

/** Decision #310: how long after the close the guard waits for that press to end, at most. */
const clickGuardMs = 1000;

/** What {@link useIdleWarning} gives the warning. */
export interface IdleWarningControl {
  /** AC-34.7a: true between 14 and 15 minutes without activity, while the warning must show. */
  readonly warning: boolean;
  /** AC-34.7a: "Stay signed in". Closes the warning and starts the 15 minutes again; nothing is sent to the API. */
  readonly stay: () => void;
}

/**
 * AC-34.7, AC-34.7a: watches for activity while the component that calls it is on the page, says when the warning
 * must show, and ends the session (`endSession('idle')`, so `/sign-in?ended=idle`) at 15 minutes.
 */
export function useIdleWarning(): IdleWarningControl {
  const [warning, setWarning] = useState(false);
  // The clock time of the last activity. A ref, because it changes on every mouse movement and nothing needs to be
  // drawn again for that; the check and "Stay signed in" both read and write it.
  const lastActivity = useRef(0);
  // Whether the warning is showing, as last set; read by the activity listener, which runs outside React's drawing.
  const warningShown = useRef(false);

  useEffect(() => {
    // The 15 minutes start when the frame first appears, which is just after signing in.
    lastActivity.current = Date.now();
    let closing: number | undefined;
    let guardEnds: number | undefined;

    // Decision #310 (T-046 review): a pointer or a touch that closes the warning is usually the start of a press on
    // "Stay signed in", and the rest of that press (the mouse button or the finger going down and up, then the click)
    // arrives after the warning is gone. The browser then sends it to whatever was underneath: a menu link or a row
    // link (another screen opens and what was typed is lost) or a field or button of a dialog under the warning. So for
    // a short while after such a close, the window swallows the next mouse press and click before any element sees
    // them: preventDefault stops the browser's own action (following a link, moving focus), stopPropagation stops the
    // event from going on to the page's handlers. Not passive, because a passive listener cannot cancel anything.
    const guardOptions: AddEventListenerOptions = { capture: true };
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'click') {
        // One press, one click: the guard ends with it.
        stopGuard();
      }
    };
    const stopGuard = () => {
      window.clearTimeout(guardEnds);
      for (const name of swallowedEvents) {
        window.removeEventListener(name, swallow, guardOptions);
      }
    };
    const startGuard = () => {
      stopGuard();
      for (const name of swallowedEvents) {
        window.addEventListener(name, swallow, guardOptions);
      }
      guardEnds = window.setTimeout(stopGuard, clickGuardMs);
    };

    const show = (next: boolean) => {
      warningShown.current = next;
      // React draws again only when the value changes, so the check below costs nothing most seconds.
      setWarning(next);
    };

    // AC-34.7a: any activity restarts the time and closes an open warning.
    const onActivity = (event: Event) => {
      lastActivity.current = Date.now();
      if (!warningShown.current) {
        return;
      }
      warningShown.current = false;
      // A key or the wheel is followed by no click of its own (Enter clicks the focused button at once, while the
      // warning is still there), so only a pointer or a touch starts the guard.
      if (event.type !== 'keydown' && event.type !== 'wheel') {
        startGuard();
      }
      // The warning closes in a new task (setTimeout with no delay), once this event has finished its way through
      // the page, not at once. This listener hears the event first (capture, below). Between two listeners of the
      // same event the browser lets pending small jobs run ("microtasks"), and React draws in one of those. So a
      // warning closed at once would be gone from the page before the event reached it, and the warning could not
      // mark an Escape as handled: the menu panel behind would close as well (decision #217; found in Edge, where
      // jsdom's simulated events showed nothing).
      closing = window.setTimeout(() => setWarning(false), 0);
    };

    const check = () => {
      const idleFor = Date.now() - lastActivity.current;
      if (idleFor >= idleSignOutAfterMs) {
        // AC-34.7, decision #216: 15 minutes or more, also after a long sleep, ends the session at once, with no
        // warning first. The page is blanked at once, which removes the frame and with it this watcher (the effect's
        // clean-up below), and the sign-in screen opens with "You were signed out after 15 minutes without activity."
        endSession('idle');
        return;
      }
      // AC-34.7a: between 14 and 15 minutes the warning shows, for the time that is left (its text stays "1 minute").
      show(idleFor >= idleWarningAfterMs);
    };

    // Capture: the window hears each event first, on its way down to the element it is for, so no element that
    // stops an event from travelling on can hide activity. Passive: the listener promises never to cancel the event,
    // so the browser can scroll at once instead of waiting for it.
    const listenerOptions: AddEventListenerOptions = { capture: true, passive: true };
    for (const name of activityEvents) {
      window.addEventListener(name, onActivity, listenerOptions);
    }
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, checkEveryMs);

    return () => {
      stopGuard();
      window.clearTimeout(closing);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      for (const name of activityEvents) {
        window.removeEventListener(name, onActivity, listenerOptions);
      }
    };
  }, []);

  return {
    warning,
    stay: () => {
      lastActivity.current = Date.now();
      warningShown.current = false;
      setWarning(false);
    },
  };
}
