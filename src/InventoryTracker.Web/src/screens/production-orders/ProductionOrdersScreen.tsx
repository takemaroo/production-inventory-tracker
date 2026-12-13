/**
 * Production orders, the list (US-40: AC-40.1; US-41 entry; design 16.5, 12.6; mockup
 * design/mockups/production-orders.html), at `/production-orders` for Warehouse, Production and Manager users.
 *
 * The list pattern of design 12.6: the title with "New production order" (Manager only) and Refresh, the banner and the
 * message area, the Status filter, then the count line, the table and the pager. Every order is one row: "Order #12"
 * (a link to its detail, design 16.7), the finished product, the ordered quantity, the status badge, when it was
 * created, when its status last changed, and the produced quantity. The API sends them newest first.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Production orders". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import {
  readProductionOrdersPage,
  type OrderStatus,
  type ProductionOrderSummary,
} from '../../api/productionOrders';
import { recordKinds } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { BannerArea, useBanner } from '../../components/Banner';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { Quantity, SafeText } from '../../components/SafeText';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { ValueOrNone } from '../../format/NoValue';
import { formatLocalTime } from '../../format/times';
import { useSession } from '../../session/SessionContext';

/** Design 16.5: the page title, the screen's h1 and the start of the table's caption. */
export const productionOrdersTitle = 'Production orders';

/** Design 16.5, 18.2: the Manager's create action (primary), which opens 16.6. */
export const newProductionOrderButtonText = 'New production order';

/** Where the list lives (design 12.1); the same path 16.34's "See all production orders" uses. */
export const productionOrdersListPath = recordKinds['production-order'].listPath;

/** Design 16.7, 16.6: the back link of the detail and of the order forms. */
export const backToProductionOrdersText = 'Back to production orders';

/** Design 16.5: an order as the list and the detail name it, "Order #12" (the detail's title too). */
export function orderText(number: number): string {
  return `Order #${number}`;
}

/**
 * Design 16.8 to 16.10: an order inside a sentence, "order #12" ("Back to order #12", "Send materials for order #12",
 * the line tables' caption "Materials for order #12"). Shared by the order forms (decision #328 b).
 */
export function orderInSentence(number: number): string {
  return `order #${number}`;
}

/** Design 16.8 to 16.10: the order forms' back link, to the order's detail, "Back to order #12". */
export function backToOrderText(number: number): string {
  return `Back to ${orderInSentence(number)}`;
}

/** Design 12.1: the address of one order's detail, `/production-orders/12`. */
export function orderPath(number: number): string {
  return `${productionOrdersListPath}/${number}`;
}

/** The list's nouns, for the count line ("13 production orders"), the caption and "Loading production orders...". */
const nouns: ListNouns = { singular: 'production order', plural: 'production orders' };

/** Design 16.5, 18.4: "nothing at all" with no filter set. */
export const noProductionOrdersText = 'No production orders yet.';

/** Design 16.5, 18.4: the Manager's second sentence, which names the create action they can see. */
export const createOneText = 'Create one with New production order.';

/** Design 16.5, 18.4: "nothing matches the filters". */
export const noMatchingOrdersText = 'No production orders match these filters.';

/** AC-40.1: the four statuses an order can have, which are also the filter's values (design 16.5). */
const orderStatuses: readonly OrderStatus[] = ['Created', 'InProduction', 'Completed', 'Cancelled'];

/** Design 16.5: the Status filter's choices, sent as `status`; "All statuses" is no filter. */
const statusOptions: readonly FilterOption[] = [
  { value: '', label: 'All statuses' },
  ...orderStatuses.map((status) => ({ value: status, label: status })),
];

/** The list's one filter, under the API's parameter name (design 5.7: `GET /production-orders?status=Created`). */
type OrderFilters = { readonly status: OrderStatus | undefined };

/**
 * Design 12.1: the list reads only the values it knows. `status` counts when it is exactly one of the four API names;
 * anything else (another word, another letter case, empty) is "All statuses".
 */
const filterReaders: FilterReaders<OrderFilters> = {
  status: (text) => orderStatuses.find((status) => status === text),
};

/**
 * Design 16.5, mockup production-orders.html: the seven columns. The order is the row's lead, "Order #12", and a link
 * to its detail (design 12.6: the whole row can be clicked, but only the link is a Tab stop). Every API string is a
 * SafeText or a Quantity (design 12.8); times are local (F-8).
 */
const columns: readonly DataTableColumn<ProductionOrderSummary>[] = [
  {
    key: 'order',
    header: 'Order',
    lead: true,
    cell: (order) => (
      <RecordLink to={orderPath(order.number)} className="row-link">
        {orderText(order.number)}
      </RecordLink>
    ),
  },
  { key: 'product', header: 'Finished product', cell: (order) => <SafeText text={order.finishedProductName} /> },
  {
    key: 'ordered',
    header: 'Ordered',
    numeric: true,
    cell: (order) => <Quantity value={order.orderedQuantity} unit={order.unit} />,
  },
  { key: 'status', header: 'Status', cell: (order) => <StatusBadge kind="production-order" status={order.status} /> },
  // In the `num` class (one line, tabular figures), as in the mockup.
  { key: 'created', header: 'Created', cell: (order) => <span className="num">{formatLocalTime(order.createdAt)}</span> },
  {
    key: 'changed',
    header: 'Status changed',
    cell: (order) => <span className="num">{formatLocalTime(order.statusChangedAt)}</span>,
  },
  // Design 16.5: "1,001 Bag", or "-" (read as "none") until the order is completed.
  {
    key: 'produced',
    header: 'Produced',
    numeric: true,
    cell: (order) => (
      <ValueOrNone value={order.producedQuantity} format={(value) => <Quantity value={value} unit={order.unit} />} />
    ),
  },
];

/**
 * The Production orders screen (design 16.5).
 *
 * - AC-40.1: per order its number, finished product, ordered quantity with unit, status, created time, the time of the
 *   latest status change and the produced quantity; newest first, 50 to a page (F-6); filtered by status with Apply
 *   filters. With none: "No production orders yet." (a Manager also reads "Create one with New production order."),
 *   or "No production orders match these filters." with a filter set.
 * - AC-41.1, F-11: only a Manager sees "New production order", which opens the form (design 16.6).
 */
export function ProductionOrdersScreen() {
  // Decision #300: called first, unconditionally. No form hands this screen a flash today; the banner area is drawn
  // so the list follows the same pattern as every other.
  const banner = useBanner();
  // F-11, PRD 4.2: only a Manager may create orders. A user with several roles gets it if any of them is Manager.
  const isManager = useSession()?.roles.includes('Manager') ?? false;

  const list = useListAddress(filterReaders);
  const { status } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // F-6, design 16.5: `GET /production-orders?status=...&page=...&pageSize=50`. useCallback makes a new read function
  // only when the filter or the page in the address changes, which is what tells useApiRead to read again (F-14).
  const load = useCallback(() => readProductionOrdersPage(status, page), [status, page]);
  const read = useApiRead(load);
  const { state } = read;

  // Design 18.4: the Manager is told how to make the first order; the other roles cannot, so they are not.
  const empty: EmptySentences = {
    noRecords: isManager ? `${noProductionOrdersText} ${createOneText}` : noProductionOrdersText,
    noMatches: noMatchingOrdersText,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{productionOrdersTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 12.6, 19: the create action first (primary), Refresh last. F-11: only for a Manager. */}
          {isManager ? (
            <Link className="btn btn--primary" to={`${productionOrdersListPath}/new`}>
              {newProductionOrderButtonText}
            </Link>
          ) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      <LoadFailure read={read} />

      {/* AC-40.1, decision #201: the status filter is applied with the button (or Enter), and always shows page 1. */}
      <FilterBar onApply={() => list.applyFilters(draft)}>
        <SelectFilter
          label="Status"
          name="status"
          options={statusOptions}
          value={draft.status ?? ''}
          onChange={(value) => setDraft('status', filterReaders.status(value))}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={productionOrdersTitle}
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
