import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import type { Page } from '../api/paging';
import { countText } from './CountLine';
import { FilterBar, SelectFilter } from './FilterBar';
import { PagedList } from './PagedList';
import { pageCountOf, pageOfText, Pager } from './Pager';
import { useFilterDraft, useListAddress, type FilterReaders } from './useListAddress';

// Unit and component tests of the list pieces around the table (F-6, design 12.1, 12.6, 18.1, 18.4; AC-36.3;
// decision #201). The Stock screen's own tests (src/screens/stock/StockScreen.test.tsx) prove them again in place.

// Each test draws on a fresh page.
afterEach(cleanup);

const nouns = { singular: 'production order', plural: 'production orders' };

describe('F-6, design 12.6: the count line', () => {
  // Design 12.6: "132 production orders", singular "1 production order"; comma thousands as F-7.
  it.each([
    [0, '0 production orders'],
    [1, '1 production order'],
    [2, '2 production orders'],
    [132, '132 production orders'],
    [1250, '1,250 production orders'],
  ])('%d is "%s"', (count, text) => {
    expect(countText(count, nouns)).toBe(text);
  });
});

describe('F-6, design 12.6: the pager', () => {
  // F-6: the number of pages from totalCount and the page size; an empty list has one page.
  it.each([
    [0, 50, 1],
    [1, 50, 1],
    [50, 50, 1],
    [51, 50, 2],
    [132, 50, 3],
  ])('%d records at %d a page are %d pages', (total, size, pages) => {
    expect(pageCountOf(total, size)).toBe(pages);
  });

  // Design 12.6 item 5: the pager's line.
  it('says "Page 2 of 3"', () => {
    expect(pageOfText(2, 3)).toBe('Page 2 of 3');
  });

  function drawPager(page: number, pageCount: number) {
    return render(
      <MemoryRouter>
        <Pager page={page} pageCount={pageCount} pageAddress={(n) => (n === 1 ? '/stock' : `/stock?page=${n}`)} />
      </MemoryRouter>,
    );
  }

  // F-6, design 12.6: Previous and Next each hidden when there is no such page.
  it.each([
    [1, 3, 'Page 1 of 3', [['Next page', '/stock?page=2']]],
    [2, 3, 'Page 2 of 3', [['Previous page', '/stock'], ['Next page', '/stock?page=3']]],
    [3, 3, 'Page 3 of 3', [['Previous page', '/stock?page=2']]],
  ] as const)('on page %d of %d', (page, pageCount, line, links) => {
    drawPager(page, pageCount);

    expect(screen.getByText(line)).toBeTruthy();
    expect(screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual(links);
  });

  // Design 12.6: "The pager is hidden when there is one page"; past the end the list says so instead.
  it.each([
    [1, 1],
    [4, 3],
  ])('is hidden on page %d of %d', (page, pageCount) => {
    const { container } = drawPager(page, pageCount);

    expect(container.textContent).toBe('');
  });
});

/** A page of the API's envelope (design 2.5) with `count` rows numbered from `first`. */
function pageOf(page: number, totalCount: number, count: number, first = 1): Page<{ readonly id: number }> {
  return { items: Array.from({ length: count }, (_, index) => ({ id: first + index })), page, pageSize: 50, totalCount };
}

function drawList(page: Page<{ readonly id: number }>, anyFilterSet: boolean) {
  return render(
    <MemoryRouter>
      <PagedList
        page={page}
        captionLead="Production orders"
        nouns={nouns}
        columns={[{ key: 'order', header: 'Order', lead: true, cell: (row) => `Order #${row.id}` }]}
        rowKey={(row) => row.id}
        empty={{ noRecords: 'No production orders yet.', noMatches: 'No production orders match these filters.' }}
        anyFilterSet={anyFilterSet}
        pageAddress={(n) => (n === 1 ? '/production-orders?status=Created' : `/production-orders?status=Created&page=${n}`)}
      />
    </MemoryRouter>,
  );
}

describe('F-6, design 12.6 and 18.4: an empty list and a page past the end', () => {
  // Design 12.6: "with no filter set, the screen's 'no records yet' sentence", and no empty table (design 17.5).
  it('says "no records yet" with no filter set', () => {
    drawList(pageOf(1, 0, 0), false);

    expect(screen.getByText('No production orders yet.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/^0 production orders$/)).toBeNull();
  });

  // Design 12.6: "with any filter set, the screen's 'match these filters' sentence".
  it('says "match these filters" with a filter set', () => {
    drawList(pageOf(1, 0, 0), true);

    expect(screen.getByText('No production orders match these filters.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  // Design 12.6, 18.1: a page number past the end shows the sentence and "Go to page 1", which keeps the filters.
  it('says the page is past the end, with a link to page 1', () => {
    drawList(pageOf(9, 132, 0), true);

    expect(screen.getByText('This page is past the end of the list.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to page 1' }).getAttribute('href')).toBe('/production-orders?status=Created');
    expect(screen.getByText('132 production orders')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/^Page /)).toBeNull();
  });

  // F-6: a page with rows shows the count, the table (caption with the count) and the pager.
  it('shows the count, the table and the pager for a page with rows', () => {
    drawList(pageOf(2, 132, 50, 51), false);

    expect(screen.getByText('132 production orders')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Production orders, 132 production orders' })).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(51);
    expect(screen.getByText('Page 2 of 3')).toBeTruthy();
  });
});

type ColourFilters = { readonly colour: 'Red' | 'Blue' | undefined };

const colourReaders: FilterReaders<ColourFilters> = {
  colour: (text) => (text === 'Red' || text === 'Blue' ? text : undefined),
};

/** A test list screen with one filter: shows the address, the filters read and the page. */
function ColourList() {
  const list = useListAddress(colourReaders);
  const [draft, setDraft] = useFilterDraft(list.filters);
  const location = useLocation();
  return (
    <>
      <p>Address: {`${location.pathname}${location.search}`}</p>
      <p>Applied: {list.filters.colour ?? 'none'}</p>
      <p>Page: {list.page}</p>
      <p>Page 3 address: {list.pageAddress(3)}</p>
      <FilterBar onApply={() => list.applyFilters(draft)}>
        <SelectFilter
          label="Colour"
          name="colour"
          options={[
            { value: '', label: 'All colours' },
            { value: 'Red', label: 'Red' },
            { value: 'Blue', label: 'Blue' },
          ]}
          value={draft.colour ?? ''}
          onChange={(value) => setDraft('colour', colourReaders.colour(value))}
        />
      </FilterBar>
    </>
  );
}

function drawColourList(address: string) {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <ColourList />
    </MemoryRouter>,
  );
}

describe('design 12.1 and 12.6: filters and page in the address', () => {
  // Design 12.1: "The front end reads only the values it knows ... any other value, or a malformed one, is treated as
  // not set"; architecture 16: a page that is not a whole number from 1 is page 1.
  it.each([
    ['/list?colour=Red&page=2', 'Red', 2],
    ['/list?colour=red&page=0', 'none', 1],
    ['/list?colour=Green&page=abc', 'none', 1],
    ['/list', 'none', 1],
  ])('%s reads colour %s on page %d', (address, colour, page) => {
    drawColourList(address);

    expect(screen.getByText(`Applied: ${colour}`)).toBeTruthy();
    expect(screen.getByText(`Page: ${page}`)).toBeTruthy();
  });

  // F-6: another page's address keeps the filters the list knows and drops anything else.
  it('builds a page address with the known filters only', () => {
    drawColourList('/list?colour=Blue&size=9');

    expect(screen.getByText('Page 3 address: /list?colour=Blue&page=3')).toBeTruthy();
  });

  // Decision #201: choosing in the drop-down changes nothing until Apply filters; applying shows page 1 (F-6).
  it('applies the filter only with the button, and from page 1', async () => {
    const user = userEvent.setup();
    drawColourList('/list?page=4');

    await user.selectOptions(screen.getByLabelText('Colour'), 'Red');
    expect(screen.getByText('Address: /list?page=4')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(screen.getByText('Address: /list?colour=Red')).toBeTruthy();
    expect(screen.getByText('Page: 1')).toBeTruthy();
  });

  // Design 12.6: "(or Enter in a field)": Enter in the closed drop-down applies too.
  it('applies with Enter in the drop-down', () => {
    drawColourList('/list');
    const select = screen.getByLabelText('Colour');

    fireEvent.change(select, { target: { value: 'Blue' } });
    fireEvent.keyDown(select, { key: 'Enter' });

    expect(screen.getByText('Address: /list?colour=Blue')).toBeTruthy();
  });

  // Design 19: the filter is a labelled native select, and the bar's button keeps focus after applying.
  it('keeps focus on Apply filters after applying', async () => {
    const user = userEvent.setup();
    drawColourList('/list');

    await user.selectOptions(screen.getByLabelText('Colour'), 'Red');
    const apply = screen.getByRole('button', { name: 'Apply filters' });
    await user.click(apply);

    expect(document.activeElement).toBe(apply);
  });
});
