/**
 * The return endpoints, as the front end uses them (docs/02-design.md section 5.9; US-22, US-48).
 *
 * A return moves leftover raw material from production storage back to the Warehouse in two steps (decision #11): a
 * Manager instructs it (`POST /returns`, the return is Pending and the quantity is no longer free leftover), then the
 * Warehouse records receiving it (`POST /returns/{number}/receive`, which moves the stock). A Manager may cancel a
 * Pending return instead (`POST /returns/{number}/cancel`), which makes the quantity free leftover again.
 *
 * T-058 writes every return call here at once: the list, the detail, instruct, receive and cancel. Every quantity is an
 * `ApiNumber` (exact text unless a safe whole number, src/api/json.ts): the screens print them and never calculate with
 * them (PRD row 70).
 */
import type { Person } from './customers';
import { apiRequest, type ApiResult } from './http';
import type { ApiNumber, ExactDecimal } from './json';
import { readPage, type Page } from './paging';

/** Design 2 (`ReturnStatus`), 3.1: the three states of a return. */
export type ReturnStatus = 'Pending' | 'Received' | 'Cancelled';

/** Design 5.9: one status change of a return: Pending first, then Received or Cancelled. Each `note` is null. */
export interface ReturnHistoryEntry {
  readonly status: ReturnStatus;
  readonly at: string;
  readonly by: Person;
  readonly note: string | null;
}

/**
 * Design 5.9: one return in full, exactly as the API sends it, in the list's rows (decision #108 g) and the detail.
 * Who created it and when are the first history entry's (design 16.14), not fields of their own.
 */
export interface LeftoverReturn {
  readonly number: number;
  readonly itemId: number;
  readonly itemName: string;
  /** The unit's name, for example "kg"; the quantity is in it. */
  readonly unit: string;
  readonly quantity: ApiNumber;
  readonly reason: string;
  /** The production order the leftover came from, when the Manager named one (any status); otherwise null. */
  readonly orderNumber: number | null;
  readonly status: ReturnStatus;
  readonly history: readonly ReturnHistoryEntry[];
}

/** Design 5.9: the `POST /returns` body. `orderNumber` is left out when the field was empty (design 16.15). */
export interface NewReturnRequest {
  readonly itemId: number;
  /** Architecture 16: the typed digits, written into the JSON as they are; never a JavaScript number. */
  readonly quantity: ExactDecimal;
  readonly reason: string;
  readonly orderNumber?: number;
}

/** The return list's path, without the "/api/v1" base. */
export const returnsPath = '/returns';

/** The address of one return, without the "/api/v1" base: `/returns/5`. */
function returnPath(number: number): string {
  return `${returnsPath}/${number}`;
}

/**
 * AC-48.1, F-6, design 16.14: one page of the list (`GET /returns?status=...&itemId=...&page=...&pageSize=50`), newest
 * first by creation time. A filter left undefined is not sent; both together mean "this status AND this material". An
 * item id that matches nothing is an empty page (design 2.5).
 */
export function readReturnsPage(
  status: ReturnStatus | undefined,
  itemId: number | undefined,
  page: number,
): Promise<ApiResult<Page<LeftoverReturn>>> {
  // `status` and `itemId` are the API's own query names (design 5.9).
  return readPage<LeftoverReturn>(returnsPath, { status, itemId, page });
}

/** AC-48.1, design 16.16: `GET /returns/{number}`. A `404` is a refusal with the API's "Return #9 not found." (F-12). */
export function readReturn(number: number): Promise<ApiResult<LeftoverReturn>> {
  return apiRequest<LeftoverReturn>('GET', returnPath(number));
}

/**
 * AC-48.2, AC-22.1: instructs a return (`POST /returns`, Manager only). The `201` answer is the return, Pending.
 * Refusals (AC-48.4): more than the free leftover (`409` `insufficient-free-leftover`), a material on the InProduction
 * order (`409` `material-in-use`), an unknown order (`400`, under `orderNumber`).
 */
export function createReturn(body: NewReturnRequest): Promise<ApiResult<LeftoverReturn>> {
  return apiRequest<LeftoverReturn>('POST', returnsPath, { body });
}

/**
 * AC-48.3, AC-22.4: records receiving a Pending return (`POST /returns/{number}/receive`, Warehouse or Manager, no
 * body). The `200` answer is the return, Received. Refused with `409` `not-pending` when it is no longer Pending
 * (AC-22.5), or `insufficient-stock` when production storage now holds less than the return (design 9, Q2).
 */
export function receiveReturn(number: number): Promise<ApiResult<LeftoverReturn>> {
  return apiRequest<LeftoverReturn>('POST', `${returnPath(number)}/receive`);
}

/**
 * AC-48.3, AC-22.5: cancels a Pending return (`POST /returns/{number}/cancel`, Manager only, no body). The `200` answer
 * is the return, Cancelled; its quantity is free leftover again. Refused with `409` `not-pending` otherwise.
 */
export function cancelReturn(number: number): Promise<ApiResult<LeftoverReturn>> {
  return apiRequest<LeftoverReturn>('POST', `${returnPath(number)}/cancel`);
}
