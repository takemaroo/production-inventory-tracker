import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useSession } from '../session/SessionContext';
import { resolveAddress } from './access';
import { Footer } from './Footer';
import { Header } from './Header';
import { IdleWarning } from './IdleWarning';
import { Menu } from './Menu';
import { NotificationCountProvider } from './notificationCount';

// Design 20.1: the desktop layout starts here, where the menu is a column and there is no panel to have open.
const desktopQuery = '(min-width: 1024px)';

/**
 * The page frame of every signed-in screen (design 12.2, 13, 19; F-15), top to bottom: the header (with the skip link),
 * the menu, the main area with the screen, and the footer. The stylesheet lays them out for each width; the frame
 * only opens and closes the menu panel (architecture 18).
 *
 * **Nested routes and `Outlet`.** In the route table (src/app/AppRoutes.tsx) every screen is a child of one parent
 * route whose element is this frame. React Router draws the parent, and `<Outlet />` marks the place inside it where the
 * matched child, the screen, is drawn. So the frame is written once and stays on the page while only the screen inside
 * changes when the address does.
 *
 * **Landmarks.** `<header>`, `<nav>` (named "Main menu"), `<main>` and `<footer>` are the page's landmarks (design 19):
 * a screen reader lists them and jumps between them. The main area has `tabindex="-1"` so the skip link can give it
 * focus, without making it a Tab stop of its own.
 *
 * **The menu panel and focus** (design 13), below 1024 px:
 * - "Menu" opens the panel and focus moves to "Close menu".
 * - While it is open, the header and the main area are `inert`: the browser then skips them for Tab, clicks and screen
 *   readers, as if they were not there, so only the panel can be used.
 * - Escape, "Close menu", choosing an entry or any other change of address (Back, Forward) closes it, and focus goes
 *   back to "Menu".
 * - If the window grows to the desktop width while it is open, it closes: the column needs no closing, and the rest of
 *   the page must not stay inert.
 *
 * **The idle warning** (AC-34.7a) is drawn here too, so it watches every signed-in screen (src/app/IdleWarning.tsx).
 */
export function Frame() {
  const user = useSession();
  const location = useLocation();
  // The history entry the panel was opened on (React Router gives each entry its own `key`), or null when closed. The
  // panel counts as open only while that entry is still the one shown, so any change of address closes it: an entry
  // chosen, a link, Back or Forward (review of T-042).
  const [openOnEntry, setOpenOnEntry] = useState<string | null>(null);
  if (openOnEntry !== null && openOnEntry !== location.key) {
    // The address has moved on: forget the entry, so coming Forward to it again does not reopen the panel. Setting
    // state while drawing is React's way to adjust state to a changed input; React draws again at once, before
    // showing anything, so this needs no effect and the panel never shows for a moment on the new screen.
    setOpenOnEntry(null);
  }
  const menuOpen = openOnEntry !== null && openOnEntry === location.key;
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const mainArea = useRef<HTMLElement>(null);
  // Whether the panel was open at the last draw, so focus goes back to Menu only when it has just closed, not when the
  // page first appears.
  const wasOpen = useRef(false);

  // useCallback keeps the same function between draws, so the menu is not told of a "new" handler each time.
  const openMenu = useCallback(() => setOpenOnEntry(location.key), [location.key]);
  const closeMenu = useCallback(() => setOpenOnEntry(null), []);

  // Design 13: focus to "Close menu" when the panel opens, back to "Menu" when it closes. This runs after React has put
  // the change into the page (panel displayed, header no longer inert), so the element can take focus.
  //
  // **useLayoutEffect, not useEffect** (decision #286). Both run after React has changed the page, but at different
  // times. A layout effect runs at once, in the same step as the change, before the browser shows anything. A plain
  // effect may wait: after a click or a key React runs it straight away, but after a "transition" it runs in a later
  // step, after the browser has shown the page. React Router draws every change of address as a transition, so on
  // Back or Forward a plain effect let the browser show the panel closing while focus stayed on its "Close menu"
  // button, with the rest of the page no longer inert, until that later step came (a CI test caught it). The layout
  // effect moves focus in the same step as the closing, so there is no such moment.
  useLayoutEffect(() => {
    if (menuOpen) {
      closeButton.current?.focus();
    } else if (wasOpen.current) {
      menuButton.current?.focus();
    }
    wasOpen.current = menuOpen;
  }, [menuOpen]);

  // Close the panel if the window becomes desktop-wide while it is open. `matchMedia` asks the browser about a media
  // query, the same kind the stylesheet uses, and can tell us when its answer changes. (The simulated test page has no
  // matchMedia, so it is checked for.)
  useEffect(() => {
    if (!menuOpen || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const desktop = window.matchMedia(desktopQuery);
    const closeOnDesktop = () => {
      if (desktop.matches) {
        setOpenOnEntry(null);
      }
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [menuOpen]);

  // RequireSession draws the frame only with a session, so this is never null here; the check keeps TypeScript sure.
  if (user === null) {
    return null;
  }

  // Design 13 and 16.33: the current entry is the screen's, and none on Not allowed or Not found.
  const outcome = resolveAddress(location.pathname, user.roles);
  const current = outcome.kind === 'screen' ? outcome.route.menu : null;

  return (
    <NotificationCountProvider>
      <div className="app">
        <Header
          user={user}
          menuOpen={menuOpen}
          onOpenMenu={openMenu}
          menuButtonRef={menuButton}
          onSkip={() => mainArea.current?.focus()}
          inert={menuOpen}
        />
        <Menu user={user} current={current} open={menuOpen} onClose={closeMenu} closeButtonRef={closeButton} />
        <div className="main" inert={menuOpen}>
          <main className="content" id="main" tabIndex={-1} ref={mainArea}>
            <Outlet />
          </main>
          <Footer />
        </div>
      </div>
      {/* AC-34.7, AC-34.7a: the idle watcher and its warning, on every signed-in screen and only there. It sits outside
          the header, menu and main area on purpose: those are inert while the menu panel is open, and a dialog inside
          an inert element is inert too, even in the top layer. */}
      <IdleWarning />
    </NotificationCountProvider>
  );
}
