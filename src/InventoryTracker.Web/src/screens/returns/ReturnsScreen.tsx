/**
 * Returns, the list (US-48: AC-48.1; F-6, F-11, F-13; design 16.14, 12.6, 12.9; decisions #201, #332), at `/returns` for
 * Warehouse, Production and Manager users.
 *
 * The list pattern of design 12.6. Top to bottom: the title with "New return" (Manager only) and Refresh, the banner
 * and the message area, the filters "Status" and "Material", then the count line, the table and the pager. Each return
 * is one row: "#5" (a link to its detail, design 16.16), the material, the quantity with its unit, the reason, the
 * linked order ("order #9", a link) or "-", the status badge, and who created it and when. The API sends them newest
 * first.
 *
 * Design 3.9 uses the status filter as the warehouse's work queue: `/returns?status=Pending` is the address the "See
 * pending returns" link of Send materials opens (AC-42.4), so it must read as "Pending" straight from the address.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Returns". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import type { ApiResult } from '../../api/http';
import { readAllItems, type Item } from '../../api/items';
import { readReturnsPage, type LeftoverReturn, type ReturnHistoryEntry, type ReturnStatus } from '../../api/returns';
import { canOpen } from '../../app/access';
import { recordKinds } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { parseRecordNumber } from '../../app/routeParams';
import { BannerArea, useBanner } from '../../components/Banner';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { checksProblem, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { chooseFromListText, emptyPick, Picker, type PickerValue } from '../../components/Picker';
import { Quantity, SafeText } from '../../components/SafeText';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiRead, type ApiReadState } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { showDirectionCharacters } from '../../format/direction';
import { NoValue, ValueOrNone } from '../../format/NoValue';
import { formatLocalTime } from '../../format/times';
import { useSession } from '../../session/SessionContext';
import { orderInSentence, orderPath } from '../production-orders/ProductionOrdersScreen';
import { noRawMaterialsText } from '../receipts/RecordReceiptScreen';

/** Design 16.14: the page title, the screen's h1 and the start of the table's caption. */
export const returnsTitle = 'Returns';

/** Where the list lives (design 12.1); the same path 16.34's "See all returns" uses. */
export const returnsListPath = recordKinds.return.listPath;

/** Design 12.1, 16.15: the address of the New return form. */
export const newReturnPath = `${returnsListPath}/new`;

/** Design 16.14, 18.2: the list's create action (primary, Manager only). */
export const newReturnButtonText = 'New return';

/** Design 16.15, 16.16: the back link of the form and the detail. */
export const backToReturnsText = 'Back to returns';

/** Design 16.14: a return as the list names it, "#5". */
export function returnNumberText(number: number): string {
  return `#${number}`;
}

/** Design 12.1: the address of one return's detail, `/returns/5`. */
export function returnPath(number: number): string {
  return `${returnsListPath}/${number}`;
}

/** The list's nouns, for the count line ("3 returns"), the caption and "Loading returns...". */
const nouns: ListNouns = { singular: 'return', plural: 'returns' };

/** Design 16.14, 18.4: "nothing at all" with no filter set. */
export const noReturnsText = 'No returns yet.';

/** Design 16.14, 18.4: "nothing matches the filters". */
export const noMatchingReturnsText = 'No returns match these filters.';

/** Design 16.14: the material filter's label. */
export const materialFilterLabel = 'Material';

/** Design 16.14: the material filter's empty text: an empty picker is no filter, so any material (decision #335). */
export const anyMaterialText = 'Any material';

/**
 * F-13, design 12.9, 16.14, 16.15: the raw material pickers' source (`GET /items?type=RawMaterial`, every page), for the
 * list's material filter and New return's picker. Defined once, outside any component, so `useApiRead` sees the same
 * function on every draw and reads the list once.
 */
export function readRawMaterials(): Promise<ApiResult<Item[]>> {
  return readAllItems('RawMaterial');
}

/**
 * Design 16.14: who created a return and when are its first history entry, the Pending one (design 5.9). Null only if
 * the API ever sent a return with no history, which it never does; the screen then shows "-".
 */
export function createdEntry(leftoverReturn: LeftoverReturn): ReturnHistoryEntry | null {
  return leftoverReturn.history[0] ?? null;
}

/** AC-48.1, design 3.1: the three statuses a return can have, in design 16.14's order (the filter's values). */
const returnStatuses: readonly ReturnStatus[] = ['Pending', 'Received', 'Cancelled'];

/** Design 16.14: the Status filter's choices, sent as `status`; "All statuses" is no filter. */
const statusOptions: readonly FilterOption[] = [
  { value: '', label: 'All statuses' },
  ...returnStatuses.map((status) => ({ value: status, label: status })),
];

/**
 * The list's two filters, under the API's parameter names (design 5.9). `itemId` is held as text, because the address
 * is text; once applied it is always plain digits of a whole id ("3").
 */
type ReturnFilters = {
  readonly status: ReturnStatus | undefined;
  readonly itemId: string | undefined;
};

/**
 * Design 12.1: the list reads only the values it knows. `status` counts when it is exactly one of the three API names
 * (so AC-42.4's `/returns?status=Pending` is read as Pending); `itemId` when it is a whole id the API can hold (the
 * rule of every record number and id in an address; "03" reads as 3). Anything else counts as not set and is not sent.
 */
const filterReaders: FilterReaders<ReturnFilters> = {
  status: (text) => returnStatuses.find((status) => status === text),
  itemId: (text) => {
    const id = parseRecordNumber(text ?? undefined);
    return id === null ? undefined : String(id);
  },
};

/** The one field a check can name on this screen: the material picker, by the API's name. */
type FilterField = 'itemId';

/** A failed filter check and the applied filters it was made on (decision #332 b). */
interface FilterCheck {
  readonly filters: ReturnFilters;
  readonly problem: FormProblem<FilterField> | null;
}

/**
 * The material picker as the user left it, and the applied filters it belongs to. `value` is null until the user
 * types or chooses after the address last changed: the picker then shows the address's material.
 */
interface MaterialDraft {
  readonly from: ReturnFilters;
  readonly value: PickerValue<Item> | null;
}

/**
 * Design 12.6, 12.9: what the material picker shows for the address's `itemId` when the user has not touched it: that
 * raw material, chosen, once the list of raw materials has loaded (the name with its id and unit in the suffix, as the
 * Picker itself shows a choice: direction characters as markers, design 12.8). Nothing while the list loads or failed,
 * or when the id is not a raw material (the list then reads "No returns match these filters.").
 */
function pickForAddress(itemId: string | undefined, materials: ApiReadState<readonly Item[]>): PickerValue<Item> {
  if (itemId === undefined || materials.kind !== 'loaded') {
    return emptyPick;
  }
  const record = materials.data.find((material) => String(material.id) === itemId);
  return record === undefined ? emptyPick : { text: showDirectionCharacters(record.name), chosen: record };
}

/**
 * Design 16.14, AC-48.1: the eight columns. The number is the row's lead, "#5", and a link to its detail (design 12.6:
 * the whole row can be clicked, but only that link and the order's link are Tab stops). The order is "order #9"
 * through `RecordLink` (plain text for a role that cannot open production orders, AC-36.5), or "-" when the return names
 * none. Every API string is a SafeText or a Quantity (design 12.8); reasons keep their line breaks; times are local
 * (F-8); people are their email (F-9).
 */
const columns: readonly DataTableColumn<LeftoverReturn>[] = [
  {
    key: 'number',
    header: 'Number',
    lead: true,
    cell: (row) => (
      <RecordLink to={returnPath(row.number)} className="row-link">
        {returnNumberText(row.number)}
      </RecordLink>
    ),
  },
  { key: 'material', header: 'Material', cell: (row) => <SafeText text={row.itemName} /> },
  { key: 'quantity', header: 'Quantity', numeric: true, cell: (row) => <Quantity value={row.quantity} unit={row.unit} /> },
  { key: 'reason', header: 'Reason', wide: true, cell: (row) => <SafeText text={row.reason} keepLineBreaks /> },
  {
    key: 'order',
    header: 'Order',
    cell: (row) => (
      <ValueOrNone
        value={row.orderNumber}
        format={(orderNumber) => <RecordLink to={orderPath(orderNumber)}>{orderInSentence(orderNumber)}</RecordLink>}
      />
    ),
  },
  { key: 'status', header: 'Status', cell: (row) => <StatusBadge kind="return" status={row.status} /> },
  {
    key: 'by',
    header: 'Created by',
    cell: (row) => {
      const created = createdEntry(row);
      return created === null ? <NoValue /> : <SafeText text={created.by.email} />;
    },
  },
  {
    key: 'created',
    header: 'Created',
    cell: (row) => {
      const created = createdEntry(row);
      return created === null ? <NoValue /> : <span className="num">{formatLocalTime(created.at)}</span>;
    },
  },
];

/**
 * The Returns screen (design 16.14).
 *
 * - AC-48.1: per return its number, material, quantity with unit, reason, linked order (a link) if any, status, and
 *   who created it and when; newest first, 50 to a page (F-6); filtered by status and by material with Apply filters.
 *   With none: "No returns yet.", or "No returns match these filters." with a filter set.
 * - AC-42.4: `/returns?status=Pending` opens the list filtered to Pending, the Status field showing it.
 * - F-13, design 12.9: the material filter is a raw material picker; typed text that was not chosen shows "Choose a
 *   material from the list." under it and in the message area, and nothing is requested. An empty picker is no filter.
 * - F-11: "New return" only for a user who may open `/returns/new` (Manager); Refresh for everyone.
 */
export function ReturnsScreen() {
  // Decision #300: called first, unconditionally. No form hands this screen a flash today (New return opens the
  // return it made); the banner area is drawn so the list follows the same pattern as every other.
  const banner = useBanner();
  const roles = useSession()?.roles ?? [];

  const list = useListAddress(filterReaders);
  const { status, itemId } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // F-13, design 16.14: every raw material, for the picker; read once when the screen opens. A failure shows under the
  // picker with its own Try again (design 12.9) and does not stop the list.
  const materials = useApiRead(readRawMaterials);

  // The material picker as the user left it, reset whenever the address changes (Back, Forward, a link, Apply), as
  // useFilterDraft resets the other fields. Adjusting state while drawing, as useFilterDraft does.
  const [material, setMaterial] = useState<MaterialDraft>({ from: list.filters, value: null });
  let typedMaterial = material.value;
  if (material.from !== list.filters) {
    typedMaterial = null;
    setMaterial({ from: list.filters, value: null });
  }
  const materialValue = typedMaterial ?? pickForAddress(itemId, materials.state);

  // Decision #332 b: the last failed check, kept with the filters it was made on, so it shows only while the address
  // still has them.
  const [check, setCheck] = useState<FilterCheck | null>(null);
  const problem = check !== null && check.filters === list.filters ? check.problem : null;

  // F-6, design 16.14: `GET /returns?status=...&itemId=...&page=...&pageSize=50`. useCallback makes a new read function
  // only when a filter or the page in the address changes, which tells useApiRead to read again.
  const load = useCallback(
    () => readReturnsPage(status, itemId === undefined ? undefined : Number(itemId), page),
    [status, itemId, page],
  );
  const read = useApiRead(load);
  const { state } = read;

  const empty: EmptySentences = { noRecords: noReturnsText, noMatches: noMatchingReturnsText };

  /**
   * AC-48.1, decision #201: Apply filters (or Enter in a field) puts the chosen filters into the address, page 1. The
   * material is the address's own while the picker is untouched and the raw materials are still loading (so applying
   * a status change then keeps it). Once they have loaded, it is what the field shows: the chosen record's id, or no
   * filter when the field is empty, which includes an address id that is not a raw material (decision #334 b). Typed
   * but unchosen text is refused (F-13): only a chosen record's id is ever sent.
   */
  function applyFilters() {
    let materialFilter = itemId;
    if (typedMaterial === null && materials.state.kind === 'loaded') {
      // Untouched, loaded: the field shows the address's material, or nothing when that id is not a raw material.
      const shown = pickForAddress(itemId, materials.state).chosen;
      materialFilter = shown === null ? undefined : String(shown.id);
    } else if (typedMaterial !== null) {
      if (typedMaterial.chosen !== null) {
        materialFilter = String(typedMaterial.chosen.id);
      } else if (typedMaterial.text.trim() === '') {
        // An emptied picker is "any material": the filter is optional, so empty is not an error here.
        materialFilter = undefined;
      } else {
        const message = { field: 'itemId', message: chooseFromListText.material } as const;
        setCheck({ filters: list.filters, problem: checksProblem<FilterField>([message]) });
        return;
      }
    }
    setCheck(null);
    list.applyFilters({ status: draft.status, itemId: materialFilter });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{returnsTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 16.14, 19: the create action first (primary), Refresh last. F-11: only for a user the route table
              lets open New return (a Manager), so the button never leads to "Not allowed" (decision #320 b). */}
          {canOpen(roles, newReturnPath) ? (
            <Link className="btn btn--primary" to={newReturnPath}>
              {newReturnButtonText}
            </Link>
          ) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.4: a failed check of the filters lists its message here and takes focus. */}
      <MessageArea problem={problem} />
      <LoadFailure read={read} />

      {/* AC-48.1, decision #201: the filters are applied with the button (or Enter), and always show page 1. */}
      <FilterBar onApply={applyFilters}>
        <SelectFilter
          label="Status"
          name="status"
          options={statusOptions}
          value={draft.status ?? ''}
          onChange={(value) => setDraft('status', filterReaders.status(value))}
        />
        {/* Design 16.14: "Material" (picker, raw materials, optional, "Any material" while empty). Its id is the API's
            name, so the check's message lands under it (design 12.4). With the list closed, Enter submits the filter
            form (Picker). */}
        <Picker
          id="itemId"
          label={materialFilterLabel}
          placeholder={anyMaterialText}
          source={materials}
          pluralNoun="raw materials"
          emptyText={noRawMaterialsText}
          value={materialValue}
          onChange={(value) => setMaterial({ from: list.filters, value })}
          errors={problem?.fields.itemId}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={returnsTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(row) => row.number}
          rowsAreLinks
          empty={empty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}
