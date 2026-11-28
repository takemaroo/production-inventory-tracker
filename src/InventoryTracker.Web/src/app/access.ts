/**
 * What an address shows for the person signed in: its screen, 16.33 Not allowed, or 16.34 Not found (US-36;
 * design 12.1, 12.10; architecture 17). The frame, the screen gate, the menu and record links all ask here, so they
 * always agree.
 */
import { matchRoutes, type RouteObject } from 'react-router';
import type { Role } from '../session/session';
import { checkParam } from './routeParams';
import { screenRoutes, type ScreenParams, type ScreenRoute } from './routes';

/** What {@link resolveAddress} found. */
export type AddressOutcome =
  /** A screen the user may open, with its checked values. */
  | { readonly kind: 'screen'; readonly route: ScreenRoute; readonly params: ScreenParams }
  /** AC-36.2, design 16.33: a screen none of the user's roles can open. */
  | { readonly kind: 'not-allowed'; readonly route: ScreenRoute }
  /** Design 16.34 "Page not found": no screen has this address, or a value in it cannot be a record (abc, 0). */
  | { readonly kind: 'not-found' };

// React Router's own matcher is used on the table, so this file finds exactly the screen the router draws: the same
// ranking (a fixed segment such as "new" beats a value), letter case ignored, a trailing slash allowed. `matchRoutes`
// takes "route objects", plain objects with a `path` (src/app/AppRoutes.tsx explains them); each one here keeps its
// position in the table in `id`.
const matchable: RouteObject[] = screenRoutes.map((route, index) => ({ id: String(index), path: route.path }));

/**
 * Design 12.1 and 12.10, architecture 17: what `pathname` (the address without its query) shows for a user with
 * `roles`. The checks run in this order, before anything is drawn or requested:
 *
 * 1. an address that is in no row of the table is Not found;
 * 2. a value that fails its check (`/production-orders/abc`, `/production-orders/0`, a user id of the wrong shape) is
 *    Not found too, whatever the roles: it is not a screen address at all (design 12.1);
 * 3. a screen none of the roles may open is Not allowed (AC-36.2). Several roles open what any of them opens.
 */
export function resolveAddress(pathname: string, roles: readonly Role[]): AddressOutcome {
  const match = matchRoutes(matchable, pathname)?.at(-1);
  const route = match === undefined ? undefined : screenRoutes[Number(match.route.id)];
  if (match === undefined || route === undefined) {
    return { kind: 'not-found' };
  }

  const params: Record<string, string> = {};
  for (const [name, kind] of Object.entries(route.params)) {
    const value = checkParam(kind, match.params[name]);
    if (value === null) {
      return { kind: 'not-found' };
    }
    params[name] = value;
  }

  if (!route.roles.some((role) => roles.includes(role))) {
    return { kind: 'not-allowed', route };
  }
  return { kind: 'screen', route, params };
}

/**
 * AC-36.1, AC-36.5: true when the user's roles can open the address (a path, with or without a query). The menu shows
 * an entry only when this is true, and a record link is plain text when it is false.
 */
export function canOpen(roles: readonly Role[], address: string): boolean {
  const pathname = address.split(/[?#]/, 1)[0] ?? '';
  return resolveAddress(pathname, roles).kind === 'screen';
}
