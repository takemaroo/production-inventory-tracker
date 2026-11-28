import { BrowserRouter } from 'react-router';
import { SessionProvider } from '../session/SessionContext';
import { AppRoutes } from './AppRoutes';

/**
 * The root component of the front end.
 *
 * A React component is a function that returns what to show, written in JSX (HTML-like tags inside TypeScript).
 * React turns the JSX into page elements and updates them when the data changes. Text placed between tags is always
 * inserted as text, never as HTML, which is the "text binding only" rule of AC-37.2.
 *
 * SessionProvider is outermost, so every screen can read the session and the whole page blanks when it ends
 * (architecture 15). BrowserRouter reads the address bar and lets the components below react to it without reloading
 * the page; Back and Forward move between the screens visited (AC-36.3). AppRoutes draws the screen for the address,
 * from the route table (src/app/routes.tsx, src/app/AppRoutes.tsx).
 *
 * The session module itself is started in src/main.tsx, before this component is first drawn.
 */
export function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </SessionProvider>
  );
}
