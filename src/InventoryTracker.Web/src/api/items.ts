/**
 * The item endpoints, as the front end reads them (docs/02-design.md section 5.4; US-07, F-13).
 *
 * T-047 adds the reads the pickers need: every item of a type (all pages), and one item. The Items screens (T-049) add
 * their writes here as new functions, without changing these reads.
 */
import { apiRequest, type ApiResult } from './http';
import { readAllPages } from './paging';
import type { ItemType } from './stock';

/** Design 5.4: one item, exactly as the API sends it. */
export interface Item {
  readonly id: number;
  readonly name: string;
  /** Null when the item has no description. */
  readonly description: string | null;
  readonly type: ItemType;
  readonly unitId: number;
  /** The unit's name, for example "kg" or "Bag". Pickers show it after the id (design 12.9). */
  readonly unit: string;
  readonly createdAt: string;
}

/** The item list's path, without the "/api/v1" base. */
export const itemsPath = '/items';

/**
 * F-13, design 12.9: every item, or every item of one type (`GET /items?type=RawMaterial`), read page after page of
 * 100 until the whole list is in (500 items are 5 requests, PRD row 81). A failed page fails the whole read, so a
 * picker never offers part of a list as if it were all of it.
 */
export function readAllItems(type?: ItemType): Promise<ApiResult<Item[]>> {
  // `type` is the API's own query name for this filter (design 5.4); left out, every item is read.
  return readAllPages<Item>(itemsPath, { type });
}

/** `GET /items/{id}`: one item. A `404` is a refusal with the API's message (F-12). */
export function readItem(id: number): Promise<ApiResult<Item>> {
  // encodeURIComponent keeps the id one path segment whatever it holds; an id is a number, so it is unchanged.
  return apiRequest<Item>('GET', `${itemsPath}/${encodeURIComponent(String(id))}`);
}
