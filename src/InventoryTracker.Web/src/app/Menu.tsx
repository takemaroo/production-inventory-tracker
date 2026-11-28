import { useEffect, useRef, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import { signOut, type SessionUser } from '../session/session';
import { canOpen } from './access';
import { changePasswordPath } from './Header';
import { Identity } from './Identity';
import { menuEntries, menuGroups, notificationsLabel, type MenuEntry, type MenuEntryId, type MenuGroupName } from './menuEntries';
import { useNotificationCount } from './notificationCount';

/** The props of {@link Menu}. */
export interface MenuProps {
  readonly user: SessionUser;
  /** Design 13: the entry of the screen open (or of the list a detail belongs to), or null for none (16.33, 16.34). */
  readonly current: MenuEntryId | null;
  /** Below 1024 px: whether the panel is open. */
  readonly open: boolean;
  readonly onClose: () => void;
  /** "Close menu", which gets focus when the panel opens (design 13). */
  readonly closeButtonRef: Ref<HTMLButtonElement>;
}

/** The menu's id, which the Menu button's `aria-controls` names. */
export const menuId = 'menu';

// The controls inside the panel that Tab can reach: its links and buttons (it has no other kind).
const focusableSelector = 'a[href], button';

/**
 * The main menu (US-36, design 12.2 item 3 and 13): the page's `<nav>` landmark, named "Main menu", so a screen reader
 * can list it and jump to it.
 *
 * - AC-36.1: exactly the entries whose screen the user's roles can open, in design 13's order; a group with no entry
 *   left is hidden with them. The group names are plain labels, not headings or links; each list is labelled by its
 *   group name (`aria-labelledby`).
 * - Design 13: the current entry has `aria-current="page"`, which the stylesheet draws as a pale green ground, a green
 *   bar on the left and bold text, so it does not rely on colour alone.
 * - At 1024 px and wider the stylesheet shows it as the 232 px column. Below that it is hidden until the Menu button
 *   opens it as a panel over the whole screen (the class `is-open`), with "Close menu", the identity, "Change
 *   password" and "Sign out" at its top (decision #196).
 * - Design 13 and 19, while the panel is open: Tab and Shift+Tab stay inside it (from the last control Tab goes back to
 *   the first, and the other way round); Escape (wherever focus is), "Close menu" or choosing an entry closes it. The frame then gives
 *   focus back to the Menu button and makes the rest of the page usable again (src/app/Frame.tsx).
 */
export function Menu({ user, current, open, onClose, closeButtonRef }: MenuProps) {
  const count = useNotificationCount();
  const panel = useRef<HTMLElement>(null);

  const visible = menuEntries.filter((entry) => canOpen(user.roles, entry.path));
  const ungrouped = visible.filter((entry) => entry.group === null);
  const groups = menuGroups
    .map((group) => ({ group, entries: visible.filter((entry) => entry.group === group) }))
    .filter(({ entries }) => entries.length > 0);

  // Design 13: Escape closes the open panel wherever focus is, even when it has fallen to the page itself (a click on
  // the panel's empty background leaves focus on <body>, outside the <nav>). So the listener is on the whole document,
  // added only while the panel is open and removed when it closes (the function useEffect returns runs then).
  // A key some other part of the page has already handled (its handler called preventDefault, as a dialog above the
  // panel may, T-046) is left alone.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open, onClose]);

  // A keydown inside the panel "bubbles" up to the <nav>, so one handler here sees every Tab pressed in it.
  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!open || event.key !== 'Tab' || panel.current === null) {
      return;
    }
    // Keep Tab inside the panel: past the last control it goes to the first, before the first to the last.
    const controls = Array.from(panel.current.querySelectorAll<HTMLElement>(focusableSelector));
    const first = controls[0];
    const last = controls.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function entryLink(entry: MenuEntry) {
    const label = entry.id === 'notifications' ? notificationsLabel(count) : entry.label;
    return (
      <li key={entry.id}>
        {/* Design 13: choosing an entry closes the panel (nothing happens at 1024 px and wider, where it is not open). */}
        <Link to={entry.path} aria-current={entry.id === current ? 'page' : undefined} onClick={onClose}>
          {label}
        </Link>
      </li>
    );
  }

  return (
    <nav
      className={open ? 'sidebar is-open' : 'sidebar'}
      id={menuId}
      aria-label="Main menu"
      onKeyDown={handleKeyDown}
      ref={panel}
    >
      {/* Shown only in the panel below 1024 px (the stylesheet's sidebar__phone class), decision #196. */}
      <div className="sidebar__phone">
        <button className="btn btn--secondary" type="button" onClick={onClose} ref={closeButtonRef}>
          Close menu
        </button>
        <p className="who">
          <Identity user={user} />
        </p>
        <Link to={changePasswordPath} onClick={onClose}>
          Change password
        </Link>
        <button className="btn btn--secondary" type="button" onClick={signOut}>
          Sign out
        </button>
      </div>
      {ungrouped.length > 0 ? <ul className="nav">{ungrouped.map(entryLink)}</ul> : null}
      {groups.map(({ group, entries }) => (
        <MenuGroup key={group} group={group}>
          {entries.map(entryLink)}
        </MenuGroup>
      ))}
    </nav>
  );
}

/** One group: its label, then its entries' list, labelled by it (design 13: a plain label, not a heading). */
function MenuGroup({ group, children }: { readonly group: MenuGroupName; readonly children: ReactNode }) {
  const labelId = `menu-group-${group.toLowerCase()}`;
  return (
    <>
      <p className="nav-group" id={labelId}>
        {group}
      </p>
      <ul className="nav" aria-labelledby={labelId}>
        {children}
      </ul>
    </>
  );
}
