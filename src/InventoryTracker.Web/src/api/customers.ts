/**
 * The customer endpoints, as the front end reads them (docs/02-design.md section 5.11; US-29, F-10, F-13).
 *
 * T-047 adds the one read the pickers need: every customer, or only the active ones (all pages). The Customers screens
 * (T-060) add their reads and writes here as new functions, without changing this one.
 */
import type { ApiResult } from './http';
import { readAllPages } from './paging';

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
