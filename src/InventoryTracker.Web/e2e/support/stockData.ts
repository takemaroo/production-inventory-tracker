/**
 * Test data for the Stock screen (T-044): one unit, one raw material with a receipt, and one finished product, added
 * through the API as the first Manager, so the screen shows a real table (and the accessibility check judges it) rather
 * than its empty sentence. The names carry a random part, because the Edge and Chrome runs share one database and a
 * unit name must be unique (AC-06.2).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expect } from './fixtures.ts';
import { apiSignIn, firstManager } from './session.ts';

/** The items {@link addStockItems} made, by name, so a test can find their rows. */
export interface StockItems {
  readonly rawMaterial: string;
  readonly finishedProduct: string;
}

/**
 * Adds the unit and the two items, and receives 1,015.5 of the raw material into the Warehouse
 * (`POST /api/v1/receipts`, design 5.6). It is dated yesterday in UTC, the calendar the API judges receipt dates by,
 * so it is never in the future (AC-09.2).
 */
export async function addStockItems(request: APIRequestContext): Promise<StockItems> {
  const authorization = await apiSignIn(request, firstManager());
  const headers = { Authorization: authorization };
  const tag = randomBytes(4).toString('hex');

  async function post(path: string, data: object): Promise<{ id: number }> {
    const response = await request.post(path, { headers, data });
    expect(response.status(), `POST ${path}`).toBe(201);
    return (await response.json()) as { id: number };
  }

  const unit = await post('/api/v1/units', { name: `kg ${tag}` });
  const rawMaterial = `Flour ${tag}`;
  const finishedProduct = `Bread ${tag}`;
  const flour = await post('/api/v1/items', { name: rawMaterial, type: 'RawMaterial', unitId: unit.id });
  await post('/api/v1/items', { name: finishedProduct, type: 'FinishedProduct', unitId: unit.id });

  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await post('/api/v1/receipts', { itemId: flour.id, quantity: 1015.5, receiptDate: yesterday });

  return { rawMaterial, finishedProduct };
}
