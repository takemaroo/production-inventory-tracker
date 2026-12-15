import { describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Role } from '../session/session';
import { currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from './testSupport';

// Component tests of the route table through the whole App (US-36; design 12.1, 12.2, 13, 16.33, 16.34;
// architecture 17). The router, the session module and the frame are the real ones; only fetch is stubbed.
const stubs = stubApiForEachTest();

/** The menu's entries, in order, by their visible words. */
function menuEntryNames(): string[] {
  const nav = screen.getByRole('navigation', { name: 'Main menu' });
  return within(nav)
    .getAllByRole('list')
    .flatMap((list) => within(list).getAllByRole('link'))
    .map((link) => link.textContent ?? '');
}

/** The group labels the menu shows. */
function menuGroupNames(): string[] {
  const nav = screen.getByRole('navigation', { name: 'Main menu' });
  return Array.from(nav.querySelectorAll('.nav-group')).map((label) => label.textContent ?? '');
}

/** Waits for the screen's heading, which shows once the frame and screen are drawn. */
async function heading(name: string): Promise<HTMLElement> {
  return screen.findByRole('heading', { level: 1, name });
}

describe('AC-36.1: the five menus, exactly and in order', () => {
  // AC-36.1, design 13: each example of the criterion, with empty groups hidden.
  it.each<[string, Role[], string[], string[]]>([
    [
      'Warehouse',
      ['Warehouse'],
      ['Stock', 'Record receipt', 'Production orders', 'Complementary orders', 'Returns', 'Customers', 'Sales orders', 'Items', 'Units'],
      ['Production', 'Sales', 'Setup'],
    ],
    ['Production', ['Production'], ['Stock', 'Production orders', 'Complementary orders', 'Returns', 'Items', 'Units'], ['Production', 'Setup']],
    ['Seller', ['Seller'], ['Stock', 'Customers', 'Sales orders', 'Items', 'Units'], ['Sales', 'Setup']],
    [
      'Manager',
      ['Manager'],
      [
        'Stock',
        'Record receipt',
        'Production orders',
        'Complementary orders',
        'Returns',
        'Notifications',
        'Customers',
        'Sales orders',
        'Items',
        'Units',
        'Users',
      ],
      ['Production', 'Sales', 'Setup'],
    ],
    [
      'Production and Seller',
      ['Production', 'Seller'],
      ['Stock', 'Production orders', 'Complementary orders', 'Returns', 'Customers', 'Sales orders', 'Items', 'Units'],
      ['Production', 'Sales', 'Setup'],
    ],
  ])('%s', async (_name, roles, entries, groups) => {
    await signInAs(stubs, roles);
    openAt('/stock');
    await heading('Stock');

    expect(menuEntryNames()).toEqual(entries);
    expect(menuGroupNames()).toEqual(groups);
  });

  // Design 13: each group's list is labelled by its group name.
  it('labels each group list by its group', async () => {
    await signInAs(stubs, ['Manager']);
    openAt('/stock');
    await heading('Stock');

    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(within(nav).getByRole('list', { name: 'Sales' })).toBeTruthy();
    expect(within(within(nav).getByRole('list', { name: 'Setup' })).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Items',
      'Units',
      'Users',
    ]);
  });

  // Design 13.1, decision #331: a group label is a plain <p> that does nothing: no link or button in it, no tab stop,
  // so Tab goes from the last entry of one group straight to the first entry of the next. (How it looks, the rule
  // above it, is the stylesheet's job and was checked by screenshot, not here.) Change password loads no data, so no
  // screen moves focus while the test tabs (Stock's failed read in this stub would).
  it('keeps the group labels out of the Tab order', async () => {
    const user = userEvent.setup();
    await signInAs(stubs, ['Manager']);
    openAt('/change-password');
    await heading('Change your password');

    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    const labels = nav.querySelectorAll('.nav-group');
    expect(labels).toHaveLength(3);
    for (const label of labels) {
      expect(label.tagName).toBe('P');
      expect(label.hasAttribute('tabindex')).toBe(false);
      expect(label.querySelector('a, button')).toBeNull();
    }
    within(nav).getByRole('link', { name: 'Notifications' }).focus();
    await user.tab();
    expect(document.activeElement).toBe(within(nav).getByRole('link', { name: 'Customers' }));
  });
});

describe('AC-36.2: a screen the roles cannot open shows Not allowed, with no data request', () => {
  // AC-36.2, design 16.33 and 12.10: a sample of addresses per role. Only the sign-in request is ever sent.
  it.each<[Role, string]>([
    ['Seller', '/production-orders/12'],
    ['Seller', '/receipts/new'],
    ['Seller', '/notifications'],
    ['Seller', '/users'],
    ['Seller', '/items/7/recipe'],
    ['Warehouse', '/production-orders/new'],
    ['Warehouse', '/production-orders/12/complete'],
    ['Warehouse', '/customers/4/edit'],
    ['Warehouse', '/users/8b1c2f9e-4d3a-4b6e-9f10-2a3b4c5d6e7f'],
    ['Production', '/receipts/new'],
    ['Production', '/customers'],
    ['Production', '/sales-orders/2'],
    ['Production', '/production-orders/12/send'],
    ['Production', '/complementary-orders/3/send'],
  ])('%s at %s', async (role, address) => {
    await signInAs(stubs, [role]);
    openAt(address);

    await heading('Not allowed');
    expect(screen.getByText('Your roles do not allow this screen.')).toBeTruthy();
    // The screen itself is not drawn: no placeholder text, and the one h1 is Not allowed's. (screenGate.test.tsx proves
    // with a screen that fetches when drawn that no request goes out either.)
    expect(screen.queryByText(/This screen is built in/)).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Go to Stock' }).getAttribute('href')).toBe('/stock');
    // Design 16.33: the menu shows no entry as current.
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(nav.querySelector('[aria-current]')).toBeNull();
    await waitFor(() => expect(document.title).toBe(expectedTitle('Not allowed')));
    // Design 12.10: no request for the screen's data; the one request was the sign-in.
    expect(stubs.fetchStub).toHaveBeenCalledOnce();
    // The address stays as asked, so the user can see what was refused.
    expect(currentAddress()).toBe(address);
  });

  // Design 12.10: a user with several roles opens what any of them allows.
  it('opens the screens of any of several roles', async () => {
    await signInAs(stubs, ['Production', 'Seller']);
    openAt('/sales-orders/2');
    await heading('Sales order #2');
  });
});

describe('AC-36.3: every screen has its own address', () => {
  // AC-36.3: a direct address opens, with the query string kept.
  it('opens a list address with its query string', async () => {
    await signInAs(stubs, ['Warehouse']);
    openAt('/production-orders?status=Created&page=2');

    await heading('Production orders');
    expect(currentAddress()).toBe('/production-orders?status=Created&page=2');
  });

  // AC-36.3: Back and Forward move between the screens visited.
  it('moves Back and Forward between screens', async () => {
    const user = userEvent.setup();
    await signInAs(stubs, ['Manager']);
    openAt('/stock');
    await heading('Stock');
    const nav = screen.getByRole('navigation', { name: 'Main menu' });

    await user.click(within(nav).getByRole('link', { name: 'Units' }));
    await heading('Units');
    await user.click(within(nav).getByRole('link', { name: 'Items' }));
    await heading('Items');

    act(() => window.history.back());
    await heading('Units');
    expect(currentAddress()).toBe('/units');
    act(() => window.history.forward());
    await heading('Items');
  });

  // Design 12.3, architecture 17: "/" opens Stock.
  it('opens Stock at /', async () => {
    await signInAs(stubs, ['Seller']);
    openAt('/');

    await heading('Stock');
    expect(currentAddress()).toBe('/stock');
  });
});

describe('architecture 17: parameter checks show 16.34 before any request', () => {
  // T-042 criterion: these three show "Page not found"; so do other bad values and unknown addresses.
  it.each([
    '/production-orders/abc',
    '/production-orders/0',
    '/production-orders/2147483648',
    '/returns/-5',
    '/users/abc',
    '/production-orders/12/nope',
    '/nope',
  ])('%s', async (address) => {
    await signInAs(stubs, ['Manager']);
    openAt(address);

    await heading('Page not found');
    expect(screen.getByText('There is no screen at this address.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to Stock' }).getAttribute('href')).toBe('/stock');
    expect(screen.getByRole('navigation', { name: 'Main menu' }).querySelector('[aria-current]')).toBeNull();
    await waitFor(() => expect(document.title).toBe(expectedTitle('Page not found')));
    // Nothing for the address: after the sign-in, the only request is the frame's own, the Manager's unread count
    // (AC-49.5, T-059), which every screen the frame draws reads, Page not found included.
    const afterSignIn = stubs.fetchStub.mock.calls.slice(1).map(([input]) => String(input));
    expect(new Set(afterSignIn)).toEqual(new Set(['/api/v1/notifications?unreadOnly=true&page=1&pageSize=1']));
  });

  // Design 12.1: an address that is not a screen at all is Not found for every role, never Not allowed.
  it('shows Page not found, not Not allowed, to a role that could not open the screen anyway', async () => {
    await signInAs(stubs, ['Seller']);
    openAt('/production-orders/abc');

    await heading('Page not found');
  });
});

describe('design 12.2: each screen has its own document title', () => {
  // PRD section 18, design 12.2 and 16: "{page title} - Production & Inventory Tracker" (en dash), typed out from the
  // design. Decision #264: the seven titles that need the record's name show these until the screen has it.
  it.each([
    ['/change-password', 'Change your password'],
    ['/stock', 'Stock'],
    ['/receipts/new', 'Record a receipt'],
    ['/production-orders', 'Production orders'],
    ['/production-orders/new', 'New production order'],
    ['/production-orders/12', 'Order #12'],
    ['/production-orders/12/send', 'Send materials for order #12'],
    ['/production-orders/12/complete', 'Complete order #12'],
    ['/production-orders/12/request-material', 'Request extra material for order #12'],
    ['/complementary-orders', 'Complementary orders'],
    ['/complementary-orders/3', 'Complementary order #3'],
    ['/complementary-orders/3/send', 'Send complementary order #3'],
    ['/returns', 'Returns'],
    ['/returns/new', 'New return'],
    ['/returns/5', 'Return #5'],
    ['/notifications', 'Notifications'],
    ['/customers', 'Customers'],
    ['/customers/new', 'Add a customer'],
    ['/customers/4', 'Customer (#4)'],
    ['/customers/4/edit', 'Edit customer (#4)'],
    ['/sales-orders', 'Sales orders'],
    ['/sales-orders/new', 'New sales order'],
    ['/sales-orders/2', 'Sales order #2'],
    ['/units', 'Units'],
    ['/units/1', 'Unit (#1)'],
    ['/items', 'Items'],
    ['/items/new', 'Add an item'],
    ['/items/7', 'Item (#7)'],
    ['/items/3/edit', 'Edit item (#3)'],
    ['/items/7/recipe', 'Recipe of item (#7)'],
    ['/users', 'Users'],
    ['/users/new', 'Add a user'],
    ['/users/8b1c2f9e-4d3a-4b6e-9f10-2a3b4c5d6e7f', 'User'],
  ])('%s is "%s"', async (address, title) => {
    await signInAs(stubs, ['Manager']);
    openAt(address);

    await heading(title);
    await waitFor(() => expect(document.title).toBe(expectedTitle(title)));
  });

  // The title follows the screen when the address changes inside the page.
  it('changes with the screen', async () => {
    const user = userEvent.setup();
    await signInAs(stubs, ['Manager']);
    openAt('/stock');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Stock')));

    await user.click(within(screen.getByRole('navigation', { name: 'Main menu' })).getByRole('link', { name: 'Returns' }));

    await waitFor(() => expect(document.title).toBe(expectedTitle('Returns')));
  });
});
