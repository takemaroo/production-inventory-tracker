/**
 * Sales orders, the list (US-51: AC-51.1; US-52 entry; F-6, F-10, F-11, F-13; design 16.21, 12.6, 12.9; decisions
 * #201, #332 b, #334 b, #335), at `/sales-orders` for Warehouse, Manager and Seller users.
 *
 * The list pattern of design 12.6. Top to bottom: the title with "New sales order" (Seller and Manager) and Refresh,
 * the banner and the message area, the three filters "Status", "Customer" and "Item", then the count line, the table
 * and the pager. Each sales order is one row: "Sales order #2" (a link to its detail, design 16.23), the customer with
 * its id ("Cafe Sur (#7)", and " (inactive)" when deactivated), the customer's reference, the status badge, when it
 * was created, when its status last changed, and its number of lines. The API sends them newest first.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Sales orders". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { readAllCustomers } from '../../api/customers';
import { readAllItems } from '../../api/items';
import {
  readSalesOrdersPage,
  type SalesOrderCustomer,
  type SalesOrderStatus,
  type SalesOrderSummary,
} from '../../api/salesOrders';
import { canOpen } from '../../app/access';
import { recordKinds } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { parseRecordNumber } from '../../app/routeParams';
import { BannerArea, useBanner } from '../../components/Banner';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { checksProblem, type FieldMessage, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { chooseFromListText, emptyPick, Picker, type PickerRecord, type PickerValue } from '../../components/Picker';
import { NameWithId, SafeText } from '../../components/SafeText';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiRead, type ApiRead, type ApiReadState } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { showDirectionCharacters } from '../../format/direction';
import { ValueOrNone } from '../../format/NoValue';
import { formatLocalTime } from '../../format/times';
import { useSession } from '../../session/SessionContext';
import { noCustomersText } from '../customers/CustomersScreen';
import { itemsEmpty } from '../items/ItemsScreen';

// ---------------------------------------------------------------------------------------------------------------------
// Names, addresses and texts shared by the sales order screens (design 16.21 to 16.23, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.21: the page title, the screen's h1 and the start of the table's caption. */
export const salesOrdersTitle = 'Sales orders';

/** Where the list lives (design 12.1); the same path 16.34's "See all sales orders" uses. */
export const salesOrdersListPath = recordKinds['sales-order'].listPath;

/** Design 12.1, 16.22: the address of the New sales order form. */
export const newSalesOrderPath = `${salesOrdersListPath}/new`;

/** Design 16.21, 18.2: the list's create action (primary, Seller and Manager), which opens 16.22. */
export const newSalesOrderButtonText = 'New sales order';

/** Design 16.22, 16.23: the back link of the form and of the detail. */
export const backToSalesOrdersText = 'Back to sales orders';

/** Design 16.21, 16.23: a sales order as the list and the detail's title name it, "Sales order #2". */
export function salesOrderText(number: number): string {
  return `Sales order #${number}`;
}

/** Design 12.1: the address of one sales order's detail, `/sales-orders/2`. */
export function salesOrderPath(number: number): string {
  return `${salesOrdersListPath}/${number}`;
}

/**
 * F-10, AC-37.4, design 12.8: the customer of a sales order, "Cafe Sur (#7)", or "Cafe Sur (#7) (inactive)" when it is
 * deactivated now (the API sends its current name and state, AC-29.3). The id tells look-alike names apart, so it is
 * always drawn. The name and its id sit in one `span`: inside a flex box (a title) they then stay one item, so a long
 * name cannot push "(#7)" onto a line of its own (decision #337 d). Every sales order screen draws its customer with
 * this one component.
 */
export function OrderCustomer({ customer }: { readonly customer: SalesOrderCustomer }) {
  return (
    <span>
      <NameWithId name={customer.name} id={customer.id} inactive={!customer.isActive} />
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The list's texts and filters.
// ---------------------------------------------------------------------------------------------------------------------

/** The list's nouns, for the count line ("3 sales orders"), the caption and "Loading sales orders...". */
const nouns: ListNouns = { singular: 'sales order', plural: 'sales orders' };

/** Design 16.21, 18.4: "nothing at all" with no filter set, for every role. */
export const noSalesOrdersText = 'No sales orders yet.';

/** Design 16.21, 18.4: "nothing matches the filters". */
export const noMatchingSalesOrdersText = 'No sales orders match these filters.';

/** Design 16.21: the customer filter's label and empty text (decision #335). */
export const customerFilterLabel = 'Customer';
export const anyCustomerText = 'Any customer';

/** Design 16.21: the item filter's label and empty text (decision #335). */
export const itemFilterLabel = 'Item';
export const anyItemText = 'Any item';

/** AC-51.1, design 3.1: the three statuses a sales order can have, in design 16.21's order (the filter's values). */
const salesOrderStatuses: readonly SalesOrderStatus[] = ['Created', 'Shipped', 'Cancelled'];

/** Design 16.21: the Status filter's choices, sent as `status`; "All statuses" is no filter. */
const statusOptions: readonly FilterOption[] = [
  { value: '', label: 'All statuses' },
  ...salesOrderStatuses.map((status) => ({ value: status, label: status })),
];

/**
 * The list's three filters, under the API's parameter names (design 5.12). The ids are held as text, because the
 * address is text; once read they are always plain digits of a whole id ("7").
 */
type ListFilters = {
  readonly status: SalesOrderStatus | undefined;
  readonly customerId: string | undefined;
  readonly itemId: string | undefined;
};

/**
 * Design 12.1: an id in the address counts when it is a whole id the API can hold (the rule of every record number in
 * an address, so "07" reads as 7); anything else counts as not set and is not sent.
 */
function readId(text: string | null): string | undefined {
  const id = parseRecordNumber(text ?? undefined);
  return id === null ? undefined : String(id);
}

/**
 * Design 12.1: the list reads only the values it knows. `status` counts when it is exactly one of the three API names;
 * the two ids by {@link readId}.
 */
const filterReaders: FilterReaders<ListFilters> = {
  status: (text) => salesOrderStatuses.find((status) => status === text),
  customerId: readId,
  itemId: readId,
};

/** The fields a filter check can name: the two pickers, by the API's names. */
type FilterField = 'customerId' | 'itemId';

/** A failed filter check and the applied filters it was made on (decision #332 b). */
interface FilterCheck {
  readonly filters: ListFilters;
  readonly problem: FormProblem<FilterField> | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// A picker used as an optional filter (design 12.9, 16.21; decisions #334 b, #335).
// ---------------------------------------------------------------------------------------------------------------------

/** What a filter picker gives Apply filters: the id for the address (undefined for "any"), or not chosen (F-13). */
type PickedFilter = { readonly ok: true; readonly id: string | undefined } | { readonly ok: false };

/** What {@link usePickerFilter} gives the screen for one picker. */
interface PickerFilter<R extends PickerRecord> {
  /** What the field shows. */
  readonly value: PickerValue<R>;
  /** The Picker's `onChange`. */
  readonly onChange: (value: PickerValue<R>) => void;
  /** What Apply filters puts in the address for this picker. */
  readonly picked: () => PickedFilter;
}

/**
 * Design 12.6, 12.9: what a picker shows for the address's id when the user has not touched it: that record, chosen,
 * once the records have loaded (the name with its id in the suffix, as the Picker itself shows a choice: direction
 * characters as markers, design 12.8). Nothing while the records load or failed, or when no record has that id (the
 * list then reads "No sales orders match these filters.").
 */
function pickForAddress<R extends PickerRecord>(id: string | undefined, records: ApiReadState<readonly R[]>): PickerValue<R> {
  if (id === undefined || records.kind !== 'loaded') {
    return emptyPick;
  }
  const record = records.data.find((candidate) => String(candidate.id) === id);
  return record === undefined ? emptyPick : { text: showDirectionCharacters(record.name), chosen: record };
}

/**
 * One optional filter picker, as the Returns list's material filter works (decision #334 b), here for two pickers:
 *
 * - While the user has not typed or chosen since the address last changed, the picker shows the address's record
 *   (`addressId`), chosen, once the records have loaded. Any change of address (Back, Forward, a link, Apply) resets it,
 *   as `useFilterDraft` resets the Status field.
 * - On Apply: untouched and still loading, the address's id is kept (so applying a status change then keeps it);
 *   untouched and loaded, it is what the field shows (an address id that matches no record is dropped, as the empty
 *   field says); chosen, the chosen record's id; emptied, no filter ("any"); typed but not chosen, refused (F-13: only
 *   a chosen record's id is ever sent).
 *
 * A custom hook (a function whose name starts with `use` and that calls React's hooks) keeps this state per picker;
 * React ties each call's state to its place in the component, so the two calls below never share it.
 */
function usePickerFilter<R extends PickerRecord>(
  applied: ListFilters,
  addressId: string | undefined,
  source: ApiRead<readonly R[]>,
): PickerFilter<R> {
  const [draft, setDraft] = useState<{ readonly from: ListFilters; readonly value: PickerValue<R> | null }>({
    from: applied,
    value: null,
  });
  let typed = draft.value;
  if (draft.from !== applied) {
    // The address changed: show its record again. Adjusting state while drawing, as useFilterDraft does.
    typed = null;
    setDraft({ from: applied, value: null });
  }
  const records = source.state;
  return {
    value: typed ?? pickForAddress(addressId, records),
    onChange: (value) => setDraft({ from: applied, value }),
    picked: () => {
      if (typed === null) {
        if (records.kind !== 'loaded') {
          return { ok: true, id: addressId };
        }
        const shown = pickForAddress(addressId, records).chosen;
        return { ok: true, id: shown === null ? undefined : String(shown.id) };
      }
      if (typed.chosen !== null) {
        return { ok: true, id: String(typed.chosen.id) };
      }
      // An emptied picker is "any": the filter is optional, so empty is not an error here.
      return typed.text.trim() === '' ? { ok: true, id: undefined } : { ok: false };
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The table and the screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Design 16.21, AC-51.1: the seven columns. The sales order is the row's lead, "Sales order #2", and a link to its
 * detail (design 12.6: the whole row can be clicked, but only the link is a Tab stop). Every API string is a SafeText
 * (design 12.8): the customer's name inside OrderCustomer and the reference; times are local (F-8).
 *
 * Widths (T-061 browser check, decision #338 d): the lead's words are in the `num` class (one line), so "#2" never
 * drops under "Sales order" (it did at 1280 px). Customer is `wide`: API text may wrap anywhere (design 12.8), so at
 * 768 px the table squeezed a long customer name to a few letters a line, broken mid-word; a wide column keeps the
 * stylesheet's 200 px floor (decision #336 k 2), the table scrolls in its frame instead, and on a phone the customer
 * takes the block's full width. Customer reference is not: its one-line heading already keeps it about 125 px wide,
 * and a second 200 px floor made the table 10 px wider than its frame at 1280 px.
 */
const columns: readonly DataTableColumn<SalesOrderSummary>[] = [
  {
    key: 'number',
    header: 'Sales order',
    lead: true,
    cell: (order) => (
      <RecordLink to={salesOrderPath(order.number)} className="row-link">
        <span className="num">{salesOrderText(order.number)}</span>
      </RecordLink>
    ),
  },
  { key: 'customer', header: 'Customer', wide: true, cell: (order) => <OrderCustomer customer={order.customer} /> },
  {
    key: 'reference',
    header: 'Customer reference',
    // Design 16.21: "-" (read as "none") when the customer gave none.
    cell: (order) => <ValueOrNone value={order.customerReference} format={(text) => <SafeText text={text} />} />,
  },
  { key: 'status', header: 'Status', cell: (order) => <StatusBadge kind="sales-order" status={order.status} /> },
  { key: 'created', header: 'Created', cell: (order) => <span className="num">{formatLocalTime(order.createdAt)}</span> },
  {
    key: 'changed',
    header: 'Status changed',
    cell: (order) => <span className="num">{formatLocalTime(order.statusChangedAt)}</span>,
  },
  // `numeric`: right-aligned in tabular figures (the cell's `n` class, design 17.5). A count, so no unit.
  { key: 'lines', header: 'Lines', numeric: true, cell: (order) => order.lineCount },
];

/**
 * The Sales orders screen (design 16.21).
 *
 * - AC-51.1: per sales order its number, customer (F-10), customer reference, status, created time, time of the latest
 *   status change and number of lines; newest first, 50 to a page (F-6). Filtered by status, customer (picker) and item
 *   (picker), combined, with Apply filters. With none: "No sales orders yet.", or "No sales orders match these
 *   filters." with a filter set.
 * - F-13, design 12.9: the customer picker lists every customer, inactive ones marked; the item picker every item.
 *   Typed text that was not chosen shows "Choose a customer from the list." (or "an item") under its picker and in
 *   the message area, and nothing is requested. An empty picker is no filter, and says "Any customer" ("Any item").
 * - F-11: "New sales order" only for a user who may open `/sales-orders/new` (Seller, Manager); Refresh for everyone.
 */
export function SalesOrdersScreen() {
  // Decision #300: called first, unconditionally. No form hands this screen a flash today (New sales order opens the
  // order it made); the banner area is drawn so the list follows the same pattern as every other.
  const banner = useBanner();
  const roles = useSession()?.roles ?? [];

  const list = useListAddress(filterReaders);
  const { status, customerId, itemId } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // F-13, design 16.21: the pickers' sources, each read once when the screen opens. A failure shows under its picker
  // with its own Try again (design 12.9) and does not stop the list. Both are module functions, the same on every
  // draw, so useApiRead reads each once; it calls them with no argument, which means no filter:
  // - every customer, active or not (`GET /customers`, every page): an inactive customer still has sales orders
  //   (AC-29.4), and the Picker marks it " (inactive)" (F-10);
  // - every item of both types (`GET /items`, every page; AC-24.8).
  const customers = useApiRead(readAllCustomers);
  const items = useApiRead(readAllItems);
  const customerFilter = usePickerFilter(list.filters, customerId, customers);
  const itemFilter = usePickerFilter(list.filters, itemId, items);

  // Decision #332 b: the last failed check, kept with the filters it was made on, so it shows only while the address
  // still has them.
  const [check, setCheck] = useState<FilterCheck | null>(null);
  const problem = check !== null && check.filters === list.filters ? check.problem : null;

  // F-6, design 16.21: `GET /sales-orders?status=...&customerId=...&itemId=...&page=...&pageSize=50`. useCallback makes
  // a new read function only when a filter or the page in the address changes, which tells useApiRead to read again.
  const load = useCallback(
    () =>
      readSalesOrdersPage(
        {
          status,
          customerId: customerId === undefined ? undefined : Number(customerId),
          itemId: itemId === undefined ? undefined : Number(itemId),
        },
        page,
      ),
    [status, customerId, itemId, page],
  );
  const read = useApiRead(load);
  const { state } = read;

  const empty: EmptySentences = { noRecords: noSalesOrdersText, noMatches: noMatchingSalesOrdersText };

  /**
   * AC-51.1, decision #201: Apply filters (or Enter in a field) puts the chosen filters into the address, page 1; the
   * three combine (AND, design 5.12). Each picker gives its id as {@link usePickerFilter} says. Typed but unchosen text
   * in either picker is refused (F-13), both messages at once in field order (design 12.4), and nothing is requested.
   */
  function applyFilters() {
    const customer = customerFilter.picked();
    const item = itemFilter.picked();
    if (!customer.ok || !item.ok) {
      const unchosen: (FieldMessage<FilterField> | null)[] = [
        customer.ok ? null : { field: 'customerId', message: chooseFromListText.customer },
        item.ok ? null : { field: 'itemId', message: chooseFromListText.item },
      ];
      setCheck({ filters: list.filters, problem: checksProblem(unchosen) });
      return;
    }
    setCheck(null);
    list.applyFilters({ status: draft.status, customerId: customer.id, itemId: item.id });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{salesOrdersTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 16.21, 19: the create action first (primary), Refresh last. F-11: only for a user the route table
              lets open New sales order (Seller, Manager), so the button never leads to "Not allowed" (#320 b). */}
          {canOpen(roles, newSalesOrderPath) ? (
            <Link className="btn btn--primary" to={newSalesOrderPath}>
              {newSalesOrderButtonText}
            </Link>
          ) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.4: a failed check of the filters lists its messages here and takes focus. */}
      <MessageArea problem={problem} />
      <LoadFailure read={read} />

      {/* AC-51.1, decision #201: the filters are applied with the button (or Enter), and always show page 1. Design
          12.9, decision #335: each picker field keeps at least 280 px in the bar, so choosing a record does not shift
          it. */}
      <FilterBar onApply={applyFilters}>
        <SelectFilter
          label="Status"
          name="status"
          options={statusOptions}
          value={draft.status ?? ''}
          onChange={(value) => setDraft('status', filterReaders.status(value))}
        />
        {/* Design 16.21: "Customer" (every customer, inactive ones marked, "Any customer" while empty) and "Item" (every
            item, "Any item"). Their ids are the API's names, so a check's message lands under the right one (design
            12.4). With a list closed, Enter submits the filter form (Picker). */}
        <Picker
          id="customerId"
          label={customerFilterLabel}
          placeholder={anyCustomerText}
          source={customers}
          pluralNoun="customers"
          emptyText={noCustomersText}
          value={customerFilter.value}
          onChange={customerFilter.onChange}
          errors={problem?.fields.customerId}
        />
        <Picker
          id="itemId"
          label={itemFilterLabel}
          placeholder={anyItemText}
          source={items}
          pluralNoun="items"
          emptyText={itemsEmpty.noRecords}
          value={itemFilter.value}
          onChange={itemFilter.onChange}
          errors={problem?.fields.itemId}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={salesOrdersTitle}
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
