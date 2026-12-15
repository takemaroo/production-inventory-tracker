/**
 * Customers, the list (US-50: AC-50.1, AC-50.2 entry, AC-50.6; AC-37.4; design 16.18, 12.6), at `/customers` for
 * Warehouse, Manager and Seller users.
 *
 * The list pattern of design 12.6: the title with "Add customer" (Seller and Manager) and Refresh, the banner and the
 * message area, the Status filter, then the count line, the table and the pager. Every customer is one row: its name
 * with its id (a link to its detail, design 16.19), "Active" or "Inactive" as a badge, who created it and when. The
 * API sends them newest first.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Customers". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import { readCustomersPage, type Customer } from '../../api/customers';
import { canOpen } from '../../app/access';
import { recordKinds } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { BannerArea, useBanner } from '../../components/Banner';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { NameWithId, SafeText } from '../../components/SafeText';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { formatLocalTime } from '../../format/times';
import { useSession } from '../../session/SessionContext';

/** Design 16.18: the page title, the screen's h1 and the start of the table's caption ("Customers, 3 customers"). */
export const customersTitle = 'Customers';

/** Design 16.18, 18.2: the create action (primary, Seller and Manager), which opens 16.20; also Add's send button. */
export const addCustomerButtonText = 'Add customer';

/** Where Customers lives (design 12.1); the same path 16.34's "See all customers" uses. */
export const customersListPath = recordKinds.customer.listPath;

/** Where Add customer lives (design 12.1). Asking the route table about it gives the roles that may add (F-11). */
export const addCustomerPath = `${customersListPath}/new`;

/** Design 16.19, 16.20: the back link of the detail and of Add customer. */
export const backToCustomersText = 'Back to customers';

/** The list's nouns, for the count line ("3 customers"), the caption and "Loading customers...". */
const nouns: ListNouns = { singular: 'customer', plural: 'customers' };

/** Design 16.18, 18.4: the empty sentence with no filter set, for every role. */
export const noCustomersText = 'No customers yet.';

/** Design 16.18, 18.4: what Seller and Manager users also read then, since they have the Add customer button. */
export const addTheFirstOneText = 'Add the first one with Add customer.';

/** Design 16.18, 18.4: the empty sentence with a filter set. */
export const noCustomersMatchText = 'No customers match these filters.';

/**
 * Design 16.18: the Status filter's choices, sent as `isActive`; "All customers" is no filter, and is where the list
 * starts (AC-50.1, PRD row 87).
 */
const statusOptions: readonly FilterOption[] = [
  { value: '', label: 'All customers' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

/** The Customers list's one filter, under the API's parameter name (design 5.11: `GET /customers?isActive=false`). */
type CustomerFilters = { readonly isActive: 'true' | 'false' | undefined };

/**
 * Design 12.1: the list reads only the values it knows. `isActive` counts when it is exactly "true" or "false", the
 * two values the filter itself writes; anything else ("TRUE", "yes", empty) is "All customers". (The API would accept
 * any letter case, design 5.11, but an address the front end did not write is treated as not set.)
 */
const filterReaders: FilterReaders<CustomerFilters> = {
  isActive: (text) => (text === 'true' || text === 'false' ? text : undefined),
};

/**
 * F-10, AC-37.4, design 12.8: a customer on the page, "Deli Norte (#4)", or "Cafe Sur (#7) (inactive)" when it is
 * deactivated. The id is what tells two look-alike names apart ("Deli Norte", and the same name with a Cyrillic "o",
 * U+043E), so it is always drawn, whole, after the name. The list, the detail, the forms' titles and back links, and
 * the dialogs all use this one component (decision #337).
 */
export function CustomerName({ customer }: { readonly customer: Customer }) {
  return <NameWithId name={customer.name} id={customer.id} inactive={!customer.isActive} />;
}

/**
 * AC-50.1, design 16.18 and 17.6: "Active" or "Inactive" in words, as a badge. The words come from the design's
 * table (src/components/StatusBadge.tsx), looked up from the API's `isActive` flag.
 */
export function CustomerStatus({ customer }: { readonly customer: Customer }) {
  return <StatusBadge kind="active-state" status={customer.isActive ? 'Active' : 'Inactive'} />;
}

/**
 * Design 16.18: the four columns. The customer is the row's lead and a link to its detail (design 12.6: the whole row
 * can be clicked, but only the link is a Tab stop). Every API string is a SafeText (design 12.8): the name inside
 * CustomerName, and the creator's email (F-9).
 */
const columns: readonly DataTableColumn<Customer>[] = [
  {
    key: 'customer',
    header: 'Customer',
    lead: true,
    cell: (customer) => (
      <RecordLink to={`${customersListPath}/${customer.id}`} className="row-link">
        <CustomerName customer={customer} />
      </RecordLink>
    ),
  },
  { key: 'status', header: 'Status', cell: (customer) => <CustomerStatus customer={customer} /> },
  // `wide`: the stylesheet gives a wide text column a 200 px floor at 640 px and up, and the block's full width on a
  // phone. Without it, a long customer name took the spare width and the email (which may wrap anywhere, design 12.8)
  // broke mid-word even at 1280 px ("first.manager@example" / ".com"; T-060 browser check, decision #337).
  {
    key: 'createdBy',
    header: 'Created by',
    wide: true,
    cell: (customer) => <SafeText text={customer.createdBy.email} />,
  },
  // F-8, design 12.7: the computer's local time, "2026-12-01 02:30", in the `num` class (one line, tabular figures).
  {
    key: 'created',
    header: 'Created',
    cell: (customer) => <span className="num">{formatLocalTime(customer.createdAt)}</span>,
  },
];

/**
 * The Customers screen (design 16.18).
 *
 * - AC-50.1: every customer with its name and id (F-10), "Active" or "Inactive" in words, who created it and when,
 *   newest first, 50 to a page (F-6), filtered by All customers, Active or Inactive with Apply filters (All to start).
 *   With none: "No customers yet." ("No customers match these filters." with a filter set).
 * - AC-50.2: Seller and Manager users see "Add customer", which opens the form (design 16.20), and the empty sentence
 *   ends "Add the first one with Add customer." for them.
 * - AC-50.6: Warehouse users see the list only, with no Add customer (F-11).
 * - AC-37.4: two customers whose names look the same are told apart by their ids: "Deli Norte (#4)", and "Deli Norte
 *   (#9)" written with a Cyrillic "o" (U+043E).
 */
export function CustomersScreen() {
  // Decision #300: called first, unconditionally, so the "Deleted customer ..." flash that the customer's detail hands
  // to this screen (design 16.19) is taken on its first draw.
  const banner = useBanner();
  // F-11, AC-50.6: Add customer shows when the route table says the user may open it (Seller or Manager; a user with
  // several roles gets it if any of them may, design 12.10), so the button never leads to "Not allowed" (#320 b).
  const canAdd = canOpen(useSession()?.roles ?? [], addCustomerPath);

  const list = useListAddress(filterReaders);
  const { isActive } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // F-6, design 16.18: `GET /customers?isActive=...&page=...&pageSize=50`. The address holds "true" or "false" as text;
  // the API is sent the flag. useCallback makes a new read function only when the filter or the page in the address
  // changes, which is what tells useApiRead to read again (F-14).
  const load = useCallback(
    () => readCustomersPage(isActive === undefined ? undefined : isActive === 'true', page),
    [isActive, page],
  );
  const read = useApiRead(load);
  const { state } = read;

  // Design 16.18, 18.4: the "no records yet" sentence names the Add customer button only to those who have it.
  const empty: EmptySentences = {
    noRecords: canAdd ? `${noCustomersText} ${addTheFirstOneText}` : noCustomersText,
    noMatches: noCustomersMatchText,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{customersTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 12.6, 19: the create action first (primary), Refresh last. F-11: Add customer for S and M only. */}
          {canAdd ? (
            <Link className="btn btn--primary" to={addCustomerPath}>
              {addCustomerButtonText}
            </Link>
          ) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      <LoadFailure read={read} />

      {/* AC-50.1, decision #201: the status filter is applied with the button (or Enter), and always shows page 1. */}
      <FilterBar onApply={() => list.applyFilters(draft)}>
        <SelectFilter
          label="Status"
          name="isActive"
          options={statusOptions}
          value={draft.isActive ?? ''}
          onChange={(value) => setDraft('isActive', filterReaders.isActive(value))}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={customersTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(customer) => customer.id}
          rowsAreLinks
          empty={empty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}
