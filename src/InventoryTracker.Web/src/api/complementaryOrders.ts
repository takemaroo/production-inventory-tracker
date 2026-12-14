/**
 * The complementary order endpoints, as the front end uses them (docs/02-design.md section 5.8; US-17, US-18, US-46,
 * US-47).
 *
 * T-056 writes every complementary order call here at once: the list and the detail (US-46), approve and reject
 * (US-46), and send (US-47). The Send complementary order screen (T-057) then only imports, so it never edits this file.
 * The one call that starts on a production order, requesting extra material (US-45,
 * `POST /production-orders/{number}/complementary-orders`), stays in ./productionOrders.ts with the order's calls.
 *
 * The record's type, {@link ComplementaryOrder}, is declared once in ./productionOrders.ts, because the request call
 * there answers with it (decision #319 a); it is imported here, never repeated, so the two can never drift apart.
 * Every quantity in it is an `ApiNumber` (exact text unless a safe whole number, src/api/json.ts): the screens print
 * them and never calculate with them (PRD row 70).
 */
import { apiRequest, type ApiResult } from './http';
import { readPage, type Page } from './paging';
import type { ComplementaryOrder, ComplementaryOrderStatus, SendLineRequest } from './productionOrders';

/** The complementary order list's path, without the "/api/v1" base. */
export const complementaryOrdersPath = '/complementary-orders';

/** The address of one complementary order, without the "/api/v1" base: `/complementary-orders/3`. */
function complementaryOrderPath(number: number): string {
  return `${complementaryOrdersPath}/${number}`;
}

// The reads (US-46, design 16.11 and 16.12).

/**
 * AC-46.1, F-6, design 16.11: one page of the list
 * (`GET /complementary-orders?status=...&orderNumber=...&page=...&pageSize=50`), newest first by request time. Each row
 * is the full record, lines and history included (design 5.8, decision #105 f). A filter left undefined is not sent;
 * both together mean "this status AND this parent order". An order number that matches nothing is an empty page.
 */
export function readComplementaryOrdersPage(
  status: ComplementaryOrderStatus | undefined,
  orderNumber: number | undefined,
  page: number,
): Promise<ApiResult<Page<ComplementaryOrder>>> {
  // `status` and `orderNumber` are the API's own query names (design 5.8).
  return readPage<ComplementaryOrder>(complementaryOrdersPath, { status, orderNumber, page });
}

/**
 * AC-46.1, design 16.12: `GET /complementary-orders/{number}`, one complementary order in full. A `404` is a refusal
 * with the API's "Complementary order #9 not found." (F-12).
 */
export function readComplementaryOrder(number: number): Promise<ApiResult<ComplementaryOrder>> {
  return apiRequest<ComplementaryOrder>('GET', complementaryOrderPath(number));
}

// The changes. Each answers with the complementary order as stored, which the screen then shows (F-4).

/**
 * AC-46.2, AC-17.1: approves a PendingApproval complementary order (`POST /complementary-orders/{number}/approve`,
 * Manager only, no body). The `200` answer is the record, Approved. Any other status is refused with `409`
 * `not-pending-approval` (AC-17.3, AC-46.3).
 */
export function approveComplementaryOrder(number: number): Promise<ApiResult<ComplementaryOrder>> {
  return apiRequest<ComplementaryOrder>('POST', `${complementaryOrderPath(number)}/approve`);
}

/**
 * AC-46.2, AC-17.2: rejects a PendingApproval complementary order (`POST /complementary-orders/{number}/reject`,
 * Manager only) with an optional note. An undefined `note` is left out of the body (`JSON.stringify` skips properties
 * whose value is undefined), so the body is `{}` and the record has no note (design 16.12: "omitted when empty"). The
 * API trims the note and allows 500 characters. The `200` answer is the record, Rejected, with `decisionNote` filled.
 */
export function rejectComplementaryOrder(number: number, note: string | undefined): Promise<ApiResult<ComplementaryOrder>> {
  return apiRequest<ComplementaryOrder>('POST', `${complementaryOrderPath(number)}/reject`, { body: { note } });
}

/**
 * AC-47.1, AC-18.1: sends an Approved complementary order (`POST /complementary-orders/{number}/send`, Warehouse or
 * Manager), every line of the record once, in line order, so a refusal's `lines[i]` is screen row `i`. Each line is
 * `{ itemId, quantity }`, the same shape as the production order's send (design 5.8), so the type is shared. The `200`
 * answer is the record, Sent, with each line's `sentQuantity`. Built in T-056 for T-057's screen (design 16.13).
 */
export function sendComplementaryOrder(
  number: number,
  lines: readonly SendLineRequest[],
): Promise<ApiResult<ComplementaryOrder>> {
  return apiRequest<ComplementaryOrder>('POST', `${complementaryOrderPath(number)}/send`, { body: { lines } });
}
