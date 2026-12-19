/**
 * The user endpoints, as the front end reads them (docs/02-design.md section 5.2; US-03, US-59).
 *
 * T-064 wrote every call the Users screens need: the list page and Add user (design 16.30, 16.31), and, for the user's
 * detail that T-065 builds (design 16.32), the record, the role change, deactivate, reactivate and the password reset.
 *
 * **No password ever comes back.** The API's user object holds no password or hash (AC-03.4, AC-59.1), so {@link User}
 * has no such field. A password travels only one way, in the body of `POST /users` or `PUT /users/{id}/password`, and
 * the shared request function (./http.ts) never writes a body to the address, a log line or the page.
 */
import { apiRequest, type ApiResult } from './http';
import { readPage, type Page } from './paging';
import type { Role } from '../session/session';

/**
 * Design 7.1, PRD row 95: the four roles in the API's role order: Warehouse, Production, Manager, Seller. The Add user
 * checkboxes are drawn in this order, and the roles are sent in it, which is also the order the API answers with.
 */
export const roleOrder: readonly Role[] = ['Warehouse', 'Production', 'Manager', 'Seller'];

/** Design 5.2: one user, exactly as the API sends it. Never a password or a hash (AC-03.4). */
export interface User {
  /** The GUID text ASP.NET Core Identity gives each account, "8b1c2f9e-4d3a-...", the record's address. */
  readonly id: string;
  readonly email: string;
  /** One or more of the four roles, in role order (the API sorts them). */
  readonly roles: readonly Role[];
  /** False for a deactivated user, who cannot sign in (AC-03.6). */
  readonly isActive: boolean;
  readonly createdAt: string;
}

/** The user list's path, without the "/api/v1" base. */
export const usersPath = '/users';

/** The address of one user's record, without the "/api/v1" base: `/users/8b1c2f9e-...`. */
function userPath(id: string): string {
  // The id is a GUID the API gave, so it never holds a character that needs escaping; encoding it anyway costs nothing.
  return `${usersPath}/${encodeURIComponent(id)}`;
}

/**
 * Design 5.2: the body of `POST /users`. The password is the initial one, typed twice on screen; only one copy is sent
 * (AC-59.2). The API trims the email and judges every rule (format, length, taken, the password policy).
 */
export interface NewUserRequest {
  readonly email: string;
  readonly password: string;
  readonly roles: readonly Role[];
}

/** AC-59.1, F-6, design 16.30: one page of the Users list (`GET /users?page=...&pageSize=50`), newest first. */
export function readUsersPage(page: number): Promise<ApiResult<Page<User>>> {
  return readPage<User>(usersPath, { page });
}

/** Design 16.32: one user (`GET /users/{id}`). A `404` ("User not found.") is shown as 16.34 (F-12). */
export function readUser(id: string): Promise<ApiResult<User>> {
  return apiRequest<User>('GET', userPath(id));
}

/**
 * AC-59.2, AC-03.1: adds an active user (`POST /users`, Manager only). The `201` answer is the new user, without the
 * password. Refusals (AC-59.3): `409` "A user with this email already exists.", `400` with `errors` under `email`,
 * `password` or `roles`.
 */
export function addUser(body: NewUserRequest): Promise<ApiResult<User>> {
  return apiRequest<User>('POST', usersPath, { body });
}

/**
 * AC-59.4, AC-03.5: replaces a user's roles (`PUT /users/{id}/roles`). The `200` answer is the user with the new roles,
 * which apply from that user's next sign-in. `409` `last-manager` when it would leave no active Manager (AC-59.6).
 */
export function setUserRoles(id: string, roles: readonly Role[]): Promise<ApiResult<User>> {
  return apiRequest<User>('PUT', `${userPath(id)}/roles`, { body: { roles } });
}

/**
 * AC-59.5, AC-03.6: deactivates a user (`POST /users/{id}/deactivate`, no body); their tokens stop working at once.
 * The `200` answer is the user, now inactive. `409` `last-manager` for the last active Manager (AC-59.6).
 */
export function deactivateUser(id: string): Promise<ApiResult<User>> {
  return apiRequest<User>('POST', `${userPath(id)}/deactivate`);
}

/** AC-59.5, AC-03.6: reactivates a user (`POST /users/{id}/reactivate`, no body); `200` with the user active. */
export function reactivateUser(id: string): Promise<ApiResult<User>> {
  return apiRequest<User>('POST', `${userPath(id)}/reactivate`);
}

/**
 * AC-59.7, AC-03.7: sets another user's password (`PUT /users/{id}/password` with `newPassword`). The `204` answer has
 * no body, so a success carries `undefined`. The policy message comes back under `newPassword`.
 */
export function setUserPassword(id: string, newPassword: string): Promise<ApiResult<undefined>> {
  return apiRequest<undefined>('PUT', `${userPath(id)}/password`, { body: { newPassword } });
}
