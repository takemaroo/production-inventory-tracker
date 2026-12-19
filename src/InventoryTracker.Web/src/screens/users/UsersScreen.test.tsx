import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { User } from '../../api/users';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { answer, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Users list (US-59: AC-59.1, AC-59.2 entry, AC-59.8; F-6, F-2, F-11; design 16.30, 12.6). The
// whole front end is drawn at /users (router, frame, session, the real request function); the API is a stubbed fetch,
// never a real network.
const stubs = stubApiForEachTest();
const { fetchStub } = stubs;

/** Design 5.2's example user, two roles, active. */
const jorge: User = {
  id: '8b1c2f9e-4d3a-4c55-9a0e-2f6b7d1e3a90',
  email: 'jorge.ibarra@example.com',
  roles: ['Warehouse', 'Production'],
  isActive: true,
  createdAt: '2026-11-11T09:12:00Z',
};

/** A deactivated Seller. */
const sofia: User = {
  id: 'e41a0000-0000-4000-8000-000000000001',
  email: 'sofia.vidal@example.com',
  roles: ['Seller'],
  isActive: false,
  createdAt: '2026-11-10T08:00:00Z',
};

/** The signed-in Manager, the oldest account. */
const maria: User = {
  id: 'a0000000-0000-4000-8000-000000000002',
  email: 'maria.lopez@example.com',
  roles: ['Manager'],
  isActive: true,
  createdAt: '2026-11-01T07:00:00Z',
};

/** Answers every `GET /users?...` with these users as one page; any other request fails. */
function answerList(users: readonly User[], totalCount = users.length) {
  fetchStub.mockImplementation(async (input) => {
    const address = String(input);
    if (address.startsWith('/api/v1/users?')) {
      return answer(200, { items: users, page: 1, pageSize: 50, totalCount });
    }
    throw new Error(`Unexpected request ${address}`);
  });
}

/** Signs in with `roles`, answers the list, opens `address` and waits for the title. */
async function openList(users: readonly User[], roles: readonly Role[] = ['Manager'], address = '/users') {
  await signInAs(stubs, roles);
  answerList(users);
  const view = openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Users' });
  return view;
}

/** The user requests sent, as addresses. StrictMode may send the first one twice, so tests use a set. */
function userReads(): Set<string> {
  return new Set(
    fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith('/api/v1/users')),
  );
}

/** The table's cells, row by row, the heading row first. */
function cells(): (string | null)[][] {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

const main = () => within(screen.getByRole('main'));

describe('Users (US-59, design 16.30)', () => {
  // AC-59.1: "The Users screen (Manager only) lists, per user: email, roles, 'Active' or 'Inactive' in words, and
  // creation time, newest first, paged by F-6. Selecting a user opens their detail ... No screen ever shows a password
  // or password hash (AC-03.4)." Design 16.30: columns User (email, link), Roles ("Warehouse, Production"), Status,
  // Created; `GET /users?page=1&pageSize=50`.
  it('AC-59.1: lists each user with email, roles, status in words and time, and no password', async () => {
    await openList([jorge, sofia, maria]);
    await screen.findByRole('table');

    expect(document.title).toBe(expectedTitle('Users'));
    expect(userReads()).toEqual(new Set(['/api/v1/users?page=1&pageSize=50']));
    expect(main().getByText('3 users')).toBeTruthy();
    // The API's order (newest first) is kept as it came.
    expect(cells()).toEqual([
      ['User', 'Roles', 'Status', 'Created'],
      ['jorge.ibarra@example.com', 'Warehouse, Production', 'Active', formatLocalTime(jorge.createdAt)],
      ['sofia.vidal@example.com', 'Seller', 'Inactive', formatLocalTime(sofia.createdAt)],
      ['maria.lopez@example.com', 'Manager', 'Active', formatLocalTime(maria.createdAt)],
    ]);
    // Design 17.6: the status is a badge with the design's tint, in words.
    expect(main().getByText('Inactive', { selector: '.badge' }).className).toBe('badge badge--ended');
    // AC-59.1: selecting a user opens their detail (design 16.32).
    expect(main().getByRole('link', { name: 'jorge.ibarra@example.com' }).getAttribute('href')).toBe(
      `/users/${jorge.id}`,
    );
    // AC-59.1, AC-03.4: no password or hash anywhere on the screen (the frame's "Change password" link is outside main).
    expect(screen.getByRole('main').textContent).not.toMatch(/password|hash/i);
  });

  // AC-59.2, design 16.30: "Add user" (primary) opens the form (16.31), before Refresh (design 12.6).
  it('AC-59.2: offers Add user, then Refresh', async () => {
    await openList([maria]);
    await screen.findByRole('table');

    const actions = screen.getByRole('main').querySelector('.page-head .actions');
    expect([...(actions?.children ?? [])].map((e) => `${e.textContent} ${e.className}`)).toEqual([
      'Add user btn btn--primary',
      'Refresh btn btn--secondary',
    ]);
    expect(main().getByRole('link', { name: 'Add user' }).getAttribute('href')).toBe('/users/new');
  });

  // AC-59.8: "Users without the Manager role see no Users entry in the menu, and opening a user's address follows
  // AC-36.2." Design 16.33 (F-11): "Not allowed", and no request for the screen's data is sent.
  it.each<Role>(['Warehouse', 'Production', 'Seller'])(
    'AC-59.8, F-11: a %s user has no Users entry and gets Not allowed, with no user requested',
    async (role) => {
      await signInAs(stubs, [role]);
      answerList([maria]);
      openAt('/users');

      await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
      expect(userReads()).toEqual(new Set());
      const menu = within(screen.getByRole('navigation', { name: 'Main menu' }));
      expect(menu.queryByRole('link', { name: 'Users' })).toBeNull();
    },
  );

  // Design 12.10: a user with several roles may open a screen when any of them may, so Warehouse with Manager sees
  // Users, with its menu entry.
  it('AC-59.8, design 12.10: a user who also holds Manager opens Users', async () => {
    await openList([maria], ['Warehouse', 'Manager']);

    expect(await screen.findByRole('table')).toBeTruthy();
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }));
    expect(menu.getByRole('link', { name: 'Users' }).getAttribute('href')).toBe('/users');
  });

  // Design 18.4 has no Users row (the list always holds the signed-in Manager); the stand-in sentence of decision
  // #342 c shows instead of an empty table.
  it('decision #342 c: with no users, shows "No users yet." and no table', async () => {
    await openList([]);

    expect((await main().findByText('No users yet.')).tagName).toBe('P');
    expect(screen.queryByRole('table')).toBeNull();
  });

  // AC-59.1, F-6, design 12.6: 50 rows to a page; with more, the pager offers the next page.
  it('F-6: shows the pager with the next page link', async () => {
    await signInAs(stubs, ['Manager']);
    answerList([maria], 51);
    openAt('/users');

    expect(await main().findByText('Page 1 of 2')).toBeTruthy();
    expect(main().getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/users?page=2');
  });

  // Design 12.11, F-2: a read with no answer shows the F-2 sentence and Try again, and no table.
  it('F-2: a list read with no answer shows the message and Try again', async () => {
    await signInAs(stubs, ['Manager']);
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/users');

    await screen.findByText('Cannot reach the API. Check that it is running, then try again.');
    expect(main().getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
