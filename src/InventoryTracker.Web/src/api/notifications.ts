/**
 * The notification endpoints, as the front end uses them (docs/02-design.md sections 3.11, 5.10 and 13; US-23, US-49).
 *
 * T-059 writes every notification call here: the list page and the unread count (both `GET /notifications`), Mark read
 * and Mark all read. Only a Manager may call any of them (design 4); the screen and the count provider make sure no
 * other role sends one (AC-49.3).
 *
 * A notification's `isRead` is for the calling Manager only (AC-23.3): marking one read changes nothing for the other
 * Managers.
 */
import { apiRequest, type ApiResult } from './http';
import { readPage, type Page } from './paging';

/** The notification list's path, without the "/api/v1" base. */
export const notificationsApiPath = '/notifications';

/** Design 2.3, decision #143: the five kinds of notification, as the API names them. */
export type NotificationType =
  | 'UsageVariance'
  | 'OutputVariance'
  | 'LeftoverAtCompletion'
  | 'ComplementaryAwaitingApproval'
  | 'OrderCancelledWithMaterial';

/**
 * Design 5.10: one notification. `data` depends on the type; the screen shows the `message`, which already says
 * everything in words (design 7.3), so `data` is kept as the API sent it and not typed further. Named `AppNotification`,
 * not `Notification`, which is the browser's own desktop-notification type in every file (as #334 a named
 * `LeftoverReturn`, decision #336).
 */
export interface AppNotification {
  readonly id: number;
  readonly type: NotificationType;
  /** The production order it is about, or null. */
  readonly orderNumber: number | null;
  /** The complementary order it is about (ComplementaryAwaitingApproval only), or null. */
  readonly complementaryOrderNumber: number | null;
  /** When it was created, an ISO 8601 time in UTC. */
  readonly createdAt: string;
  /** Design 7.3: the full sentence, API text (shown through SafeText, design 12.8). */
  readonly message: string;
  /** AC-23.3: whether the calling Manager has marked it read. */
  readonly isRead: boolean;
  readonly data: unknown;
}

/**
 * AC-49.1, F-6, design 16.17: one page of the list (`GET /notifications?unreadOnly=...&page=...&pageSize=50`), newest
 * first. `unreadOnly` is always sent, `true` or `false`, as design 16.17 writes the call; the API reads a missing value
 * as `false` too.
 */
export function readNotificationsPage(unreadOnly: boolean, page: number): Promise<ApiResult<Page<AppNotification>>> {
  return readPage<AppNotification>(notificationsApiPath, { unreadOnly, page });
}

/**
 * AC-49.3, AC-49.5, design 13: the calling Manager's unread count, the `totalCount` of
 * `GET /notifications?unreadOnly=true&pageSize=1`. One row is the least the API sends; only the total is used.
 */
export async function readUnreadCount(): Promise<ApiResult<number>> {
  const result = await readPage<AppNotification>(notificationsApiPath, { unreadOnly: true, page: 1, pageSize: 1 });
  return result.ok ? { ok: true, status: result.status, data: result.data.totalCount } : result;
}

/**
 * AC-49.2, design 3.11: marks one notification read for the calling Manager (`POST /notifications/{id}/read`, no body).
 * The API answers `204` with no body, also when it was already read; `404` "Notification {id} not found." when there is
 * no such notification.
 */
export function markNotificationRead(id: number): Promise<ApiResult<undefined>> {
  return apiRequest<undefined>('POST', `${notificationsApiPath}/${id}/read`);
}

/**
 * AC-49.2, design 3.11: marks every notification read for the calling Manager (`POST /notifications/read-all`, no
 * body), on every page, not only the one shown. The API answers `204` with no body.
 */
export function markAllNotificationsRead(): Promise<ApiResult<undefined>> {
  return apiRequest<undefined>('POST', `${notificationsApiPath}/read-all`);
}
