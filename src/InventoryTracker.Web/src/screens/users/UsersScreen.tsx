/**
 * Users, the list (US-59: AC-59.1, AC-59.2 entry, AC-59.8; design 16.30, 12.6), at `/users`, for Manager users only.
 *
 * The list pattern of design 12.6 with no filter: the title with "Add user" (primary) and Refresh, the message area,
 * then the count line, the table and the pager. Every user is one row: the email (a link to the user's detail, design
 * 16.32), the roles in words, "Active" or "Inactive" as a badge, and when the account was created. The API sends them
 * newest first. No password or hash is ever shown: the API never sends one (AC-03.4), and the table has no such column.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Users". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx): a user without the Manager role gets "Not allowed" (AC-59.8, design 16.33) and this screen
 * is never drawn for them, so no user is requested.
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import { readUsersPage, type User } from '../../api/users';
import { recordKinds } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { SafeText } from '../../components/SafeText';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useListAddress, type FilterReaders } from '../../components/useListAddress';
import { formatLocalTime } from '../../format/times';

/** Design 16.30: the page title, the screen's h1 and the start of the table's caption ("Users, 3 users"). */
export const usersTitle = 'Users';

/** Design 16.30, 18.2: the create action (primary), which opens 16.31; also Add user's send button. */
export const addUserButtonText = 'Add user';

/** Where Users lives (design 12.1); the same path 16.34's "See all users" uses. */
export const usersListPath = recordKinds.user.listPath;

/** Where Add user lives (design 12.1). */
export const addUserPath = `${usersListPath}/new`;

/** Design 16.31, 16.32: the back link of Add user and of the user's detail. */
export const backToUsersText = 'Back to users';

/** The address of one user's detail (design 16.32), `/users/8b1c2f9e-...`. */
export function userDetailPath(user: User): string {
  return `${usersListPath}/${user.id}`;
}

/** The list's nouns, for the count line ("3 users"), the caption and "Loading users...". */
const nouns: ListNouns = { singular: 'user', plural: 'users' };

/**
 * The sentence for an empty list. Design 18.4 has no row for Users: the list always holds at least the signed-in
 * Manager, so it cannot really be empty. PagedList needs a sentence all the same, so this follows Units' and Sales
 * orders' "No ... yet." (decision #342 c). Users has no filter, so the same sentence stands in for "match these
 * filters", as on Units.
 */
export const noUsersText = 'No users yet.';
const usersEmpty: EmptySentences = { noRecords: noUsersText, noMatches: noUsersText };

/** Design 16.30: the list has no filter, so the address holds only the page (`/users?page=2`). */
type UserFilters = Record<never, never>;
const filterReaders: FilterReaders<UserFilters> = {};

/**
 * AC-59.1, design 16.30: the roles in words, "Warehouse, Production", in the API's role order (the API sorts them).
 * They come from the API, so they are drawn as API text (design 12.8), although only the four known names are stored.
 */
export function rolesText(user: User): string {
  return user.roles.join(', ');
}

/**
 * Design 16.30: the four columns. The email is the row's lead and a link to the user's detail (design 12.6: the whole
 * row can be clicked, but only the link is a Tab stop). Every API string is a SafeText (design 12.8).
 */
const columns: readonly DataTableColumn<User>[] = [
  {
    key: 'user',
    header: 'User',
    lead: true,
    cell: (user) => (
      <RecordLink to={userDetailPath(user)} className="row-link">
        <SafeText text={user.email} />
      </RecordLink>
    ),
  },
  { key: 'roles', header: 'Roles', cell: (user) => <SafeText text={rolesText(user)} /> },
  // AC-59.1, design 17.6: "Active" or "Inactive" in words, as a badge, looked up from the API's `isActive` flag.
  {
    key: 'status',
    header: 'Status',
    cell: (user) => <StatusBadge kind="active-state" status={user.isActive ? 'Active' : 'Inactive'} />,
  },
  // F-8, design 12.7: the computer's local time, "2026-12-01 02:30", in the `num` class (one line, tabular figures).
  { key: 'created', header: 'Created', cell: (user) => <span className="num">{formatLocalTime(user.createdAt)}</span> },
];

/**
 * The Users screen (design 16.30).
 *
 * - AC-59.1: every user with their email, roles, "Active" or "Inactive" in words and creation time, newest first, 50
 *   to a page (F-6). The email opens the user's detail. No password or hash anywhere.
 * - AC-59.2: "Add user" opens the form (design 16.31).
 * - AC-59.8: only a Manager reaches this screen (the route table and the frame see to it).
 */
export function UsersScreen() {
  const list = useListAddress(filterReaders);
  const { page } = list;
  // F-6, design 16.30: `GET /users?page=...&pageSize=50`. useCallback makes a new read function only when the page in
  // the address changes, which is what tells useApiRead to read again (F-14: nothing else reloads by itself).
  const load = useCallback(() => readUsersPage(page), [page]);
  const read = useApiRead(load);
  const { state } = read;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{usersTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 12.6, 16.30: the create action first (primary), Refresh last. Everyone who can open this list is a
              Manager, and Add user is for Managers too (route table), so the button is always shown here. */}
          <Link className="btn btn--primary" to={addUserPath}>
            {addUserButtonText}
          </Link>
          <RefreshButton read={read} />
        </div>
      </div>

      <LoadFailure read={read} />

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={usersTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(user) => user.id}
          rowsAreLinks
          empty={usersEmpty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}
