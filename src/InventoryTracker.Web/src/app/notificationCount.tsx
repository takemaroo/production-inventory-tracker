/**
 * The Manager's unread notification count (AC-49.3, AC-49.5; design 13; architecture 17), shown in the header and the
 * menu as "Notifications (3)".
 *
 * T-042 built the frame around this file as a slot (decision #264); T-059 fills it in, and it is the one shared file
 * T-059 changes. The frame reads the count with {@link useNotificationCount}; the Notifications screen asks for a new
 * read after Mark read and Mark all read with {@link useRefreshNotificationCount}. The provider wraps the whole frame
 * (src/app/Frame.tsx), so it lives exactly as long as a signed-in frame is on the page.
 *
 * The rules (design 13, 12.3; AC-49.3, AC-49.5):
 *
 * - Only for a user with the Manager role, the one role that may open Notifications. For anyone else nothing is ever
 *   requested and the count stays unknown (null); the header and menu show them no Notifications link at all.
 * - The count is `totalCount` of `GET /notifications?unreadOnly=true&pageSize=1` (src/api/notifications.ts), read when
 *   the frame appears, on every screen opened (every new address path, as src/app/ScreenGate.tsx counts screens),
 *   every 60 seconds while signed in, and again whenever the Notifications screen asks after marking.
 * - **Not activity** (AC-49.5): the idle sign-out (src/session/idle.ts) counts only keyboard, pointer, wheel and touch
 *   events. A request is none of those, so this polling can never keep an unused session alive.
 * - A failed read keeps the last count and shows nothing (design 13): no message, no "?", so a short API outage does
 *   not put an error on every screen. Until the first read answers, the count is null, shown as "Notifications".
 * - A `401` `not-authenticated` ends the session: src/api/http.ts does that for every request, this one included
 *   (design 12.3). The page then blanks, the frame and this provider leave it, and the timer stops with them.
 * - The count is not a live region (design 13, 19): a screen reader is not interrupted every minute.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { readUnreadCount } from '../api/notifications';
import { useSession } from '../session/SessionContext';
import { canOpen } from './access';
import { notificationsPath } from './menuEntries';

/** AC-49.5, design 13: how often the count is read again while signed in, in milliseconds (60 seconds). */
export const countRefreshMs = 60_000;

/** What the provider hands down: the count, and the way to ask for a new read. */
interface CountState {
  /** The unread count, or null while it is not known (not a Manager, or no read has answered yet). */
  readonly count: number | null;
  /** Reads the count again now (does nothing for a user who is not a Manager). */
  readonly refresh: () => void;
}

// What a user who is not a Manager gets, and what a component gets with no provider around it (never in the app): the
// count is not known and a refresh does nothing.
const notManager: CountState = { count: null, refresh: () => undefined };

// A React context, as in src/session/SessionContext.tsx.
const NotificationCountContext = createContext<CountState>(notManager);

/** The props of {@link NotificationCountProvider}. */
export interface NotificationCountProviderProps {
  readonly children: ReactNode;
}

/**
 * Holds the Manager's unread count for the frame and keeps it fresh by the rules at the top of this file. For any other
 * user it sends nothing.
 */
export function NotificationCountProvider({ children }: NotificationCountProviderProps) {
  const user = useSession();
  // AC-49.3: the route table says who may open Notifications (the Manager), the same answer the header and menu use to
  // show the link, so the count is requested exactly for the users who see it.
  const isManager = user !== null && canOpen(user.roles, notificationsPath);
  // "Every screen opened": a new path is a new screen (the query, a list's filters and page, is not).
  const { pathname } = useLocation();
  const [count, setCount] = useState<number | null>(null);

  // Two refs (values kept between draws that draw nothing when they change). `alive` is false once the provider has
  // left the page, so a late answer is dropped. `latest` numbers each read, so only the answer to the newest one is
  // shown: a slow 60-second read must not overwrite the fresher count read after Mark read.
  const alive = useRef(true);
  const latest = useRef(0);

  // Declared first, so React runs it before the reads below each time the provider appears. (In development React's
  // StrictMode removes and adds every effect once more on purpose; this puts `alive` back each time.)
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // useCallback keeps one `refresh` for the provider's life, so the effects below do not start again on every draw.
  const refresh = useCallback(() => {
    latest.current += 1;
    const thisRead = latest.current;
    // `void`: the effect or button that calls this does not wait; the answer is handled when it arrives.
    void readUnreadCount().then((result) => {
      if (!alive.current || thisRead !== latest.current) {
        return;
      }
      // Design 13: a failed read keeps the last count and shows nothing. A `401` has already ended the session in
      // src/api/http.ts, and the page is leaving.
      if (result.ok) {
        setCount(result.data);
      }
    });
  }, []);

  // AC-49.5: read when the frame appears and on every screen opened. Nothing for a user who is not a Manager (AC-49.3).
  useEffect(() => {
    if (isManager) {
      refresh();
    }
  }, [isManager, pathname, refresh]);

  // AC-49.5: and every 60 seconds while signed in.
  //
  // **`setInterval` inside `useEffect`, with a cleanup.** `setInterval(fn, ms)` asks the browser to call `fn` every
  // `ms` milliseconds until `clearInterval` is called with the number it returned. An effect is the place to start it,
  // because React runs effects only for what is really on the page. The function an effect returns is its "cleanup":
  // React calls it when the provider leaves the page (sign-out, an ended session, a test unmounting it) and before the
  // effect runs again. Clearing the timer there is what stops the polling; without it the timer would keep running, and
  // sending requests, after the frame was gone: a timer leak.
  //
  // A timer may run late in a background tab (src/session/idle.ts explains why); for a count, a late read is harmless.
  useEffect(() => {
    if (!isManager) {
      return undefined;
    }
    const timer = window.setInterval(refresh, countRefreshMs);
    return () => window.clearInterval(timer);
  }, [isManager, refresh]);

  // useMemo hands down the same object until the count changes, so the header and menu draw again only then. For a user
  // who is not a Manager the count stays unknown and a refresh sends nothing (AC-49.3).
  const value = useMemo<CountState>(
    () => (isManager ? { count, refresh } : notManager),
    [isManager, count, refresh],
  );
  return <NotificationCountContext value={value}>{children}</NotificationCountContext>;
}

/** The unread count, or null while it is not known (shown as "Notifications"). */
export function useNotificationCount(): number | null {
  return useContext(NotificationCountContext).count;
}

/**
 * AC-49.2, design 13 and 16.17: asks for a new read of the count, for the Notifications screen after Mark read or Mark
 * all read, so the header and menu show the new number.
 */
export function useRefreshNotificationCount(): () => void {
  return useContext(NotificationCountContext).refresh;
}
