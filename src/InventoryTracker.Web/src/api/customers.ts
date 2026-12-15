/**
 * The customer endpoints, as the front end reads them (docs/02-design.md section 5.11; US-29, F-10, F-13).
 *
 * T-047 added the one read the pickers need: every customer, or only the active ones (all pages). The Customers screens
 * (T-060) added, below it, the list page, the record and the five changes a Seller or Manager makes (add, save,
 * deactivate, reactivate, delete; US-50), as new functions, without changing that read.
 */
import { apiRequest, type ApiResult } from './http';
import { readAllPages, readPage, type Page } from './paging';

/** Design 5.11: a person shown by their email (F-9), with the id the API gives them. */
export interface Person {
  readonly id: string;
  readonly email: string;
}

/** Design 5.11: one customer, exactly as the API sends it. */
export interface Customer {
  readonly id: number;
  readonly name: string;
  /** Null when the customer has no notes. */
  readonly notes: string | null;
  /** False for a deactivated customer, which is shown with " (inactive)" after its id (F-10). */
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly createdBy: Person;
}

/** The customer list's path, without the "/api/v1" base. */
export const customersPath = '/customers';

/**
 * F-13, design 12.9: every customer (`GET /customers`), or only the active ones (`GET /customers?isActive=true`),
 * read page after page of 100 until the whole list is in. A failed page fails the whole read.
 */
export function readAllCustomers(isActive?: boolean): Promise<ApiResult<Customer[]>> {
  // `isActive` is the API's own query name (design 5.11); left out, every customer is read.
  return readAllPages<Customer>(customersPath, { isActive });
}

// The Customers screens (T-060; US-50, design 16.18 to 16.20). New functions only; the read above is unchanged.

/** The address of one customer's record, without the "/api/v1" base: `/customers/4`. */
function customerPath(id: number): string {
  return `${customersPath}/${id}`;
}

/**
 * Design 5.11: the body of `POST /customers` and `PUT /customers/{id}`. A `PUT` is a full replacement, so both fields
 * are sent every time (AC-50.3); `notes` is `null` when the field is empty, which on Edit clears the stored notes
 * (design 16.20). The API trims both and judges every rule (lengths, characters, a name already taken).
 */
export interface CustomerRequest {
  readonly name: string;
  readonly notes: string | null;
}

/**
 * AC-50.1, F-6, design 16.18: one page of the Customers list (`GET /customers?isActive=...&page=...&pageSize=50`),
 * newest first. `isActive` left out lists every customer, active or not.
 */
export function readCustomersPage(isActive: boolean | undefined, page: number): Promise<ApiResult<Page<Customer>>> {
  return readPage<Customer>(customersPath, { isActive, page });
}

/** Design 16.19: one customer (`GET /customers/{id}`). A `404` ("Customer 3 not found.") is shown as 16.34 (F-12). */
export function readCustomer(id: number): Promise<ApiResult<Customer>> {
  return apiRequest<Customer>('GET', customerPath(id));
}

/** AC-50.2, AC-29.1: adds a customer (`POST /customers`, Seller or Manager). The `201` answer is the new customer. */
export function addCustomer(body: CustomerRequest): Promise<ApiResult<Customer>> {
  return apiRequest<Customer>('POST', customersPath, { body });
}

/** AC-50.3, AC-29.3: replaces a customer's name and notes (`PUT /customers/{id}`). The `200` answer is as stored. */
export function saveCustomer(id: number, body: CustomerRequest): Promise<ApiResult<Customer>> {
  return apiRequest<Customer>('PUT', customerPath(id), { body });
}

/**
 * AC-50.4, AC-29.4: deactivates a customer (`POST /customers/{id}/deactivate`, no body). The `200` answer is the
 * customer, now inactive; repeating it on an inactive customer succeeds and changes nothing (design 5.11).
 */
export function deactivateCustomer(id: number): Promise<ApiResult<Customer>> {
  return apiRequest<Customer>('POST', `${customerPath(id)}/deactivate`);
}

/** AC-50.4, AC-29.4: reactivates a customer (`POST /customers/{id}/reactivate`, no body); `200` with it active. */
export function reactivateCustomer(id: number): Promise<ApiResult<Customer>> {
  return apiRequest<Customer>('POST', `${customerPath(id)}/reactivate`);
}

/**
 * AC-50.5, AC-29.5: deletes a customer (`DELETE /customers/{id}`). The `204` answer has no body, so a success carries
 * `undefined`. A customer any sales order has named is refused with `409` "Deli Norte has sales orders and cannot be
 * deleted. Deactivate it instead.".
 */
export function deleteCustomer(id: number): Promise<ApiResult<undefined>> {
  return apiRequest<undefined>('DELETE', customerPath(id));
}
