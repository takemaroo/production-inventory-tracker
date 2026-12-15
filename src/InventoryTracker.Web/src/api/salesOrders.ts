/**
 * The sales order endpoints, as the front end uses them (docs/02-design.md section 5.12; US-24 to US-27, US-51 to
 * US-54).
 *
 * A sales order is a customer's order for items: a Seller or Manager creates it (Created), then the Warehouse ships
 * every line in full (Shipped), or a Seller or Manager cancels it with a reason (Cancelled). Creating it checks no
 * stock; shipping does (decision #140, AC-24.2).
 *
 * T-061 writes every sales order call here at once: the list and the detail (US-51), cancel (US-54), and also create
 * (US-52) and ship (US-53), so that T-062 (New sales order) and T-063 (the ship dialog) only import what they need and
 * neither edits this file. Every quantity is an `ApiNumber` (exact text unless a safe whole number, src/api/json.ts):
 * the screens print them and never calculate with them (PRD row 70).
 */
import type { Person } from './customers';
import { apiRequest, type ApiResult } from './http';
import type { ApiNumber, ExactDecimal } from './json';
import { readPage, type Page } from './paging';
import type { ItemType } from './stock';

/** Design 2, 3.1, 17.6: the three states of a sales order, the API's enum names exactly. */
export type SalesOrderStatus = 'Created' | 'Shipped' | 'Cancelled';

/**
 * Design 2.3, 5.12: the customer as a sales order names it: its id, its **current** name and whether it is active now
 * (AC-25.2, AC-29.3). A customer renamed or deactivated after the order was made shows its new name or " (inactive)".
 */
export interface SalesOrderCustomer {
  readonly id: number;
  readonly name: string;
  readonly isActive: boolean;
}

/** Design 5.12: one line of a sales order, in the order the lines were entered (AC-24.1). */
export interface SalesOrderLine {
  readonly itemId: number;
  /** Order lines name items without their id (design 12.8, PRD row 72). */
  readonly itemName: string;
  /** Any item can be sold: a raw material or a finished product (decision #144, AC-24.8). */
  readonly itemType: ItemType;
  /** The item's unit, for example "Bag": the quantity is in it. */
  readonly unit: string;
  readonly quantity: ApiNumber;
}

/**
 * Design 5.12: one status change: Created first, then Shipped or Cancelled. The Shipped entry's `note` is the shipment
 * note and the Cancelled entry's is the reason; the Created entry's is null.
 */
export interface SalesOrderHistoryEntry {
  readonly status: SalesOrderStatus;
  readonly at: string;
  readonly by: Person;
  readonly note: string | null;
}

/** AC-25.2, design 5.12: a sales order in full, as `GET /sales-orders/{number}` and every change answer it. */
export interface SalesOrder {
  readonly number: number;
  readonly customer: SalesOrderCustomer;
  /** The customer's own reference, for example their order number; null when none was given. */
  readonly customerReference: string | null;
  readonly status: SalesOrderStatus;
  readonly createdAt: string;
  readonly createdBy: Person;
  /** Null until shipped, and when it was shipped without a note (AC-26.8). */
  readonly shipmentNote: string | null;
  /** Null until cancelled. */
  readonly cancellationReason: string | null;
  readonly lines: readonly SalesOrderLine[];
  /** Oldest first. */
  readonly history: readonly SalesOrderHistoryEntry[];
}

/** AC-25.1, design 5.12: one row of the list, as `GET /sales-orders` answers it (the lines are in the detail). */
export interface SalesOrderSummary {
  readonly number: number;
  readonly customer: SalesOrderCustomer;
  readonly customerReference: string | null;
  readonly status: SalesOrderStatus;
  readonly createdAt: string;
  /** The time of the latest history entry (the creation time while Created). */
  readonly statusChangedAt: string;
  readonly lineCount: number;
}

/**
 * AC-51.1, design 5.12: the list's three filters, under the API's query names. Each left undefined is not sent; those
 * given are combined with AND. `itemId` finds the sales orders with at least one line for that item.
 */
export interface SalesOrderFilters {
  readonly status: SalesOrderStatus | undefined;
  readonly customerId: number | undefined;
  readonly itemId: number | undefined;
}

/** Design 5.12: one line of `POST /sales-orders` (US-52). */
export interface NewSalesOrderLine {
  /** The id of the item chosen in the line's picker (F-13: never built from typed text). */
  readonly itemId: number;
  /** Architecture 16: the typed digits, written into the JSON as they are; never a JavaScript number. */
  readonly quantity: ExactDecimal;
}

/** Design 5.12: the body of `POST /sales-orders` (US-52). */
export interface NewSalesOrderRequest {
  /** An active customer chosen in the picker (AC-24.4, AC-52.1). */
  readonly customerId: number;
  /** Left out (undefined) when the field is empty (design 16.22); up to 100 characters, judged by the API. */
  readonly customerReference?: string;
  /** One to 500 lines, in screen order, so a refusal's `lines[i]` is screen row `i`. */
  readonly lines: readonly NewSalesOrderLine[];
}

/** The sales order list's path, without the "/api/v1" base. */
export const salesOrdersPath = '/sales-orders';

/** The address of one sales order, without the "/api/v1" base: `/sales-orders/2`. */
function salesOrderPath(number: number): string {
  return `${salesOrdersPath}/${number}`;
}

/**
 * AC-51.1, F-6, design 16.21: one page of the list
 * (`GET /sales-orders?status=...&customerId=...&itemId=...&page=...&pageSize=50`), newest first. An id that matches
 * nothing is an empty page (design 2.5).
 */
export function readSalesOrdersPage(filters: SalesOrderFilters, page: number): Promise<ApiResult<Page<SalesOrderSummary>>> {
  // `status`, `customerId` and `itemId` are the API's own query names (design 5.12); undefined ones are left out.
  return readPage<SalesOrderSummary>(salesOrdersPath, { ...filters, page });
}

/**
 * AC-51.2, design 16.23: `GET /sales-orders/{number}`. A `404` is a refusal with the API's "Sales order #99 not found."
 * (F-12, AC-51.3).
 */
export function readSalesOrder(number: number): Promise<ApiResult<SalesOrder>> {
  return apiRequest<SalesOrder>('GET', salesOrderPath(number));
}

/**
 * AC-52.1, AC-24.1: creates a sales order (`POST /sales-orders`, Seller or Manager). The `201` answer is its detail,
 * Created. Refusals (AC-52.3): an item on two lines, a deactivated customer, more than 500 lines.
 */
export function createSalesOrder(body: NewSalesOrderRequest): Promise<ApiResult<SalesOrder>> {
  return apiRequest<SalesOrder>('POST', salesOrdersPath, { body });
}

/**
 * AC-53.1, AC-26.1: ships a Created sales order in full (`POST /sales-orders/{number}/ship`, Warehouse or Manager),
 * with an optional note. An undefined `note` is left out of the body (`JSON.stringify` skips properties whose value is
 * undefined), so the body is `{}` and the order has no note (design 16.23: "omitted when empty"). The `200` answer is
 * the order, Shipped. Refused with `409` when the Warehouse holds too little of a line's item (AC-53.2), or the order
 * is no longer Created (AC-53.3).
 */
export function shipSalesOrder(number: number, note: string | undefined): Promise<ApiResult<SalesOrder>> {
  return apiRequest<SalesOrder>('POST', `${salesOrderPath(number)}/ship`, { body: { note } });
}

/**
 * AC-54.1, AC-27.1: cancels a Created sales order (`POST /sales-orders/{number}/cancel`, Seller or Manager) with a
 * reason. The API trims it and allows 1 to 500 characters. The `200` answer is the order, Cancelled, with
 * `cancellationReason` filled. Refused with `409` when it was shipped or cancelled meanwhile (AC-54.2, AC-27.2).
 */
export function cancelSalesOrder(number: number, reason: string): Promise<ApiResult<SalesOrder>> {
  return apiRequest<SalesOrder>('POST', `${salesOrderPath(number)}/cancel`, { body: { reason } });
}
