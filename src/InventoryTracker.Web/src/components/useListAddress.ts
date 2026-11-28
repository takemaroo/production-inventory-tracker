/**
 * `useListAddress`: a list's filters and page, kept in the screen's address (design 12.1, 12.6; architecture 17;
 * F-6; AC-36.3; decisions #199, #201).
 *
 * The filters and the page number live in the query string, under the API's own parameter names:
 * `/stock?itemType=RawMaterial&page=2`. So a filtered list has its own address, can be linked to (AC-42.4), and the
 * browser's Back and Forward bring back the filters and page that were shown. This hook:
 *
 * - reads the values the list knows from the address, treating anything else as not set (design 12.1);
 * - reads the page with `pageFromAddress` (a whole number from 1, otherwise 1; architecture 16);
 * - applies new filters by pushing a new address without `page`, so applying always shows page 1 (F-6);
 * - builds the address of another page for the pager, keeping the filters.
 *
 * **URLSearchParams** is the browser's reader and writer for a query string. `new URLSearchParams('?a=1&b=x%20y')`
 * reads it (`get('b')` is "x y", with the escapes undone), and `toString()` writes one back with every name and value
 * escaped, so a value can never break out and add a parameter of its own.
 */
import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { pageFromAddress } from '../api/paging';

/**
 * How a list reads each of its filters from the address: the API's parameter name, and a function that returns the
 * value when it is one the list knows, or undefined (not set) for anything else, a missing value included.
 */
export type FilterReaders<Filters> = { readonly [Name in keyof Filters]-?: (text: string | null) => Filters[Name] | undefined };

/** A list's filters: each one set to a value the API accepts, or undefined when it is not set. */
export type FilterValues = Readonly<Record<string, string | undefined>>;

/** What {@link useListAddress} returns. */
export interface ListAddress<Filters extends FilterValues> {
  /** The filters in the address, each one known to the list or undefined. */
  readonly filters: Filters;
  /** True when any filter is set: an empty list then says "No ... match these filters." (design 12.6). */
  readonly anyFilterSet: boolean;
  /** F-6: the page to show, from 1. */
  readonly page: number;
  /**
   * Design 12.6, decision #201: shows the list with these filters from page 1, as a new history entry (so Back returns
   * to the filters before). Nothing happens when the address would not change.
   */
  readonly applyFilters: (filters: Filters) => void;
  /** F-6: the address of a page of this list with the same filters; page 1 has no `page` value at all. */
  readonly pageAddress: (page: number) => string;
}

/**
 * Reads and writes a list's filters and page in the address. `readers` names each filter the list has, under the
 * API's parameter name, with its check; keep it a constant outside the component, so it is the same on every draw.
 */
export function useListAddress<Filters extends FilterValues>(readers: FilterReaders<Filters>): ListAddress<Filters> {
  // useLocation gives the address the router is showing; it changes on every navigation, Back and Forward included.
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  // useMemo works the values out again only when the query string changes, so `filters` stays the same object
  // between draws and a read that depends on it is not started again for nothing.
  const filters = useMemo(() => {
    const params = new URLSearchParams(search);
    const read: Record<string, string | undefined> = {};
    for (const name of Object.keys(readers)) {
      read[name] = readers[name as keyof Filters](params.get(name));
    }
    return read as Filters;
  }, [readers, search]);

  const page = pageFromAddress(new URLSearchParams(search).get('page'));
  const anyFilterSet = Object.values(filters).some((value) => value !== undefined);

  const addressWith = useCallback(
    (values: Filters, pageNumber: number) => {
      const params = new URLSearchParams();
      // Only the filters the list knows are written, and only when set: an unknown value in the old address is dropped.
      for (const name of Object.keys(readers)) {
        const value = values[name];
        if (value !== undefined && value !== '') {
          params.set(name, value);
        }
      }
      if (pageNumber > 1) {
        params.set('page', String(pageNumber));
      }
      const query = params.toString();
      return query === '' ? pathname : `${pathname}?${query}`;
    },
    [pathname, readers],
  );

  const applyFilters = useCallback(
    (values: Filters) => {
      const target = addressWith(values, 1);
      if (target !== `${pathname}${search}`) {
        navigate(target);
      }
    },
    [addressWith, navigate, pathname, search],
  );

  const pageAddress = useCallback((pageNumber: number) => addressWith(filters, pageNumber), [addressWith, filters]);

  return { filters, anyFilterSet, page, applyFilters, pageAddress };
}

/**
 * The filter values being chosen in a filter bar, before Apply filters is pressed (decision #201: nothing is requested
 * until then). They start as the address's values and go back to them whenever the address changes (Back, Forward, a
 * link), so the fields always show the filters of the list on screen once it has changed.
 *
 * Returns the values and a function to change one of them, for the fields' `onChange`.
 */
export function useFilterDraft<Filters extends FilterValues>(
  applied: Filters,
): readonly [Filters, <Name extends keyof Filters>(name: Name, value: Filters[Name]) => void] {
  const [draft, setDraft] = useState({ from: applied, values: applied });
  let values = draft.values;
  if (draft.from !== applied) {
    // The address changed: show its filters. Adjusting state while drawing, as in ./useApiRead.ts.
    values = applied;
    setDraft({ from: applied, values });
  }
  const change = useCallback(<Name extends keyof Filters>(name: Name, value: Filters[Name]) => {
    setDraft((previous) => ({ from: previous.from, values: { ...previous.values, [name]: value } }));
  }, []);
  return [values, change] as const;
}
