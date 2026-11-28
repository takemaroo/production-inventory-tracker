/**
 * `PagedList`: one API page of a list, with everything design 12.6 puts around it: the count line, the table, the
 * pager, the two empty sentences and the page past the end (F-6, design 12.6, 17.5, 18.1, 18.4).
 *
 * A list screen draws its title, Refresh, message area and filter bar itself, then this once its read has loaded.
 */
import { Link } from 'react-router';
import type { Page } from '../api/paging';
import { CountLine, countText, type ListNouns } from './CountLine';
import { DataTable, type DataTableColumn } from './DataTable';
import { Pager, pageCountOf } from './Pager';

/** Design 18.1: shown for a page number past the end of the list, typed into the address. */
export const pastTheEndText = 'This page is past the end of the list.';

/** Design 18.1: the link under {@link pastTheEndText}. */
export const goToPageOneText = 'Go to page 1';

/** A list's two empty sentences (design 18.4). */
export interface EmptySentences {
  /** With no filter set: "No items yet. A Manager adds them." */
  readonly noRecords: string;
  /** With any filter set: "No items match these filters." */
  readonly noMatches: string;
}

/** The props of {@link PagedList}. */
export interface PagedListProps<Row> {
  /** The API's page (design 2.5): its rows, page number, page size and the total count. */
  readonly page: Page<Row>;
  /** The table's caption before the count, for example "Stock"; the caption is "Stock, 4 items". */
  readonly captionLead: string;
  readonly nouns: ListNouns;
  readonly columns: readonly DataTableColumn<Row>[];
  readonly rowKey: (row: Row) => string | number;
  /** Design 12.6: true when each row's lead cell is a link to its record (see DataTable). */
  readonly rowsAreLinks?: boolean;
  readonly empty: EmptySentences;
  /** Whether any filter is set, which picks the empty sentence (`anyFilterSet` of ./useListAddress.ts). */
  readonly anyFilterSet: boolean;
  /** The address of a page of this list with the same filters (`pageAddress` of ./useListAddress.ts). */
  readonly pageAddress: (page: number) => string;
}

/**
 * Draws the page as design 12.6 lists it:
 *
 * - Records on this page: the count line, the table and the pager.
 * - No records at all (`totalCount` 0): the screen's sentence instead of an empty table (design 17.5), "no records yet"
 *   with no filter set and "match these filters" with any. There is no count line: the sentence says it.
 * - Records, but none on this page (a page number past the end, typed into the address): the count line, then "This
 *   page is past the end of the list." and "Go to page 1".
 */
export function PagedList<Row>({
  page,
  captionLead,
  nouns,
  columns,
  rowKey,
  rowsAreLinks,
  empty,
  anyFilterSet,
  pageAddress,
}: PagedListProps<Row>) {
  if (page.totalCount === 0) {
    // AC-38.5 on Stock; design 18.4 for every list.
    return <p className="lead-text">{anyFilterSet ? empty.noMatches : empty.noRecords}</p>;
  }
  if (page.items.length === 0) {
    return (
      <>
        <CountLine totalCount={page.totalCount} nouns={nouns} />
        <p className="lead-text">{pastTheEndText}</p>
        <p>
          <Link to={pageAddress(1)}>{goToPageOneText}</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <CountLine totalCount={page.totalCount} nouns={nouns} />
      <DataTable
        caption={`${captionLead}, ${countText(page.totalCount, nouns)}`}
        columns={columns}
        rows={page.items}
        rowKey={rowKey}
        rowsAreLinks={rowsAreLinks}
      />
      <Pager page={page.page} pageCount={pageCountOf(page.totalCount, page.pageSize)} pageAddress={pageAddress} />
    </>
  );
}
