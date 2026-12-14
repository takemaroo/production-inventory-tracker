/**
 * Complementary orders, the list (US-46: AC-46.1; design 16.11, 12.6; decision #207), at `/complementary-orders` for
 * Warehouse, Production and Manager users.
 *
 * The list pattern of design 12.6, with no create action: a request for extra material starts on its production order
 * (design 16.10). Top to bottom: the title with Refresh, the banner and the message area, the filters "Status" and
 * "Order number", then the count line, the table and the pager. Each complementary order is one row: "#3" (a link to
 * its detail, design 16.12), "order #12" (a link to the parent production order), the status badge, who requested it
 * and when, and its materials with the requested amounts, one per line. The API sends them newest first.
 *
 * Design 3.7 uses the filters as work queues: a Manager looks for PendingApproval, the warehouse for Approved.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Complementary orders". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { useCallback, useState } from 'react';
import { readComplementaryOrdersPage } from '../../api/complementaryOrders';
import type { ComplementaryOrder, ComplementaryOrderStatus } from '../../api/productionOrders';
import { recordKinds } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { parseRecordNumber } from '../../app/routeParams';
import { BannerArea, useBanner } from '../../components/Banner';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { Field } from '../../components/Field';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { checksProblem, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { Quantity, SafeText } from '../../components/SafeText';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { formatLocalTime } from '../../format/times';
import { orderInSentence, orderPath } from '../production-orders/ProductionOrdersScreen';

/** Design 16.11: the page title, the screen's h1 and the start of the table's caption. */
export const complementaryOrdersTitle = 'Complementary orders';

/** Where the list lives (design 12.1); the same path 16.34's "See all complementary orders" uses. */
export const complementaryOrdersListPath = recordKinds['complementary-order'].listPath;

/** Design 16.12 (mockup complementary-order.html): the detail's back link. */
export const backToComplementaryOrdersText = 'Back to complementary orders';

/** Design 16.11: a complementary order as the list names it, "#3" (the order detail's table names it the same way). */
export function complementaryNumberText(number: number): string {
  return `#${number}`;
}

/** Design 12.1: the address of one complementary order's detail, `/complementary-orders/3`. */
export function complementaryOrderPath(number: number): string {
  return `${complementaryOrdersListPath}/${number}`;
}

/** The list's nouns, for the count line ("3 complementary orders"), the caption and "Loading complementary orders...". */
const nouns: ListNouns = { singular: 'complementary order', plural: 'complementary orders' };

/** Design 16.11, 18.4: "nothing at all" with no filter set. */
export const noComplementaryOrdersText =
  'No complementary orders yet. Production asks for one from an order in production.';

/** Design 16.11, 18.4: "nothing matches the filters". */
export const noMatchingComplementaryOrdersText = 'No complementary orders match these filters.';

/** Design 16.11, 18.3, decision #207: the order number filter holds something that is not a whole number. */
export const orderNumberFormatText = 'Enter an order number such as 12.';

/** Design 16.11: the order number filter's label. */
export const orderNumberLabel = 'Order number';

/** AC-46.1, design 3.1: the five statuses a complementary order can have, in design 16.11's order (the filter's values). */
const complementaryStatuses: readonly ComplementaryOrderStatus[] = [
  'PendingApproval',
  'Approved',
  'Rejected',
  'Sent',
  'Cancelled',
];

/** Design 16.11: the Status filter's choices, sent as `status`; "All statuses" is no filter. */
const statusOptions: readonly FilterOption[] = [
  { value: '', label: 'All statuses' },
  ...complementaryStatuses.map((status) => ({ value: status, label: status })),
];

/**
 * The list's two filters, under the API's parameter names (design 5.8). `orderNumber` is held as text, because the
 * address and the field are text; once applied it is always plain digits of a valid record number ("12").
 */
type ComplementaryFilters = {
  readonly status: ComplementaryOrderStatus | undefined;
  readonly orderNumber: string | undefined;
};

/**
 * Design 12.1: the list reads only the values it knows. `status` counts when it is exactly one of the five API names;
 * `orderNumber` when it is a whole number the API can hold (1 to 2,147,483,647, the rule of every record number in an
 * address; "012" reads as 12). Anything else counts as not set and is not sent.
 */
const filterReaders: FilterReaders<ComplementaryFilters> = {
  status: (text) => complementaryStatuses.find((status) => status === text),
  orderNumber: (text) => {
    const number = parseRecordNumber(text ?? undefined);
    return number === null ? undefined : String(number);
  },
};

/** The one field a check can name on this screen. */
type FilterField = 'orderNumber';

/** A failed filter check and the applied filters it was made on (see the screen's `check` state). */
interface FilterCheck {
  readonly filters: ComplementaryFilters;
  readonly problem: FormProblem<FilterField> | null;
}

/**
 * Design 16.11, AC-46.1: the six columns. The number is the row's lead, "#3", and a link to its detail (design 12.6:
 * the whole row can be clicked, but only that link and the parent order's link are Tab stops). The parent order is
 * "order #12" through `RecordLink`, so it is plain text for a role that cannot open production orders (AC-36.5; every
 * role that sees this list can, design 12.1). Every API string is a SafeText or a Quantity (design 12.8); times are
 * local (F-8); people are their email (F-9).
 */
const columns: readonly DataTableColumn<ComplementaryOrder>[] = [
  {
    key: 'number',
    header: 'Number',
    lead: true,
    cell: (order) => (
      <RecordLink to={complementaryOrderPath(order.number)} className="row-link">
        {complementaryNumberText(order.number)}
      </RecordLink>
    ),
  },
  {
    key: 'order',
    header: 'Order',
    cell: (order) => <RecordLink to={orderPath(order.orderNumber)}>{orderInSentence(order.orderNumber)}</RecordLink>,
  },
  { key: 'status', header: 'Status', cell: (order) => <StatusBadge kind="complementary-order" status={order.status} /> },
  { key: 'by', header: 'Requested by', cell: (order) => <SafeText text={order.requestedBy.email} /> },
  { key: 'requested', header: 'Requested', cell: (order) => <span className="num">{formatLocalTime(order.requestedAt)}</span> },
  {
    key: 'materials',
    header: 'Materials',
    wide: true,
    cell: (order) => <MaterialsList order={order} />,
  },
];

/**
 * AC-46.1, design 16.11: the materials of one complementary order with their requested amounts, "Cheese 20 kg", one
 * per line in the order they were requested. A list, because it is one; the stylesheet draws lists without bullets.
 * An item is on a complementary order once (AC-16.3 refuses the same item twice), so its id tells the lines apart.
 */
function MaterialsList({ order }: { readonly order: ComplementaryOrder }) {
  return (
    <ul>
      {order.lines.map((line) => (
        <li key={line.itemId}>
          <SafeText text={line.itemName} /> <Quantity value={line.requestedAmount} unit={line.unit} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The Complementary orders screen (design 16.11).
 *
 * - AC-46.1: per complementary order its number, parent order number (a link), status, requester, request time and
 *   materials with requested amounts; newest first, 50 to a page (F-6); filtered by status and by parent order number
 *   with Apply filters. With none: "No complementary orders yet. Production asks for one from an order in production.",
 *   or "No complementary orders match these filters." with a filter set.
 * - Decision #207: an order number that is not a whole number shows "Enter an order number such as 12." under the field
 *   and in the message area, and nothing is requested.
 * - F-11: no create action for anyone (design 16.11); Refresh for everyone.
 */
export function ComplementaryOrdersScreen() {
  // Decision #300: called first, unconditionally. No form hands this screen a flash today; the banner area is drawn
  // so the list follows the same pattern as every other.
  const banner = useBanner();

  const list = useListAddress(filterReaders);
  const { status, orderNumber } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // Decision #207: the last failed order number check, kept with the filters it was made on. It shows only while the
  // address still has those filters, so Back, Forward or a link (new filters in the address, and the fields reset to
  // them by useFilterDraft) never leave a message about text that is no longer in the field.
  const [check, setCheck] = useState<FilterCheck | null>(null);
  const problem = check !== null && check.filters === list.filters ? check.problem : null;

  // F-6, design 16.11: `GET /complementary-orders?status=...&orderNumber=...&page=...&pageSize=50`. useCallback makes a
  // new read function only when a filter or the page in the address changes, which tells useApiRead to read again.
  const load = useCallback(
    () => readComplementaryOrdersPage(status, orderNumber === undefined ? undefined : Number(orderNumber), page),
    [status, orderNumber, page],
  );
  const read = useApiRead(load);
  const { state } = read;

  const empty: EmptySentences = {
    noRecords: noComplementaryOrdersText,
    noMatches: noMatchingComplementaryOrdersText,
  };

  /**
   * AC-46.1, decision #201: Apply filters (or Enter in a field) puts the chosen filters into the address, page 1. The
   * order number is checked first (decision #207): spaces around it are removed, an empty field is no filter, and
   * anything that is not a whole record number ("12a", "1.5", "0") is refused on the screen with nothing requested.
   */
  function applyFilters() {
    const typed = (draft.orderNumber ?? '').trim();
    const number = typed === '' ? undefined : parseRecordNumber(typed);
    if (number === null) {
      setCheck({
        filters: list.filters,
        problem: checksProblem<FilterField>([{ field: 'orderNumber', message: orderNumberFormatText }]),
      });
      return;
    }
    setCheck(null);
    list.applyFilters({ status: draft.status, orderNumber: number === undefined ? undefined : String(number) });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{complementaryOrdersTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 16.11: no create action (requests start on an order, 16.10); Refresh only. */}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.4: a failed check of the filters (decision #207) lists its message here and takes focus. */}
      <MessageArea problem={problem} />
      <LoadFailure read={read} />

      {/* AC-46.1, decision #201: the filters are applied with the button (or Enter), and always show page 1. */}
      <FilterBar onApply={applyFilters}>
        <SelectFilter
          label="Status"
          name="status"
          options={statusOptions}
          value={draft.status ?? ''}
          onChange={(value) => setDraft('status', filterReaders.status(value))}
        />
        {/* Design 16.11: a text field, whole numbers only; `numeric` gives phones a digit pad (design 12.7). The id is
            the API's name, so the check's message lands under it (design 12.4). */}
        <Field
          id="orderNumber"
          label={orderNumberLabel}
          inputMode="numeric"
          value={draft.orderNumber ?? ''}
          onChange={(text) => setDraft('orderNumber', text)}
          errors={problem?.fields.orderNumber}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={complementaryOrdersTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(order) => order.number}
          rowsAreLinks
          empty={empty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}
