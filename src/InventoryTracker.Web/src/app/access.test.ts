import { describe, expect, it } from 'vitest';
import type { Role } from '../session/session';
import { canOpen, resolveAddress } from './access';
import { checkParam, isUserId, parseRecordNumber } from './routeParams';
import { screenRoutes } from './routes';

// Unit tests of the route table's rules (architecture 17, design 12.1 and 12.10). The expected rows are typed out from
// design 12.1 here, never read from the table under test, so a wrong row in the table fails.

const W: Role = 'Warehouse';
const P: Role = 'Production';
const M: Role = 'Manager';
const S: Role = 'Seller';

// Design 12.1, every row: a sample address and the roles that may open it.
const designTable: readonly (readonly [string, readonly Role[]])[] = [
  ['/change-password', [W, P, M, S]],
  ['/stock', [W, P, M, S]],
  ['/receipts/new', [W, M]],
  ['/production-orders', [W, P, M]],
  ['/production-orders/new', [M]],
  ['/production-orders/12', [W, P, M]],
  ['/production-orders/12/send', [W, M]],
  ['/production-orders/12/complete', [P, M]],
  ['/production-orders/12/request-material', [P, M]],
  ['/complementary-orders', [W, P, M]],
  ['/complementary-orders/3', [W, P, M]],
  ['/complementary-orders/3/send', [W, M]],
  ['/returns', [W, P, M]],
  ['/returns/new', [M]],
  ['/returns/5', [W, P, M]],
  ['/notifications', [M]],
  ['/customers', [W, M, S]],
  ['/customers/4', [W, M, S]],
  ['/customers/new', [M, S]],
  ['/customers/4/edit', [M, S]],
  ['/sales-orders', [W, M, S]],
  ['/sales-orders/new', [M, S]],
  ['/sales-orders/2', [W, M, S]],
  ['/units', [W, P, M, S]],
  ['/units/1', [W, P, M, S]],
  ['/items', [W, P, M, S]],
  ['/items/new', [M]],
  ['/items/3/edit', [M]],
  ['/items/7', [W, P, M, S]],
  ['/items/7/recipe', [M]],
  ['/users', [M]],
  ['/users/new', [M]],
  ['/users/8b1c2f9e-4d3a-4b6e-9f10-2a3b4c5d6e7f', [M]],
];

describe('design 12.1: the route table holds every screen with its roles (AC-36.2, F-11)', () => {
  // T-042 criterion "the whole route table": one row per address of design 12.1, nothing more.
  it('has one route per design row', () => {
    expect(screenRoutes).toHaveLength(designTable.length);
  });

  // AC-36.2, design 12.10: each address opens for exactly its roles, and shows Not allowed for every other single role.
  it.each(designTable)('%s opens for exactly its roles', (address, allowed) => {
    for (const role of [W, P, M, S]) {
      const expected = allowed.includes(role) ? 'screen' : 'not-allowed';
      expect({ role, kind: resolveAddress(address, [role]).kind }).toEqual({ role, kind: expected });
    }
  });

  // Design 12.10: a user with several roles opens what any of them opens.
  it('gives several roles everything any of them allows', () => {
    expect(resolveAddress('/production-orders/12', [P, S]).kind).toBe('screen');
    expect(resolveAddress('/sales-orders/2', [P, S]).kind).toBe('screen');
    expect(resolveAddress('/receipts/new', [P, S]).kind).toBe('not-allowed');
  });

  // Architecture 17: every value in a path has a check, so no unchecked value can reach a screen.
  it('declares a check for every value in every path', () => {
    for (const route of screenRoutes) {
      const names = [...route.path.matchAll(/:(\w+)/g)].map((match) => match[1]);
      expect({ path: route.path, names: Object.keys(route.params) }).toEqual({ path: route.path, names });
    }
  });

  // A fixed segment wins over a value: "new" is the form, never a record called "new".
  it('opens the new-record forms, not a record called "new"', () => {
    const outcome = resolveAddress('/production-orders/new', [M]);
    expect(outcome.kind === 'screen' ? outcome.route.path : null).toBe('/production-orders/new');
  });
});

describe('architecture 17: values are checked before any request (16.34)', () => {
  // T-042 criterion: /production-orders/abc, /0 and /2147483648 show 16.34; the largest int opens.
  it.each([
    '/production-orders/abc',
    '/production-orders/0',
    '/production-orders/2147483648',
    '/production-orders/-1',
    '/production-orders/1.5',
    '/production-orders/1e3',
    '/production-orders/12/nope',
    '/customers/abc/edit',
    '/users/not-a-user-id',
    '/users/8b1c2f9e-4d3a-4b6e-9f10-2a3b4c5d6e7',
    '/nope',
    '/api-docs',
  ])('%s is Not found', (address) => {
    expect(resolveAddress(address, [M]).kind).toBe('not-found');
  });

  // Design 12.1: a value that cannot be a record is not a screen address at all, whatever the roles.
  it('says Not found, not Not allowed, for a bad value on a screen the role cannot open', () => {
    expect(resolveAddress('/production-orders/abc', [S]).kind).toBe('not-found');
  });

  it('opens the largest record number and reads leading zeros as the number', () => {
    const largest = resolveAddress('/production-orders/2147483647', [M]);
    const padded = resolveAddress('/production-orders/012', [M]);
    expect(largest.kind === 'screen' ? largest.route.title(largest.params) : null).toBe('Order #2147483647');
    expect(padded.kind === 'screen' ? padded.route.title(padded.params) : null).toBe('Order #12');
  });

  it('parses record numbers and user ids', () => {
    expect(parseRecordNumber('1')).toBe(1);
    expect(parseRecordNumber('2147483647')).toBe(2_147_483_647);
    expect(parseRecordNumber('2147483648')).toBeNull();
    expect(parseRecordNumber('')).toBeNull();
    expect(parseRecordNumber(undefined)).toBeNull();
    expect(isUserId('8B1C2F9E-4D3A-4B6E-9F10-2A3B4C5D6E7F')).toBe(true);
    expect(isUserId('8b1c2f9e4d3a4b6e9f102a3b4c5d6e7f')).toBe(false);
    expect(checkParam('user-id', '8b1c2f9e-4d3a-4b6e-9f10-2a3b4c5d6e7f')).toBe('8b1c2f9e-4d3a-4b6e-9f10-2a3b4c5d6e7f');
  });
});

describe('canOpen (AC-36.1, AC-36.5)', () => {
  // AC-36.5: the address may carry a query string.
  it('reads the path of an address with a query', () => {
    expect(canOpen([W], '/production-orders?status=Created&page=2')).toBe(true);
    expect(canOpen([S], '/production-orders/12?x=1')).toBe(false);
  });

  // An unknown address is never openable, so no link can point at nothing.
  it('is false for an address that is not a screen', () => {
    expect(canOpen([M], '/nope')).toBe(false);
  });
});
