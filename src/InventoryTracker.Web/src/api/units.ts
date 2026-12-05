/**
 * The unit endpoints, as the front end reads them (docs/02-design.md section 5.3; US-06, F-13).
 *
 * T-047 added the one read the unit picker needs: every unit (all pages). The Units screens (T-048) added, below it,
 * the list page and the record they show and the three changes a Manager makes (add, rename, delete; US-56).
 */
import { apiRequest, type ApiResult } from './http';
import { readAllPages, readPage, type Page } from './paging';

/** Design 5.3: one unit of measure, exactly as the API sends it, for example `{ "id": 1, "name": "kg" }`. */
export interface Unit {
  readonly id: number;
  readonly name: string;
}

/** The unit list's path, without the "/api/v1" base. */
export const unitsPath = '/units';

/** F-13, design 12.9: every unit (`GET /units`), read page after page of 100. A failed page fails the whole read. */
export function readAllUnits(): Promise<ApiResult<Unit[]>> {
  return readAllPages<Unit>(unitsPath);
}

// The Units screens (T-048; US-56, design 16.24 and 16.25). New functions only; the read above is unchanged.

/** The address of one unit's record, without the "/api/v1" base: `/units/1`. */
function unitPath(id: number): string {
  return `${unitsPath}/${id}`;
}

/** Design 5.3: the body of `POST /units` and `PUT /units/{id}`. The API trims the name and judges every rule. */
interface UnitNameRequest {
  readonly name: string;
}

/** AC-56.1, F-6, design 16.24: one page of the Units list (`GET /units?page=...&pageSize=50`), newest first. */
export function readUnitsPage(page: number): Promise<ApiResult<Page<Unit>>> {
  return readPage<Unit>(unitsPath, { page });
}

/** Design 16.25: one unit (`GET /units/{id}`). A `404` ("Unit 9 not found.") is a refusal the screen shows as 16.34. */
export function readUnit(id: number): Promise<ApiResult<Unit>> {
  return apiRequest<Unit>('GET', unitPath(id));
}

/** AC-56.2, AC-06.1: adds a unit (`POST /units`, Manager only). The `201` answer is the new unit, with its id. */
export function addUnit(name: string): Promise<ApiResult<Unit>> {
  const body: UnitNameRequest = { name };
  return apiRequest<Unit>('POST', unitsPath, { body });
}

/** AC-56.3, AC-06.3: renames a unit (`PUT /units/{id}`, Manager only). The `200` answer is the unit as stored. */
export function renameUnit(id: number, name: string): Promise<ApiResult<Unit>> {
  const body: UnitNameRequest = { name };
  return apiRequest<Unit>('PUT', unitPath(id), { body });
}

/**
 * AC-56.4, AC-06.4: deletes a unit (`DELETE /units/{id}`, Manager only). The `204` answer has no body, so a success
 * carries `undefined`. A unit an item uses is refused with `409` "Unit is used by one or more items.".
 */
export function deleteUnit(id: number): Promise<ApiResult<undefined>> {
  return apiRequest<undefined>('DELETE', unitPath(id));
}
