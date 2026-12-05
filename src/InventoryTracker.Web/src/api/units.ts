/**
 * The unit endpoints, as the front end reads them (docs/02-design.md section 5.3; US-06, F-13).
 *
 * T-047 adds the one read the unit picker needs: every unit (all pages). The Units screens (T-048) add their writes
 * here as new functions, without changing this one.
 */
import type { ApiResult } from './http';
import { readAllPages } from './paging';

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
