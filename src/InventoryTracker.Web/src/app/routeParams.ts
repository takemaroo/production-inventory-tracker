/**
 * The checks on the values inside a screen address, such as the `12` in `/production-orders/12` (architecture 17,
 * design 12.1). They run before any request: an address whose value cannot be a record shows 16.34 "Page not found"
 * at once, and nothing is asked of the API.
 */

/** The kinds of value an address can carry. */
export type ParamKind =
  /** A record's number or id: a whole number the API keeps as a C# `int` (orders, returns, customers, units, items). */
  | 'record-number'
  /** A user's id: the GUID text ASP.NET Core Identity gives each account, "8b1c2f9e-..." (architecture 3.2). */
  | 'user-id';

/** The largest number the API's `int` record numbers and ids can hold. */
export const largestRecordNumber = 2_147_483_647;

/**
 * Architecture 17: a record number in an address, or null when it cannot be one. Digits only, from 1 to 2,147,483,647,
 * the same rule as the page number in the address (`pageFromAddress`, decision #259 b), so "abc", "0", "-1", "2.5",
 * "1e3" and "2147483648" all give null. Leading zeros are read as the number they write ("012" is 12), as the API
 * itself reads them.
 */
export function parseRecordNumber(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) {
    return null;
  }
  const number = Number(value);
  return number >= 1 && number <= largestRecordNumber ? number : null;
}

// Identity writes a new user's id as Guid.ToString(): 32 hexadecimal digits in groups of 8-4-4-4-12, lower case.
// Upper case is accepted too, because the API reads a GUID in any letter case.
const userIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Architecture 17: true when an address value has the shape of the API's user ids. */
export function isUserId(value: string | undefined): boolean {
  return value !== undefined && userIdPattern.test(value);
}

/**
 * The value as the screen should use it, or null when the address is not a screen. A record number is written back as
 * plain digits ("012" becomes "12"), so the title says "Order #12" and the screen, which reads these values with
 * `useScreenParams` (src/app/screenParams.tsx), asks the API for order 12, whatever was typed.
 */
export function checkParam(kind: ParamKind, value: string | undefined): string | null {
  switch (kind) {
    case 'record-number': {
      const number = parseRecordNumber(value);
      return number === null ? null : String(number);
    }
    case 'user-id':
      return isUserId(value) ? (value ?? null) : null;
  }
}
