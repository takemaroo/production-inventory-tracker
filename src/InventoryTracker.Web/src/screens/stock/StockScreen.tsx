/**
 * Stock, the home screen (US-38; design 16.3, mockup design/mockups/stock.html), at `/stock` for every role.
 *
 * One page of `GET /stock` (design 5.5): for every item, what is in the Warehouse and in production storage, what open
 * sales orders ask for, and for a raw material what is committed to the order in production, in pending returns and
 * free as leftover. Every figure is the API's; the screen calculates nothing (PRD row 70).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. The frame has already
 * checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx), and it draws the document
 * title of design 12.2 and 18.1: "Stock", an en dash (U+2013, built from its code point in src/app/documentTitle.ts),
 * then "Production & Inventory Tracker".
 */
import { useCallback } from 'react';
import { readStockPage, type ItemType, type StockRow } from '../../api/stock';
import { RecordLink } from '../../app/RecordLink';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { NameWithId, Quantity, SafeText } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { NoValue, ValueOrNone } from '../../format/NoValue';

/** Design 16.3: the page title, the screen's h1 and the start of the table's caption ("Stock, 56 items"). */
export const stockTitle = 'Stock';

/** Design 16.3: the sub-line under the title, word for word. */
export const stockSubLine = 'Warehouse and production storage now, with what open sales orders ask for.';

/** Design 16.3: the list's nouns, for the count line ("4 items"), the caption and "Loading items...". */
const nouns: ListNouns = { singular: 'item', plural: 'items' };

/** AC-38.5, design 16.3 and 18.4: the two empty sentences. */
export const stockEmpty: EmptySentences = {
  noRecords: 'No items yet. A Manager adds them.',
  noMatches: 'No items match these filters.',
};

/** Design 16.3: the type filter's choices, sent as `itemType`; "All items" is no filter. */
const typeOptions: readonly FilterOption[] = [
  { value: '', label: 'All items' },
  { value: 'RawMaterial', label: 'Raw materials' },
  { value: 'FinishedProduct', label: 'Finished products' },
];

/**
 * The Stock list's one filter, under the API's parameter name. (A `type` rather than an `interface`, so TypeScript
 * accepts it wherever a record of filter values is expected.)
 */
type StockFilters = { readonly itemType: ItemType | undefined };

/**
 * Design 12.1: the list reads only the values it knows. `itemType` counts when it is exactly one of the API's two
 * names; anything else (another word, another letter case, empty) is "All items".
 */
const filterReaders: FilterReaders<StockFilters> = {
  itemType: (text) => (text === 'RawMaterial' || text === 'FinishedProduct' ? text : undefined),
};

/** Design 16.3: the Type column's words. */
const typeWords: Readonly<Record<ItemType, string>> = {
  RawMaterial: 'Raw material',
  FinishedProduct: 'Finished product',
};

/**
 * Design 16.3, AC-38.4: the nine columns, the same for every role, in the design's order; numbers right-aligned. Every
 * quantity carries its unit (decision #209), and a zero is "0 kg", never blank (AC-38.1).
 */
const columns: readonly DataTableColumn<StockRow>[] = [
  // F-10: "Cheese (#3)", the row's lead. Rows are not links: there is no stock detail screen (design 16.3).
  { key: 'item', header: 'Item', lead: true, cell: (row) => <NameWithId name={row.itemName} id={row.itemId} /> },
  { key: 'type', header: 'Type', cell: (row) => typeWords[row.itemType] },
  // The unit is API text, so it is a SafeText, whose class lets long words break anywhere. In this narrow column the
  // browser took that offer and drew "Bag" as "Ba / g" (seen in Edge at 1280 px), so the unit sits in the `num` class
  // (one line), as it does inside every quantity (design 12.7: a unit is never broken away from itself).
  { key: 'unit', header: 'Unit', cell: (row) => <span className="num"><SafeText text={row.unit} /></span> },
  { key: 'warehouse', header: 'Warehouse', numeric: true, cell: (row) => <Quantity value={row.warehouse} unit={row.unit} /> },
  {
    key: 'production-storage',
    header: 'Production storage',
    numeric: true,
    cell: (row) => <Quantity value={row.productionStorage} unit={row.unit} />,
  },
  // AC-31.3: open demand is shown as it is, even when it is more than the Warehouse holds: no highlight.
  { key: 'open-demand', header: 'Open demand', numeric: true, cell: (row) => <Quantity value={row.openDemand} unit={row.unit} /> },
  { key: 'committed', header: 'Committed', numeric: true, cell: (row) => <Committed row={row} /> },
  // AC-38.1: "-" for a finished product, whose value is null (design 5.5).
  {
    key: 'pending-returns',
    header: 'Pending returns',
    numeric: true,
    cell: (row) => <ValueOrNone value={row.pendingReturns} format={(value) => <Quantity value={value} unit={row.unit} />} />,
  },
  {
    key: 'free-leftover',
    header: 'Free leftover',
    numeric: true,
    cell: (row) => <ValueOrNone value={row.freeLeftover} format={(value) => <Quantity value={value} unit={row.unit} />} />,
  },
];

/**
 * AC-38.1, AC-38.3, AC-38.4, AC-36.5, design 16.3: the Committed cell. For a raw material used by the order in
 * production, "1,020 kg (order #12)", where "order #12" links to the order for the roles that can open it (Warehouse,
 * Production, Manager) and is plain text for the others (a Seller-only user, AC-30.7); `RecordLink` decides from the
 * route table. With no such order, the API sends 0 and no number: "0 kg". For a finished product, "-".
 */
function Committed({ row }: { readonly row: StockRow }) {
  if (row.committedToOrder === null) {
    return <NoValue />;
  }
  const quantity = <Quantity value={row.committedToOrder} unit={row.unit} />;
  if (row.committedOrderNumber === null) {
    return quantity;
  }
  const orderNumber = row.committedOrderNumber;
  return (
    <>
      {quantity} (<RecordLink to={`/production-orders/${orderNumber}`}>order #{orderNumber}</RecordLink>)
    </>
  );
}

/**
 * The Stock screen (design 16.3): title, sub-line and Refresh; the message area; the Type filter; then the count line,
 * the table and the pager, or the loading line, or an empty sentence.
 */
export function StockScreen() {
  const list = useListAddress(filterReaders);
  const { itemType } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // F-6, design 16.3: `GET /stock?itemType=...&page=...&pageSize=50`. useCallback makes a new read function only when
  // the filter or the page in the address changes, which is what tells useApiRead to read again (F-14: nothing else
  // reloads by itself).
  const load = useCallback(() => readStockPage({ itemType, page }), [itemType, page]);
  const read = useApiRead(load);
  const { state } = read;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{stockTitle}</h1>
          <p className="sub">{stockSubLine}</p>
        </div>
        <div className="actions">
          <RefreshButton read={read} />
        </div>
      </div>

      <LoadFailure read={read} />

      {/* AC-38.2, decision #201: the type filter is applied with the button (or Enter), and always shows page 1. */}
      <FilterBar onApply={() => list.applyFilters(draft)}>
        <SelectFilter
          label="Type"
          name="itemType"
          options={typeOptions}
          value={draft.itemType ?? ''}
          onChange={(value) => setDraft('itemType', filterReaders.itemType(value))}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={stockTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(row) => row.itemId}
          empty={stockEmpty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}
