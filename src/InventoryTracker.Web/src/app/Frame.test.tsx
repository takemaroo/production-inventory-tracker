import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import indexPage from '../../index.html?raw';
import { formatUtcOffset } from '../format/times';
import { brandMarkAddress } from './BrandMark';
import { answer, currentAddress, openAt, signInAs, stubApiForEachTest } from './testSupport';

// Component tests of the page frame (design 12.2, 13, 19; AC-34.2; decision #196; F-8, F-15; PRD section 18). The
// simulated page applies no stylesheet, so these tests check structure, roles, focus and attributes; what each width
// hides or shows is checked against the stylesheet in src/styles/app.css.test.ts and by eye in Edge.
const stubs = stubApiForEachTest();

afterEach(() => {
  vi.unstubAllGlobals();
});

function banner(): HTMLElement {
  return screen.getByRole('banner');
}

function menu(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Main menu' });
}

function menuButton(): HTMLElement {
  return within(banner()).getByRole('button', { name: 'Menu' });
}

/** Signs in as a Manager and opens /stock with the frame drawn. */
async function openStockAsManager() {
  await signInAs(stubs, ['Manager']);
  // T-043: the Stock screen reads its first page when it opens. An empty page answers it, so the screen settles
  // without a load failure (whose message area would take focus, design 12.4).
  stubs.fetchStub.mockImplementation(async () => answer(200, { items: [], page: 1, pageSize: 50, totalCount: 0 }));
  const view = openAt('/stock');
  await screen.findByRole('heading', { level: 1, name: 'Stock' });
  return view;
}

describe('AC-34.2: the header names who is signed in', () => {
  // AC-34.2, design 18.1: "{email} ({roles})", a Change password control and a Sign out control.
  it('shows "maria.lopez@example.com (Manager)", Change password and Sign out', async () => {
    await openStockAsManager();

    expect(banner().querySelector('.who')?.textContent).toBe('maria.lopez@example.com (Manager)');
    expect(within(banner()).getByRole('link', { name: 'Change password' }).getAttribute('href')).toBe('/change-password');
    expect(within(banner()).getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  // AC-34.2, design 12.2: several roles, joined with ", " in the API's order, as the sign-in response sent them.
  it.each([
    [['Warehouse', 'Production'], 'jorge.ibarra@example.com (Warehouse, Production)'],
    [['Production', 'Manager', 'Seller'], 'jorge.ibarra@example.com (Production, Manager, Seller)'],
  ] as const)('roles %j', async (roles, text) => {
    await signInAs(stubs, roles, 'jorge.ibarra@example.com');
    openAt('/stock');
    await screen.findByRole('heading', { level: 1, name: 'Stock' });

    expect(banner().querySelector('.who')?.textContent).toBe(text);
  });

  // Design 12.8: the email is API text, so it sits in its own isolated <bdi>.
  it('prints the email as safe text', async () => {
    await openStockAsManager();

    expect(banner().querySelector('.who bdi')?.textContent).toBe('maria.lopez@example.com');
  });

  // Design 12.2: the mark and product name link to Stock.
  it('links the product name to Stock', async () => {
    await openStockAsManager();

    expect(within(banner()).getByRole('link', { name: 'Production & Inventory Tracker' }).getAttribute('href')).toBe('/stock');
  });

  // Decisions #283 and #296, design 12.2, brand 7.5: the mark is the logo's small-size symbol at 20 px, an image with
  // an empty alt (decorative), so the link's name stays the live text alone and is not read twice.
  it('shows the logo symbol as a decorative 20 px image beside the live name', async () => {
    await openStockAsManager();

    const link = within(banner()).getByRole('link', { name: 'Production & Inventory Tracker' });
    const images = link.querySelectorAll('img');
    expect(images).toHaveLength(1);
    const mark = images[0]!;
    expect(mark.getAttribute('src')).toBe(brandMarkAddress);
    expect(mark.getAttribute('src')).toMatch(/symbol-small\.svg/);
    expect(mark.getAttribute('alt')).toBe('');
    expect([mark.getAttribute('width'), mark.getAttribute('height')]).toEqual(['20', '20']);
    expect(mark.className).toBe('mark');
    // The name is live text in the link, after the picture (design 12.2: "the mark and the name").
    expect(link.querySelector('.brand__name')?.textContent).toBe('Production & Inventory Tracker');
    expect(mark.nextElementSibling).toBe(link.querySelector('.brand__name'));
    // Nothing is left of the old CSS-drawn mark.
    expect(banner().querySelector('span.mark')).toBeNull();
  });

  // AC-34.4: Sign out in the header ends the session (sign-in screen, history entry replaced).
  it('signs out from the header', async () => {
    await openStockAsManager();

    await userEvent.setup().click(within(banner()).getByRole('button', { name: 'Sign out' }));

    expect(stubs.loadPage).toHaveBeenCalledExactlyOnceWith('/sign-in');
  });
});

describe('AC-49.3 slot: the Manager\'s Notifications link', () => {
  // T-042: "Notifications" until T-059 builds the count; in the header and in the menu, Manager only.
  it('shows "Notifications" to a Manager, in the header and the menu', async () => {
    await openStockAsManager();

    expect(within(banner()).getByRole('link', { name: 'Notifications' }).getAttribute('href')).toBe('/notifications');
    expect(within(menu()).getByRole('link', { name: 'Notifications' })).toBeTruthy();
  });

  it.each([['Warehouse'], ['Production'], ['Seller']] as const)('shows none to %s', async (role) => {
    await signInAs(stubs, [role]);
    openAt('/stock');
    await screen.findByRole('heading', { level: 1, name: 'Stock' });

    expect(screen.queryByRole('link', { name: /^Notifications/ })).toBeNull();
  });
});

describe('design 13: the current menu entry', () => {
  // Design 13: the entry of the screen open, or of the list a detail or form belongs to (Order #12 marks Production
  // orders), has aria-current="page"; only one entry is current.
  it.each([
    ['/stock', 'Stock'],
    ['/receipts/new', 'Record receipt'],
    ['/production-orders/12', 'Production orders'],
    ['/production-orders/12/send', 'Production orders'],
    ['/complementary-orders/3', 'Complementary orders'],
    ['/customers/4/edit', 'Customers'],
    ['/items/7/recipe', 'Items'],
    ['/users/new', 'Users'],
  ])('%s marks %s', async (address, entry) => {
    await signInAs(stubs, ['Manager']);
    openAt(address);
    await screen.findByRole('heading', { level: 1 });

    const current = menu().querySelectorAll('[aria-current="page"]');
    expect(Array.from(current).map((link) => link.textContent)).toEqual([entry]);
  });

  // Change password has no menu entry, so none is current.
  it('marks none on Change password', async () => {
    await signInAs(stubs, ['Seller']);
    openAt('/change-password');
    await screen.findByRole('heading', { level: 1, name: 'Change your password' });

    expect(menu().querySelector('[aria-current]')).toBeNull();
  });
});

describe('design 13 and decision #196: the menu panel below 1024 px', () => {
  // Design 13: "Menu" is a button with aria-expanded and aria-controls naming the menu.
  it('has a Menu button that controls the menu', async () => {
    await openStockAsManager();

    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(menuButton().getAttribute('aria-controls')).toBe(menu().id);
    expect(menu().classList.contains('is-open')).toBe(false);
  });

  // Design 13: opening moves focus to "Close menu"; the rest of the page is inert, so only the panel can be used.
  it('opens with focus on Close menu and the rest of the page inert', async () => {
    const view = await openStockAsManager();

    await userEvent.setup().click(menuButton());

    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    expect(menu().classList.contains('is-open')).toBe(true);
    expect(document.activeElement).toBe(within(menu()).getByRole('button', { name: 'Close menu' }));
    expect(view.container.querySelector('header')?.hasAttribute('inert')).toBe(true);
    expect(view.container.querySelector('.main')?.hasAttribute('inert')).toBe(true);
  });

  // Design 13: Escape closes it and focus returns to Menu; nothing is inert any more.
  it('closes on Escape, focus back on Menu', async () => {
    const user = userEvent.setup();
    const view = await openStockAsManager();
    await user.click(menuButton());

    await user.keyboard('{Escape}');

    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(menu().classList.contains('is-open')).toBe(false);
    expect(document.activeElement).toBe(menuButton());
    expect(view.container.querySelector('[inert]')).toBeNull();
  });

  // Design 13 (review of T-042): Escape closes it even when focus has fallen to the page itself, as a click on the
  // panel's empty background leaves it.
  it('closes on Escape with focus on the page body', async () => {
    const user = userEvent.setup();
    await openStockAsManager();
    await user.click(menuButton());
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    await user.keyboard('{Escape}');

    expect(menu().classList.contains('is-open')).toBe(false);
    expect(document.activeElement).toBe(menuButton());
  });

  // A key another part of the page has already handled (a dialog above the panel, T-046) does not close it.
  it('leaves an Escape that something else handled', async () => {
    await openStockAsManager();
    await userEvent.setup().click(menuButton());
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handled.preventDefault();

    act(() => {
      document.body.dispatchEvent(handled);
    });

    expect(menu().classList.contains('is-open')).toBe(true);
  });

  // Design 13 (review of T-042): any change of address closes it, Back included; coming Forward does not reopen it.
  // Decision #286: focus is back on Menu at the very moment the panel closes, not a moment later.
  it('closes on Back, and Forward does not reopen it', async () => {
    const user = userEvent.setup();
    await openStockAsManager();
    await user.click(within(menu()).getByRole('link', { name: 'Units' }));
    await screen.findByRole('heading', { level: 1, name: 'Units' });
    await user.click(menuButton());
    expect(menu().classList.contains('is-open')).toBe(true);
    // Decision #286, the race this test once lost on CI. React Router draws a change of address as a React
    // "transition", and after a transition React shows the page first and runs `useEffect` code in a later turn of
    // the event loop. When the frame moved focus in `useEffect`, the closed panel was on the page with focus still on
    // its hidden "Close menu", and on a slow computer this test looked in between. A MutationObserver is told of a
    // change to the page in the same turn React made it, before any later turn can run, so it records where focus
    // was at the exact moment Menu's aria-expanded became "false". This fails every time if the move is late.
    const button = menuButton();
    let focusWhenClosed: Element | null = null;
    const watcher = new MutationObserver(() => {
      if (focusWhenClosed === null && button.getAttribute('aria-expanded') === 'false') {
        focusWhenClosed = document.activeElement;
      }
    });
    watcher.observe(button, { attributes: true, attributeFilter: ['aria-expanded'] });

    act(() => window.history.back());
    await screen.findByRole('heading', { level: 1, name: 'Stock' });
    watcher.disconnect();
    expect(menu().classList.contains('is-open')).toBe(false);
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(focusWhenClosed).toBe(button);
    // Checked at once, no waiting: the focus moves in the same turn as the closing, so it is already there.
    expect(document.activeElement).toBe(menuButton());

    act(() => window.history.forward());
    await screen.findByRole('heading', { level: 1, name: 'Units' });
    expect(menu().classList.contains('is-open')).toBe(false);
  });

  // Design 13: "Close menu" closes it, focus back on Menu.
  it('closes with Close menu', async () => {
    const user = userEvent.setup();
    await openStockAsManager();
    await user.click(menuButton());

    await user.click(within(menu()).getByRole('button', { name: 'Close menu' }));

    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menuButton());
  });

  // Design 13: choosing an entry opens its screen and closes the panel, focus back on Menu.
  it('closes when an entry is chosen', async () => {
    const user = userEvent.setup();
    await openStockAsManager();
    await user.click(menuButton());

    await user.click(within(menu()).getByRole('link', { name: 'Units' }));

    await screen.findByRole('heading', { level: 1, name: 'Units' });
    expect(currentAddress()).toBe('/units');
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menuButton());
  });

  // Design 13 and 19: Tab and Shift+Tab stay inside the open panel.
  it('keeps Tab inside the panel', async () => {
    const user = userEvent.setup();
    await openStockAsManager();
    await user.click(menuButton());
    const closeMenu = within(menu()).getByRole('button', { name: 'Close menu' });
    const lastEntry = within(menu()).getByRole('link', { name: 'Users' });

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(lastEntry);
    await user.tab();
    expect(document.activeElement).toBe(closeMenu);
  });

  // Decision #196: below 1024 px the identity, Change password and Sign out are at the top of the menu panel.
  it('holds the identity, Change password and Sign out at the top of the panel', async () => {
    await openStockAsManager();
    const top = menu().querySelector('.sidebar__phone');
    if (!(top instanceof HTMLElement)) {
      throw new Error('The menu has no phone section.');
    }

    expect(top.querySelector('.who')?.textContent).toBe('maria.lopez@example.com (Manager)');
    expect(within(top).getByRole('link', { name: 'Change password' }).getAttribute('href')).toBe('/change-password');
    expect(within(top).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    // ...and in the header they are the ones the stylesheet hides below 1024 px (src/styles/app.css.test.ts).
    expect(within(banner()).getByRole('link', { name: 'Change password' }).classList.contains('hdr-only')).toBe(true);
    expect(within(banner()).getByRole('button', { name: 'Sign out' }).classList.contains('hdr-only')).toBe(true);
    // Notifications stays in the header at every width.
    expect(within(banner()).getByRole('link', { name: 'Notifications' }).classList.contains('hdr-only')).toBe(false);
  });

  // AC-34.4 from the panel too.
  it('signs out from the panel', async () => {
    const user = userEvent.setup();
    await openStockAsManager();
    await user.click(menuButton());

    await user.click(within(menu()).getByRole('button', { name: 'Sign out' }));

    expect(stubs.loadPage).toHaveBeenCalledExactlyOnceWith('/sign-in');
  });

  // The panel closes if the window grows to the desktop width while it is open, so nothing stays inert.
  it('closes when the window becomes desktop-wide', async () => {
    const listeners = new Set<() => void>();
    const query = {
      matches: false,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    };
    vi.stubGlobal('matchMedia', vi.fn(() => query));
    const view = await openStockAsManager();
    await userEvent.setup().click(menuButton());
    expect(window.matchMedia).toHaveBeenCalledWith('(min-width: 1024px)');

    act(() => {
      query.matches = true;
      listeners.forEach((listener) => listener());
    });

    expect(menu().classList.contains('is-open')).toBe(false);
    expect(view.container.querySelector('[inert]')).toBeNull();
  });
});

describe('design 12.2 and 19: skip link, landmarks, footer, language', () => {
  // Design 12.2 item 1 and 19: the skip link is the first thing Tab reaches, and it moves focus to the main area.
  it('reaches the skip link first and moves focus to the main area', async () => {
    const user = userEvent.setup();
    await openStockAsManager();
    (document.activeElement as HTMLElement | null)?.blur();

    await user.tab();
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(document.activeElement).toBe(skip);
    await user.keyboard('{Enter}');

    expect(document.activeElement).toBe(screen.getByRole('main'));
    // The address does not change.
    expect(currentAddress()).toBe('/stock');
  });

  // Design 19: the keyboard order of the header, desktop width (the Menu button is hidden there by the stylesheet).
  it('orders the header as design 19 does', async () => {
    await openStockAsManager();

    const controls = Array.from(banner().querySelectorAll('a, button')).map((element) => element.textContent);
    expect(controls).toEqual(['Skip to content', 'Menu', 'Production & Inventory Tracker', 'Notifications', 'Change password', 'Sign out']);
  });

  // PRD section 18, design 19: landmarks header, nav ("Main menu"), main and footer; one h1.
  it('has the four landmarks and one h1', async () => {
    await openStockAsManager();

    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeTruthy();
    expect(screen.getByRole('main').id).toBe('main');
    expect(screen.getByRole('main').getAttribute('tabindex')).toBe('-1');
    expect(screen.getByRole('contentinfo')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  // F-8, design 12.2 item 5: the footer with the computer's offset now.
  it('shows "Times are local (UTC...)." in the footer', async () => {
    await openStockAsManager();

    expect(screen.getByRole('contentinfo').textContent).toBe(`Times are local (${formatUtcOffset()}).`);
    expect(screen.getByRole('contentinfo').textContent).toMatch(/^Times are local \(UTC[+-]\d\d:\d\d\)\.$/);
  });

  // PRD section 18, design 12.2: the page declares English.
  it('declares lang="en"', () => {
    expect(indexPage).toMatch(/<html lang="en">/);
  });

  // Decisions #283, #296 and #297: the browser-tab icon is named in the page's head, from the site's own top folder
  // (no other address, img-src 'self'), as design/brand/web/head-snippet.html shows. That the files are really served
  // with 200, and equal the brand kit, is proven in a real browser by e2e/logo.spec.ts.
  it('names the favicon files, ICO and SVG, from the site itself', () => {
    expect(indexPage).toContain('<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />');
    expect(indexPage).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml" />');
  });

  // The frame's only request of its own is a Manager's unread count (AC-49.5, design 13; T-059): after the sign-in,
  // the requests are the Stock screen's own page (T-043) and that count, nothing else.
  it('sends no request of its own but the Manager\'s unread count', async () => {
    await openStockAsManager();

    const afterSignIn = stubs.fetchStub.mock.calls.slice(1).map(([input]) => String(input));
    // A Set, because StrictMode (as in src/main.tsx) runs each effect twice while testing, so Stock's one read may be
    // sent twice; what matters is that nothing else was asked for.
    expect(new Set(afterSignIn)).toEqual(
      new Set(['/api/v1/stock?page=1&pageSize=50', '/api/v1/notifications?unreadOnly=true&page=1&pageSize=1']),
    );
  });
});

describe('the frame needs a session (AC-34.1)', () => {
  // AC-34.1: no frame without a session; the address waits in the sign-in address.
  it('shows the sign-in screen, not the frame', async () => {
    openAt('/units');

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(screen.queryByRole('navigation')).toBeNull();
    await waitFor(() => expect(currentAddress()).toBe('/sign-in?return=/units'));
  });
});
