/**
 * `Pager`: moving between the pages of a list (design 12.6 item 5, 17.5, 20.2; F-6).
 */
import { Link } from 'react-router';
import { formatDecimal } from '../format/numbers';

/** Design 18.2, 12.6: the pager's control to the page before; left out on page 1. */
export const previousPageText = 'Previous page';

/** Design 18.2, 12.6: the pager's control to the page after; left out on the last page. */
export const nextPageText = 'Next page';

/** Design 12.6: "Page 2 of 3". */
export function pageOfText(page: number, pageCount: number): string {
  return `Page ${formatDecimal(page, 0)} of ${formatDecimal(pageCount, 0)}`;
}

/**
 * F-6: how many pages a list has, from the API's envelope: 132 records at 50 a page are 3 pages. This counts pages,
 * not stock, so it is not a business figure (PRD row 70 is about quantities). An empty list has one (empty) page.
 */
export function pageCountOf(totalCount: number, pageSize: number): number {
  if (totalCount <= 0 || pageSize <= 0) {
    return 1;
  }
  return Math.ceil(totalCount / pageSize);
}

/** The props of {@link Pager}. */
export interface PagerProps {
  /** The page shown, from 1. */
  readonly page: number;
  /** How many pages the list has ({@link pageCountOf}). */
  readonly pageCount: number;
  /** The address of a page of this list, with the same filters (`pageAddress` of ./useListAddress.ts). */
  readonly pageAddress: (page: number) => string;
}

/**
 * F-6, design 12.6: "Page 2 of 3", then "Previous page" and "Next page", each left out when there is no such page; the
 * whole pager is left out when the list has one page (or the page is past the end, which the list says instead).
 *
 * The two controls look like secondary buttons (design 17.5) but are links, because each opens another address: the
 * page number is in the query string, so Back returns to the page before, and a page can be opened in a new tab.
 */
export function Pager({ page, pageCount, pageAddress }: PagerProps) {
  if (pageCount <= 1 || page > pageCount) {
    return null;
  }
  return (
    <div className="pager">
      <p>{pageOfText(page, pageCount)}</p>
      {page > 1 ? (
        <Link className="btn btn--secondary" to={pageAddress(page - 1)}>
          {previousPageText}
        </Link>
      ) : null}
      {page < pageCount ? (
        <Link className="btn btn--secondary" to={pageAddress(page + 1)}>
          {nextPageText}
        </Link>
      ) : null}
    </div>
  );
}
