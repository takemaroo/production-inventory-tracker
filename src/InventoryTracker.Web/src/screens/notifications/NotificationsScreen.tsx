/**
 * Notifications (US-49: AC-49.1, AC-49.2; design 16.17, 12.6, 13), at `/notifications`, for the Manager only.
 *
 * The list pattern of design 12.6. Top to bottom: the title with "Mark all read" (while the header count is above 0)
 * and Refresh, the banner and the message area, the filter "Show" (All notifications, Unread only), then the count
 * line, the table and the pager. Each notification is one row: its type in words, its order and complementary order
 * as links, the time, the message as text, "Unread" or "Read", and Mark read on an unread row. The API sends them
 * newest first.
 *
 * **Rows stay in place** (AC-49.2, design 16.17). Marking changes only the rows' state on screen: the list is not read
 * again until Refresh, even under "Unread only", so nothing jumps under the pointer. Opening the list marks nothing.
 *
 * The header's count (src/app/notificationCount.tsx) is read again after each mark, so "Notifications (3)" goes down.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Notifications". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx): anyone but a Manager gets "Not allowed" and no request.
 */
import { useCallback, useRef, useState } from 'react';
import {
  markAllNotificationsRead,
  markNotificationRead,
  readNotificationsPage,
  type AppNotification,
  type NotificationType,
} from '../../api/notifications';
import { useNotificationCount, useRefreshNotificationCount } from '../../app/notificationCount';
import { RecordLink } from '../../app/RecordLink';
import { BannerArea, useBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { failureProblem, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, mainAreaId, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { SafeText } from '../../components/SafeText';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { NoValue } from '../../format/NoValue';
import { formatLocalTime } from '../../format/times';
import { complementaryNumberText, complementaryOrderPath } from '../complementary-orders/ComplementaryOrdersScreen';
import { orderInSentence, orderPath } from '../production-orders/ProductionOrdersScreen';

/** Design 16.17: the page title, the screen's h1 and the start of the table's caption. */
export const notificationsTitle = 'Notifications';

/** Design 18.2: the row's button and the title row's button. */
export const markReadText = 'Mark read';
export const markAllReadText = 'Mark all read';

/** Design 16.17, 18.4: "nothing at all" with no filter set. */
export const noNotificationsText = 'No notifications yet.';

/** Design 16.17, 18.4: nothing unread, with "Unread only" chosen. */
export const noUnreadNotificationsText = 'No unread notifications.';

/** Design 16.17, 18.5: the banner after Mark read. */
export function markedReadText(id: number): string {
  return `Notification ${id} is now Read.`;
}

/** Design 16.17, 18.5: the banner after Mark all read. */
export const allMarkedReadText = 'All notifications are now Read.';

/**
 * Design 16.17: Mark read's accessible name starts with its visible words and adds the row, "Mark read: notification
 * 41", so a screen reader user who lists the buttons can tell them apart (WCAG 2.5.3, label in name).
 */
export function markReadName(id: number): string {
  return `${markReadText}: notification ${id}`;
}

/** Decision #206, design 16.17: each type in words. */
export const notificationTypeWords: Readonly<Record<NotificationType, string>> = {
  UsageVariance: 'Usage variance',
  OutputVariance: 'Output variance',
  LeftoverAtCompletion: 'Leftover at completion',
  ComplementaryAwaitingApproval: 'Complementary awaiting approval',
  OrderCancelledWithMaterial: 'Order cancelled with material',
};

/** The list's nouns, for the count line ("3 notifications"), the caption and "Loading notifications...". */
const nouns: ListNouns = { singular: 'notification', plural: 'notifications' };

const empty: EmptySentences = { noRecords: noNotificationsText, noMatches: noUnreadNotificationsText };

/**
 * The list's one filter, under the API's parameter name (design 5.10). It is set only as "true" (Unread only); "false"
 * is the same list as no filter (the API's default), so it reads as not set (design 12.1: only known values count).
 */
type NotificationFilters = { readonly unreadOnly: 'true' | undefined };

const filterReaders: FilterReaders<NotificationFilters> = {
  unreadOnly: (text) => (text === 'true' ? 'true' : undefined),
};

/** Design 16.17: the Show filter's two choices. */
const showOptions: readonly FilterOption[] = [
  { value: '', label: 'All notifications' },
  { value: 'true', label: 'Unread only' },
];

/** What is being marked: one notification by its id, or all of them. */
type MarkTarget = number | 'all';

/** What the table's cells need besides the row: the state shown on screen and the Mark read control. */
interface RowView {
  /** AC-49.2: true when the row is read, by the API's answer or by a mark made on this screen since. */
  readonly isRead: (row: AppNotification) => boolean;
  /** The target whose request is running, whose button shows the busy spinner (F-3). */
  readonly marking: MarkTarget | null;
  readonly onMarkRead: (id: number) => void;
}

/**
 * Design 16.17, AC-49.1: the seven columns. Rows are not links themselves (design 16.17): their links are the order
 * numbers, through `RecordLink` (AC-36.5). The type is the lead cell, so on a phone it heads each block. The message is
 * API text (SafeText, design 12.8), full width on a phone; it keeps any line break of a reason it quotes. Times are
 * local (F-8). The last column's heading, "Mark read", is read but not shown (decision #336, as the mockup's Remove
 * column): its one control names itself and its row (design 16.17), and a visible heading would only repeat the words
 * above every button.
 */
function columnsFor(view: RowView): readonly DataTableColumn<AppNotification>[] {
  return [
    { key: 'type', header: 'Type', lead: true, cell: (row) => notificationTypeWords[row.type] },
    {
      key: 'order',
      header: 'Order',
      cell: (row) =>
        row.orderNumber === null ? (
          <NoValue />
        ) : (
          <RecordLink to={orderPath(row.orderNumber)}>{orderInSentence(row.orderNumber)}</RecordLink>
        ),
    },
    {
      key: 'complementary',
      header: 'Complementary order',
      cell: (row) =>
        row.complementaryOrderNumber === null ? (
          <NoValue />
        ) : (
          <RecordLink to={complementaryOrderPath(row.complementaryOrderNumber)}>
            {complementaryNumberText(row.complementaryOrderNumber)}
          </RecordLink>
        ),
    },
    { key: 'time', header: 'Time', cell: (row) => <span className="num">{formatLocalTime(row.createdAt)}</span> },
    { key: 'message', header: 'Message', wide: true, cell: (row) => <SafeText text={row.message} keepLineBreaks /> },
    {
      key: 'state',
      header: 'State',
      cell: (row) => <StatusBadge kind="notification" status={view.isRead(row) ? 'Read' : 'Unread'} />,
    },
    {
      key: 'mark',
      header: markReadText,
      hiddenHeader: true,
      wide: true,
      // AC-49.2: an unread row has Mark read; a read row has none (design 12.10: no control that cannot be used).
      cell: (row) =>
        view.isRead(row) ? null : (
          <BusyButton busy={view.marking === row.id} onClick={() => view.onMarkRead(row.id)}>
            {/* The button shows "Mark read" and is named "Mark read: notification 41". The whole name is one visually
                hidden text and the visible words are hidden from assistive technology: the `vh` class positions its
                element absolutely, which makes it a block, and Edge and Chrome put a space before a block's text when
                they join it to the text beside it ("Mark read : notification 41", found in the e2e run). */}
            <span aria-hidden="true">{markReadText}</span>
            <span className="vh">{markReadName(row.id)}</span>
          </BusyButton>
        ),
    },
  ];
}

/**
 * The Notifications screen (design 16.17).
 *
 * - AC-49.1: per notification its type, order number and complementary order number (links) where present, time,
 *   message and "Unread" or "Read"; newest first, 50 to a page (F-6); "Show: Unread only" with Apply filters.
 * - AC-49.2: Mark read on each unread row, Mark all read in the title row while the count is above 0. After either the
 *   rows show "Read", the banner says so, and the count is read again. The rows stay in place until Refresh.
 * - Empty: "No notifications yet.", or "No unread notifications." under "Unread only".
 */
export function NotificationsScreen() {
  // Decision #300: called first, unconditionally. This screen shows its own banners after marking.
  const banner = useBanner();
  const count = useNotificationCount();
  const refreshCount = useRefreshNotificationCount();

  const list = useListAddress(filterReaders);
  const { unreadOnly } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // F-6, design 16.17: `GET /notifications?unreadOnly=...&page=...&pageSize=50`, read again only when the filter or the
  // page in the address changes, or on Refresh (F-14).
  const load = useCallback(() => readNotificationsPage(unreadOnly === 'true', page), [unreadOnly, page]);
  const read = useApiRead(load);
  const { state } = read;

  // AC-49.2, design 16.17: the ids marked read on this screen. A row shows "Read" when the API said so or its id is
  // here, so a marked row changes its state in place instead of the list being read again. Read is final (there is no
  // "mark unread", design 4), so an id never has to leave this set, also across Refresh, filters and pages.
  const [markedRead, setMarkedRead] = useState<ReadonlySet<number>>(new Set());
  const isRead = useCallback((row: AppNotification) => row.isRead || markedRead.has(row.id), [markedRead]);

  // A refused mark (F-1): "Nothing was changed." and the API's words, for example "Notification 41 not found.".
  const [problem, setProblem] = useState<FormProblem | null>(null);

  // F-3: one mark at a time on the whole screen. The ref changes at once, so two presses in the same moment still
  // send one request (as src/components/useSubmit.ts explains); the state shows which button is busy. useSubmit itself
  // serves one form with one action, and here every row has its own target.
  const running = useRef(false);
  const [marking, setMarking] = useState<MarkTarget | null>(null);

  async function mark(target: MarkTarget) {
    if (running.current) {
      return;
    }
    running.current = true;
    setMarking(target);
    // The control pressed, which goes away on success (the row's button, or Mark all read once the count is 0).
    const pressed = document.activeElement;

    const result = target === 'all' ? await markAllNotificationsRead() : await markNotificationRead(target);
    running.current = false;
    setMarking(null);
    if (!result.ok) {
      // A null problem means the session ended (`401`): the sign-in screen is on its way and nothing is shown.
      setProblem(failureProblem(result.failure, []));
      return;
    }

    setProblem(null);
    // AC-49.2: the rows show "Read" where they are. Mark all read marks every notification of this Manager, on every
    // page; the rows on screen are this page's, and any other page is read afresh when opened.
    const rowsShown = state.kind === 'loaded' ? state.data.items : [];
    const ids = target === 'all' ? rowsShown.map((row) => row.id) : [target];
    setMarkedRead((previous) => new Set([...previous, ...ids]));
    // Design 16.17, 18.5: the confirmation, in the page flow, read out without moving focus (role="status").
    banner.show(target === 'all' ? allMarkedReadText : markedReadText(target));
    // AC-49.2, design 13: the header count goes down.
    refreshCount();
    // Decision #336: the pressed button is going away; focus moves to the main area, as after a successful Try again
    // (decision #271), so the next Tab continues in the content instead of at the top of the page. Only if focus is
    // still where the press left it: a place the user moved to meanwhile is kept.
    if (document.activeElement === pressed) {
      document.getElementById(mainAreaId)?.focus();
    }
  }

  const columns = columnsFor({ isRead, marking, onMarkRead: (id) => void mark(id) });

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{notificationsTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 16.17: Mark all read only while the header count is above 0 (decision #336: not while it is not
              known); Refresh last (design 19). */}
          {count !== null && count > 0 ? (
            <BusyButton busy={marking === 'all'} onClick={() => void mark('all')}>
              {markAllReadText}
            </BusyButton>
          ) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.4: a refused mark shows here and takes focus. */}
      <MessageArea problem={problem} />
      <LoadFailure read={read} />

      {/* AC-49.1, decision #201: the filter is applied with the button (or Enter), and always shows page 1. */}
      <FilterBar onApply={() => list.applyFilters(draft)}>
        <SelectFilter
          label="Show"
          name="unreadOnly"
          options={showOptions}
          value={draft.unreadOnly ?? ''}
          onChange={(value) => setDraft('unreadOnly', filterReaders.unreadOnly(value))}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={notificationsTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(row) => row.id}
          empty={empty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}
