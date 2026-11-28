import { Navigate, useRoutes, type RouteObject } from 'react-router';
import { SignInScreen } from '../screens/auth/SignInScreen';
import { homePath, signInPath } from '../session/signInAddress';
import { Frame } from './Frame';
import { RequireSession } from './RequireSession';
import { screenRoutes } from './routes';
import { ScreenGate } from './ScreenGate';

/**
 * The router's routes, built from the route table (src/app/routes.tsx).
 *
 * **Route objects.** React Router can be given its routes as plain objects instead of `<Route>` tags: each has a
 * `path` and an `element` (what to draw when the address matches), and may have `children`, routes nested inside it.
 * Objects let the whole table be built from data with `map`, so no screen can be forgotten in the router once it is
 * in the table.
 *
 * **Nesting.** The third object has no path of its own: it is a "layout route". It matches whenever one of its
 * children does, draws its element (RequireSession, then the frame), and the frame's `<Outlet />` draws the matched
 * child inside the main area. The last child, `"*"`, matches any address no other route does.
 *
 * - `/sign-in`: the sign-in screen (design 16.1), the one screen without the frame or a session.
 * - `/`: opens Stock, replacing the history entry (design 12.3, architecture 17).
 * - Everything else needs a session (AC-34.1). Each address of the table shows its screen through the gate (role and
 *   value checks, AC-36.2, architecture 17); any other address shows 16.34 "Page not found".
 */
const routes: RouteObject[] = [
  { path: signInPath, element: <SignInScreen /> },
  { path: '/', element: <Navigate to={homePath} replace /> },
  {
    element: (
      <RequireSession>
        <Frame />
      </RequireSession>
    ),
    children: [
      ...screenRoutes.map((route): RouteObject => ({ path: route.path, element: <ScreenGate /> })),
      { path: '*', element: <ScreenGate /> },
    ],
  },
];

/**
 * Draws the screen for the address. `useRoutes` is the hook form of `<Routes>`: it picks the route objects that match
 * the address best and returns what to draw. It must be inside the BrowserRouter (src/app/App.tsx).
 */
export function AppRoutes() {
  return useRoutes(routes);
}
