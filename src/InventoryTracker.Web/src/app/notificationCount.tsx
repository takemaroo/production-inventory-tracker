/**
 * The Manager's unread notification count (AC-49.3, AC-49.5; design 13; architecture 17), shown in the header and the
 * menu as "Notifications (3)".
 *
 * **A slot, left for T-059** (decision #264). T-042 builds the frame around this file and T-059 fills it in; it is the
 * one shared file T-059 may change. Until then the count is never known (null), so the frame shows "Notifications".
 *
 * What T-059 builds here (design 13): `totalCount` of `GET /notifications?unreadOnly=true&pageSize=1`, read on every
 * screen opened, every 60 seconds while signed in, and again after Mark read or Mark all read; only for a user with
 * the Manager role (no request for anyone else); a failed read keeps the last count and shows nothing; a `401` ends
 * the session (src/api/http.ts already does that). The 60-second read is not activity for the idle sign-out (AC-49.5).
 * The frame reads the count with {@link useNotificationCount}; the provider below wraps the whole frame.
 */
import { createContext, useContext, type ReactNode } from 'react';

// A React context, as in src/session/SessionContext.tsx. null means "not known".
const NotificationCountContext = createContext<number | null>(null);

/** The props of {@link NotificationCountProvider}. */
export interface NotificationCountProviderProps {
  readonly children: ReactNode;
}

/** Holds the count for the frame. T-042: always null (not known). T-059 reads and refreshes it here. */
export function NotificationCountProvider({ children }: NotificationCountProviderProps) {
  return <NotificationCountContext value={null}>{children}</NotificationCountContext>;
}

/** The unread count, or null while it is not known. */
export function useNotificationCount(): number | null {
  return useContext(NotificationCountContext);
}
