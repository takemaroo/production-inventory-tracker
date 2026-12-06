/**
 * The item endpoints, as the front end reads them (docs/02-design.md section 5.4; US-07, F-13).
 *
 * T-047 added the reads the pickers need: every item of a type (all pages), and one item. The Items screens (T-049)
 * added, below them, the list page and the three changes a Manager makes (add, save, delete; US-57), as new functions,
 * without changing these reads.
 */
import { apiRequest, type ApiResult } from './http';
import { readAllPages, readPage, type Page } from './paging';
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

// The Items screens (T-049; US-57, design 16.26 to 16.28). New functions only; the reads above are unchanged.

/** The address of one item's record, without the "/api/v1" base: `/items/7`. */
function itemPath(id: number): string {
  return `${itemsPath}/${id}`;
}

/**
 * Design 5.4: the body of `POST /items` and `PUT /items/{id}`. A `PUT` is a full replacement, so all four fields are
 * sent every time (AC-57.3). The API trims the name and description and judges every rule (lengths, characters, a
 * name already taken, a type or unit change of an item in use).
 */
export interface ItemRequest {
  readonly name: string;
  /** Optional: an empty description is stored as none (design 5.4). */
  readonly description: string;
  readonly type: ItemType;
  /** The id of the unit chosen in the picker (F-13: never built from typed text). */
  readonly unitId: number;
}

/**
 * AC-57.1, F-6, design 16.26: one page of the Items list (`GET /items?type=...&page=...&pageSize=50`), newest first.
 * `type` left out lists every item.
 */
export function readItemsPage(type: ItemType | undefined, page: number): Promise<ApiResult<Page<Item>>> {
  return readPage<Item>(itemsPath, { type, page });
}

/** AC-57.2, AC-07.1: adds an item (`POST /items`, Manager only). The `201` answer is the new item, with its id. */
export function addItem(body: ItemRequest): Promise<ApiResult<Item>> {
  return apiRequest<Item>('POST', itemsPath, { body });
}

/**
 * AC-57.3, AC-07.3: replaces an item's four fields (`PUT /items/{id}`, Manager only). The `200` answer is the item as
 * stored. Changing the type or unit of an item in use is refused with `409` "Type and unit cannot change once the
 * item is in use.".
 */
export function saveItem(id: number, body: ItemRequest): Promise<ApiResult<Item>> {
  return apiRequest<Item>('PUT', itemPath(id), { body });
}

/**
 * AC-57.4, AC-07.4: deletes an item (`DELETE /items/{id}`, Manager only). The `204` answer has no body, so a success
 * carries `undefined`. An item in use is refused with `409` "{item} has movements, recipe lines, order lines or sales
 * order lines and cannot be deleted.".
 */
export function deleteItem(id: number): Promise<ApiResult<undefined>> {
  return apiRequest<undefined>('DELETE', itemPath(id));
}
