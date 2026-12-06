/**
 * Items, the list (US-57: AC-57.1, AC-57.2 entry, AC-57.6; design 16.26, 12.6), at `/items` for every role.
 *
 * The list pattern of design 12.6: the title with "Add item" (Manager only) and Refresh, the banner and the message
 * area, the Type filter, then the count line, the table and the pager. Every item is one row: its name with its id (a
 * link to its detail, design 16.28), its type in words, its unit and its description. The API sends them newest first.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Items". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import { readItemsPage, type Item } from '../../api/items';
import type { ItemType } from '../../api/stock';
import { recordKinds } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { BannerArea, useBanner } from '../../components/Banner';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { FilterBar, SelectFilter, type FilterOption } from '../../components/FilterBar';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { NameWithId, SafeText } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useFilterDraft, useListAddress, type FilterReaders } from '../../components/useListAddress';
import { ValueOrNone } from '../../format/NoValue';
import { useSession } from '../../session/SessionContext';

/** Design 16.26: the page title, the screen's h1 and the start of the table's caption ("Items, 3 items"). */
export const itemsTitle = 'Items';

/** Design 16.26, 18.2: the Manager's create action (primary), which opens 16.27. */
export const addItemButtonText = 'Add item';

/** Where Items lives (design 12.1); the same path 16.34's "See all items" uses. */
export const itemsListPath = recordKinds.item.listPath;

/** Design 16.28: the detail's back link, also used by Add item (decision #316 d). */
export const backToItemsText = 'Back to items';

/** AC-57.1, design 16.26, 16.28: an item's type in words, on the list, the detail and the form's radio buttons. */
export const itemTypeWords: Readonly<Record<ItemType, string>> = {
  RawMaterial: 'Raw material',
  FinishedProduct: 'Finished product',
};

/** The list's nouns, for the count line ("3 items"), the caption and "Loading items...". */
const nouns: ListNouns = { singular: 'item', plural: 'items' };

/** AC-57.1, design 16.26 and 18.4: the two empty sentences. */
export const itemsEmpty: EmptySentences = {
  noRecords: 'No items yet. A Manager adds them.',
  noMatches: 'No items match these filters.',
};

/** Design 16.26: the Type filter's choices, sent as `type`; "All items" is no filter. */
const typeOptions: readonly FilterOption[] = [
  { value: '', label: 'All items' },
  { value: 'RawMaterial', label: 'Raw materials' },
  { value: 'FinishedProduct', label: 'Finished products' },
];

/** The Items list's one filter, under the API's parameter name (design 5.4: `GET /items?type=RawMaterial`). */
type ItemFilters = { readonly type: ItemType | undefined };

/**
 * Design 12.1: the list reads only the values it knows. `type` counts when it is exactly one of the API's two names;
 * anything else (another word, another letter case, empty) is "All items".
 */
const filterReaders: FilterReaders<ItemFilters> = {
  type: (text) => (text === 'RawMaterial' || text === 'FinishedProduct' ? text : undefined),
};

/**
 * Design 16.26: the four columns. The item is the row's lead, "Cheese (#3)" (F-10), and a link to its detail (design
 * 12.6: the whole row can be clicked, but only the link is a Tab stop). Every API string is a SafeText (design 12.8).
 */
const columns: readonly DataTableColumn<Item>[] = [
  {
    key: 'item',
    header: 'Item',
    lead: true,
    cell: (item) => (
      <RecordLink to={`${itemsListPath}/${item.id}`} className="row-link">
        <NameWithId name={item.name} id={item.id} />
      </RecordLink>
    ),
  },
  { key: 'type', header: 'Type', cell: (item) => itemTypeWords[item.type] },
  // In the `num` class (one line), as on Stock: in this narrow column the browser would otherwise break "Bag" apart.
  { key: 'unit', header: 'Unit', cell: (item) => <span className="num"><SafeText text={item.unit} /></span> },
  // Design 16.26: "-" when none (null, design 5.4); a long description wraps, and takes the full width on a phone.
  {
    key: 'description',
    header: 'Description',
    wide: true,
    cell: (item) => <ValueOrNone value={item.description} format={(text) => <SafeText text={text} />} />,
  },
];

/**
 * The Items screen (design 16.26).
 *
 * - AC-57.1: every item with its name and id, type in words, unit and description, newest first, 50 to a page (F-6),
 *   filtered by type with Apply filters; or "No items yet. A Manager adds them." ("No items match these filters." with
 *   a filter set).
 * - AC-57.2: a Manager sees "Add item", which opens the form (design 16.27).
 * - AC-57.6: Warehouse, Production and Seller users see the list only, with no Add item (F-11).
 */
export function ItemsScreen() {
  // Decision #300: called first, unconditionally, so the "Deleted item ..." flash that the item's detail hands to this
  // screen (design 16.28) is taken on its first draw.
  const banner = useBanner();
  // F-11, AC-57.6: only a Manager may add items. A user with several roles gets it if any of them is Manager (12.10).
  const isManager = useSession()?.roles.includes('Manager') ?? false;

  const list = useListAddress(filterReaders);
  const { type } = list.filters;
  const { page } = list;
  const [draft, setDraft] = useFilterDraft(list.filters);

  // F-6, design 16.26: `GET /items?type=...&page=...&pageSize=50`. useCallback makes a new read function only when the
  // filter or the page in the address changes, which is what tells useApiRead to read again (F-14).
  const load = useCallback(() => readItemsPage(type, page), [type, page]);
  const read = useApiRead(load);
  const { state } = read;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{itemsTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 12.6, 19: the create action first (primary), Refresh last. F-11: Add item only for a Manager. */}
          {isManager ? (
            <Link className="btn btn--primary" to={`${itemsListPath}/new`}>
              {addItemButtonText}
            </Link>
          ) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      <LoadFailure read={read} />

      {/* AC-57.1, decision #201: the type filter is applied with the button (or Enter), and always shows page 1. */}
      <FilterBar onApply={() => list.applyFilters(draft)}>
        <SelectFilter
          label="Type"
          name="type"
          options={typeOptions}
          value={draft.type ?? ''}
          onChange={(value) => setDraft('type', filterReaders.type(value))}
        />
      </FilterBar>

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={itemsTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(item) => item.id}
          rowsAreLinks
          empty={itemsEmpty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}
