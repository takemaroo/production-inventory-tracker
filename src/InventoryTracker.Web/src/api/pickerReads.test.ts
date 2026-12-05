import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAllCustomers } from './customers';
import { readAllItems, readItem } from './items';
import { readAllUnits } from './units';

// The pickers' reads (T-047; design 12.9 "Sources", design 5.3, 5.4, 5.11; F-13): each asks for every page of 100 under
// the API's own query names. fetch is a stub; no real network.
const fetchStub = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchStub.mockReset();
  const emptyPage = { items: [], page: 1, pageSize: 100, totalCount: 0 };
  fetchStub.mockImplementation(async () => new Response(JSON.stringify(emptyPage)));
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function addresses(): string[] {
  return fetchStub.mock.calls.map(([input]) => String(input));
}

describe('picker sources (design 12.9)', () => {
  // Design 12.9: raw materials GET /items?type=RawMaterial; finished products ?type=FinishedProduct; any item
  // GET /items.
  it('reads items, by type or all, 100 per page', async () => {
    await readAllItems('RawMaterial');
    await readAllItems('FinishedProduct');
    await readAllItems();
    expect(addresses()).toEqual([
      '/api/v1/items?type=RawMaterial&page=1&pageSize=100',
      '/api/v1/items?type=FinishedProduct&page=1&pageSize=100',
      '/api/v1/items?page=1&pageSize=100',
    ]);
  });

  // Design 12.9: active customers GET /customers?isActive=true; every customer GET /customers.
  it('reads customers, active only or all, 100 per page', async () => {
    await readAllCustomers(true);
    await readAllCustomers();
    expect(addresses()).toEqual([
      '/api/v1/customers?isActive=true&page=1&pageSize=100',
      '/api/v1/customers?page=1&pageSize=100',
    ]);
  });

  // Design 12.9: units GET /units.
  it('reads units, 100 per page', async () => {
    await readAllUnits();
    expect(addresses()).toEqual(['/api/v1/units?page=1&pageSize=100']);
  });

  // Design 5.4: one item, GET /items/{id}.
  it('reads one item by its id', async () => {
    await readItem(7);
    expect(addresses()).toEqual(['/api/v1/items/7']);
  });
});
