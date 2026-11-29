import type { MouseEvent, Ref } from 'react';
import { Link } from 'react-router';
import { signOut, type SessionUser } from '../session/session';
import { homePath } from '../session/signInAddress';
import { canOpen } from './access';
import { BrandMark } from './BrandMark';
import { productName } from './documentTitle';
import { Identity } from './Identity';
import { notificationsLabel, notificationsPath } from './menuEntries';
import { useNotificationCount } from './notificationCount';

/** The address of Change password (design 12.1, 16.2), in the header and the menu panel. */
export const changePasswordPath = '/change-password';

/** The props of {@link Header}. */
export interface HeaderProps {
  readonly user: SessionUser;
  /** Whether the menu panel is open (below 1024 px), for the Menu button's `aria-expanded`. */
  readonly menuOpen: boolean;
  readonly onOpenMenu: () => void;
  /** The Menu button, so the frame can give it focus back when the panel closes (design 13). */
  readonly menuButtonRef: Ref<HTMLButtonElement>;
  /** The skip link was used: the frame moves focus to the main area (design 19). */
  readonly onSkip: () => void;
  /** True while the menu panel is open: the header is then "inert" (see src/app/Frame.tsx). */
  readonly inert: boolean;
}

/**
 * Design 12.2 item 2, the header of every signed-in screen, in the keyboard order of design 19. It is the page's
 * `<header>` landmark (a screen reader's "banner"), so its parts can be jumped to.
 *
 * - The skip link "Skip to content", the first thing Tab reaches, shown only while it has focus (the stylesheet's
 *   `skip` class). Keyboard users press Enter on it to jump over the header and the menu straight to the screen.
 * - Below 1024 px, the Menu button, which opens the menu panel. Its `aria-expanded` tells a screen reader whether the
 *   panel it controls (`aria-controls`, the menu's id) is open. At 1024 px and wider the stylesheet hides it, because
 *   the menu column is always there (design 12.2).
 * - The logo's symbol ({@link BrandMark}, decorative) and "Production & Inventory Tracker" as live text, a link to
 *   Stock. Below 640 px the name is hidden from sight but stays the link's name (decision #220).
 * - On the right: "Notifications (3)" for a user who can open Notifications (the Manager, AC-49.3); then, at 1024 px
 *   and wider only (the `who` and `hdr-only` classes), the identity, "Change password" and "Sign out" (AC-34.2).
 *   Below 1024 px those three are at the top of the menu panel instead (decision #196).
 */
export function Header({ user, menuOpen, onOpenMenu, menuButtonRef, onSkip, inert }: HeaderProps) {
  const count = useNotificationCount();

  function handleSkip(event: MouseEvent<HTMLAnchorElement>) {
    // Design 19: "the skip link moves focus to the main area". The link keeps href="#main" so it is a real link; the
    // click is handled here, so focus moves for certain and the address does not get "#main" added to it.
    event.preventDefault();
    onSkip();
  }

  return (
    <header className="header" inert={inert}>
      <a className="skip" href="#main" onClick={handleSkip}>
        Skip to content
      </a>
      <button
        className="btn btn--secondary menu-btn"
        type="button"
        aria-expanded={menuOpen}
        aria-controls="menu"
        onClick={onOpenMenu}
        ref={menuButtonRef}
      >
        Menu
      </button>
      <Link className="brand" to={homePath}>
        {/* The logo's symbol, decorative: the name beside it is the link's name (src/app/BrandMark.tsx). */}
        <BrandMark />
        <span className="brand__name">{productName}</span>
      </Link>
      <div className="header__end">
        {canOpen(user.roles, notificationsPath) ? <Link to={notificationsPath}>{notificationsLabel(count)}</Link> : null}
        <span className="who">
          <Identity user={user} />
        </span>
        <Link className="hdr-only" to={changePasswordPath}>
          Change password
        </Link>
        {/* AC-34.4: no dialog; the session ends and the sign-in screen loads (src/session/session.ts). */}
        <button className="btn btn--secondary hdr-only" type="button" onClick={signOut}>
          Sign out
        </button>
      </div>
    </header>
  );
}
