/**
 * The production order endpoints, as the front end uses them (docs/02-design.md section 5.7, and 5.8 for the one
 * complementary order call that starts on an order; US-13 to US-21, US-40 to US-45).
 *
 * T-051 writes every production order call here at once: the list and the detail (US-40), create (US-41), send
 * (US-42), complete (US-43), cancel (US-44) and request extra material (US-45). The screens of T-052 to T-055 then only
 * import what they need, so none of them edits this file and they can be built side by side (docs/04-tasks.md).
 *
 * Every quantity the API sends is an `ApiNumber`: its exact source text, or a JavaScript number only when it is a safe
 * whole number (src/api/json.ts). The screens print them with src/format/ and never calculate with them (PRD row 70):
 * the estimate, the ranges and every variance below are the API's own figures.
 */
import type { Person } from './customers';
import { apiRequest, type ApiResult } from './http';
import type { ApiNumber, ExactDecimal } from './json';
import { readPage, type Page } from './paging';

/** Design 3.1, 17.6: a production order's status, the API's enum name exactly (the badge shows these words). */
export type OrderStatus = 'Created' | 'InProduction' | 'Completed' | 'Cancelled';

/** Design 3.1, 17.6: a complementary order's status, the API's enum name exactly. */
export type ComplementaryOrderStatus = 'PendingApproval' | 'Approved' | 'Rejected' | 'Sent' | 'Cancelled';

/**
 * AC-13.2, AC-40.3, design 5.7: a line's estimate, calculated by the API each time a Created order is read (D-5, D-7).
 * Every figure is the API's; the screen only prints them.
 */
export interface LineEstimate {
  /** D-5: the leftover this order would take if it were sent now. */
  readonly leftoverApplied: ApiNumber;
  /** Planned amount less the leftover applied. */
  readonly nominalSend: ApiNumber;
  /** D-7: the smallest send accepted, for the range "975 to 1,015 kg". */
  readonly sendRangeMin: ApiNumber;
  /** D-7: the largest send accepted. */
  readonly sendRangeMax: ApiNumber;
  /** D-1: the tolerance the range was worked out with, in percent (2 means 2%). */
  readonly tolerancePercent: ApiNumber;
}

/**
 * AC-14.2, design 5.7: one line of an order, exactly as the API sends it. A value not known yet is `null`: the send
 * figures until the order is sent, the result figures until it is completed (design 5.7, "Rules for the line fields").
 */
export interface ProductionOrderLine {
  /** The raw material's id. */
  readonly itemId: number;
  /** The raw material's name. Order lines name items without their id (design 12.8, PRD row 72). */
  readonly itemName: string;
  /** The raw material's unit, for example "kg": the unit of every quantity on this line. */
  readonly unit: string;
  /** How much material one unit of the finished product needs, copied from the recipe at creation (AC-13.1). */
  readonly amountPerUnit: ApiNumber;
  /** Amount per unit times the ordered quantity (AC-13.1). */
  readonly plannedAmount: ApiNumber;
  /** Only while the order is Created; `null` in every other status (design 5.7). */
  readonly estimate: LineEstimate | null;
  /** D-6: fixed at send. */
  readonly leftoverApplied: ApiNumber | null;
  /** AC-15.1: what the Warehouse sent. */
  readonly warehouseSend: ApiNumber | null;
  /** AC-18.1: the total of the complementary sends; 0 from the send on. */
  readonly complementarySends: ApiNumber | null;
  /** D-8: leftover that was in production storage but not applied to this order. */
  readonly carriedLeftover: ApiNumber | null;
  /** AC-19.1: the leftover entered at completion. */
  readonly leftoverEntered: ApiNumber | null;
  /** D-9: the leftover entered less the carried leftover. Recorded by the API; design 16.7 does not show it. */
  readonly leftoverRemaining: ApiNumber | null;
  /** D-9: ActualUsage. */
  readonly actualUsage: ApiNumber | null;
  /** D-9: RequiredForActualOutput. */
  readonly requiredForActualOutput: ApiNumber | null;
  /** D-9: ActualUsage less RequiredForActualOutput, signed. */
  readonly usageVariance: ApiNumber | null;
  /**
   * D-9: the usage variance in percent of RequiredForActualOutput. Decision #49: `null` on a completed line whose
   * RequiredForActualOutput rounds to 0, where a percentage cannot be worked out; the screen then shows "n/a".
   */
  readonly usageVariancePercent: ApiNumber | null;
  /** D-9, AC-40.4: the API's own verdict, so the screen compares nothing itself. `null` until completion. */
  readonly usageVarianceAboveTolerance: boolean | null;
}

/** AC-14.2, design 5.7: one of an order's complementary orders, as the order detail lists them. */
export interface LinkedComplementaryOrder {
  readonly number: number;
  readonly status: ComplementaryOrderStatus;
  readonly requestedAt: string;
}

/** AC-14.2, design 5.7: one status change of an order: the status, when, who, and the note (a reason) if any. */
export interface OrderHistoryEntry {
  readonly status: OrderStatus;
  readonly at: string;
  readonly by: Person;
  readonly note: string | null;
}

/** AC-14.2, design 5.7: a production order in full, exactly as `GET /production-orders/{number}` answers it. */
export interface ProductionOrder {
  readonly number: number;
  readonly finishedProductId: number;
  readonly finishedProductName: string;
  /** The finished product's unit, for example "Bag": the unit of the ordered and produced quantities. */
  readonly unit: string;
  readonly orderedQuantity: ApiNumber;
  readonly status: OrderStatus;
  readonly createdAt: string;
  readonly createdBy: Person;
  /** AC-19.1: filled at completion. */
  readonly producedQuantity: ApiNumber | null;
  /** D-9: produced less ordered, in the finished product's unit, signed. */
  readonly outputVariance: ApiNumber | null;
  /** D-9: the output variance in percent of the ordered quantity. */
  readonly outputVariancePercent: ApiNumber | null;
  /** AC-20.10: the tolerance in force when the order was completed, in percent. */
  readonly toleranceAtCompletionPercent: ApiNumber | null;
  /** AC-19.1: required only when leftover was entered, so a completed order may have none. */
  readonly completionReason: string | null;
  /** AC-21.1: filled when the order is cancelled. */
  readonly cancellationReason: string | null;
  /** In the recipe's line order. */
  readonly lines: readonly ProductionOrderLine[];
  readonly complementaryOrders: readonly LinkedComplementaryOrder[];
  /** Oldest first. */
  readonly history: readonly OrderHistoryEntry[];
}

/** AC-40.1, design 5.7: one row of the order list, as `GET /production-orders` answers it. */
export interface ProductionOrderSummary {
  readonly number: number;
  readonly finishedProductId: number;
  readonly finishedProductName: string;
  readonly unit: string;
  readonly orderedQuantity: ApiNumber;
  readonly status: OrderStatus;
  readonly createdAt: string;
  /** The time of the latest status change (the creation time while Created). */
  readonly statusChangedAt: string;
  readonly producedQuantity: ApiNumber | null;
}

/**
 * Design 5.8: a complementary order, exactly as the API answers it. Here because requesting one (US-45) starts on its
 * production order, `POST /production-orders/{number}/complementary-orders`; the complementary order screens (T-056,
 * T-057) can import this type rather than repeat it.
 */
export interface ComplementaryOrder {
  readonly number: number;
  /** The production order it belongs to. */
  readonly orderNumber: number;
  readonly status: ComplementaryOrderStatus;
  readonly reason: string;
  readonly requestedAt: string;
  readonly requestedBy: Person;
  /** The optional note of a rejection. */
  readonly decisionNote: string | null;
  /** "Parent order completed" or "Parent order cancelled" (AC-19.6, AC-21.4). */
  readonly cancellationNote: string | null;
  /** In the order they were requested. */
  readonly lines: readonly ComplementaryOrderLine[];
  readonly history: readonly ComplementaryOrderHistoryEntry[];
}

/** Design 5.8: one line of a complementary order. */
export interface ComplementaryOrderLine {
  readonly itemId: number;
  readonly itemName: string;
  readonly unit: string;
  readonly requestedAmount: ApiNumber;
  /** AC-18.1: the accepted range while PendingApproval or Approved; `null` in other statuses. */
  readonly sendRangeMin: ApiNumber | null;
  readonly sendRangeMax: ApiNumber | null;
  /** Filled when Sent. */
  readonly sentQuantity: ApiNumber | null;
}

/** Design 5.8: one status change of a complementary order. */
export interface ComplementaryOrderHistoryEntry {
  readonly status: ComplementaryOrderStatus;
  readonly at: string;
  readonly by: Person;
  readonly note: string | null;
}

/** The order list's path, without the "/api/v1" base. */
export const productionOrdersPath = '/production-orders';

/** The address of one order, without the "/api/v1" base: `/production-orders/12`. */
function orderPath(number: number): string {
  return `${productionOrdersPath}/${number}`;
}

// The reads (T-051; US-40, design 16.5 and 16.7).

/**
 * AC-40.1, F-6, design 16.5: one page of the order list (`GET /production-orders?status=...&page=...&pageSize=50`),
 * newest first. `status` left out lists every order.
 */
export function readProductionOrdersPage(
  status: OrderStatus | undefined,
  page: number,
): Promise<ApiResult<Page<ProductionOrderSummary>>> {
  // `status` is the API's own query name for this filter (design 5.7).
  return readPage<ProductionOrderSummary>(productionOrdersPath, { status, page });
}

/**
 * AC-40.2, AC-40.3, design 16.7: `GET /production-orders/{number}`, one order in full, with a fresh estimate per line
 * while it is Created. A `404` is a refusal with the API's "Order #99 not found." (F-12, AC-40.7).
 */
export function readProductionOrder(number: number): Promise<ApiResult<ProductionOrder>> {
  return apiRequest<ProductionOrder>('GET', orderPath(number));
}

// The changes. Each answers with the order (or the complementary order) as stored, which the screen then shows (F-4).

/** Design 5.7: the body of `POST /production-orders` (US-41). */
export interface CreateOrderRequest {
  /** The id of the finished product chosen in the picker (F-13: never built from typed text). */
  readonly finishedProductId: number;
  /** The typed digits, checked by F-7, written as a bare JSON number with no rounding (architecture 16). */
  readonly orderedQuantity: ExactDecimal;
}

/**
 * AC-41.1, AC-13.1: creates an order (`POST /production-orders`, Manager only). The `201` answer is the new order's
 * detail, Created, with its estimate.
 */
export function createProductionOrder(body: CreateOrderRequest): Promise<ApiResult<ProductionOrder>> {
  return apiRequest<ProductionOrder>('POST', productionOrdersPath, { body });
}

/** Design 5.7: one line of the send (US-42). */
export interface SendLineRequest {
  readonly itemId: number;
  /** The typed digits (F-7); zero is allowed. */
  readonly quantity: ExactDecimal;
}

/**
 * AC-42.2, AC-15.1: the one send of a Created order (`POST /production-orders/{number}/send`, Warehouse or Manager),
 * with every order line once, in line order, so a refusal's `lines[i]` is screen row `i`. The `200` answer is the
 * order, now InProduction.
 */
export function sendMaterials(number: number, lines: readonly SendLineRequest[]): Promise<ApiResult<ProductionOrder>> {
  return apiRequest<ProductionOrder>('POST', `${orderPath(number)}/send`, { body: { lines } });
}

/** Design 5.7: one line of the completion (US-43). */
export interface CompleteLineRequest {
  readonly itemId: number;
  /** The total of the material physically left in production storage (PRD row 1), as typed (F-7). */
  readonly leftover: ExactDecimal;
}

/** Design 5.7: the body of `POST /production-orders/{number}/complete` (US-43). */
export interface CompleteOrderRequest {
  readonly producedQuantity: ExactDecimal;
  /** Every order line once, in line order. */
  readonly lines: readonly CompleteLineRequest[];
  /** AC-19.1: required when any leftover is above 0. Leave it out (undefined) when the field is empty (design 16.9). */
  readonly reason?: string;
}

/**
 * AC-43.3, AC-19.2: completes an InProduction order (`POST /production-orders/{number}/complete`, Production or
 * Manager). The `200` answer is the order, Completed, with every variance. An undefined `reason` is left out of the
 * body, because `JSON.stringify` skips properties whose value is undefined.
 */
export function completeOrder(number: number, body: CompleteOrderRequest): Promise<ApiResult<ProductionOrder>> {
  return apiRequest<ProductionOrder>('POST', `${orderPath(number)}/complete`, { body });
}

/**
 * AC-44.1, AC-21.1: cancels a Created or InProduction order (`POST /production-orders/{number}/cancel`, Manager only)
 * with a reason. The API trims and checks the reason (1 to 500 characters) before the status (decision #104). The `200`
 * answer is the order, Cancelled, with `cancellationReason` filled.
 */
export function cancelOrder(number: number, reason: string): Promise<ApiResult<ProductionOrder>> {
  return apiRequest<ProductionOrder>('POST', `${orderPath(number)}/cancel`, { body: { reason } });
}

/** Design 5.8: one line of a request for extra material (US-45). */
export interface ExtraMaterialLineRequest {
  readonly itemId: number;
  readonly requestedAmount: ExactDecimal;
}

/** Design 5.8: the body of `POST /production-orders/{number}/complementary-orders` (US-45). */
export interface ExtraMaterialRequest {
  readonly reason: string;
  /**
   * Only the rows that were filled (design 16.10). A refusal's `lines[i]` is then position `i` in this list, which the
   * screen maps back to its row (`rowForPosition` of `fieldErrors`, src/api/http.ts).
   */
  readonly lines: readonly ExtraMaterialLineRequest[];
}

/**
 * AC-45.1, AC-16.1: requests extra material for an InProduction order (`POST
 * /production-orders/{number}/complementary-orders`, Production or Manager). The `201` answer is the new complementary
 * order, PendingApproval.
 */
export function requestExtraMaterial(number: number, body: ExtraMaterialRequest): Promise<ApiResult<ComplementaryOrder>> {
  return apiRequest<ComplementaryOrder>('POST', `${orderPath(number)}/complementary-orders`, { body });
}
