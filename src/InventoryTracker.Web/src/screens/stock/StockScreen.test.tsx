import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { StockRow } from '../../api/stock';
import type { Role } from '../../session/session';
import { answer, currentAddress, expectedTitle, openAt, signInAs, stubApiForEachTest } from '../../app/testSupport';

// Component tests of the Stock screen (US-38: AC-38.1 to AC-38.5; AC-36.5; F-6, F-14; design 16.3, 12.6, 12.11). The
// whole front end is drawn (router, frame, session) at /stock; the API is a stubbed fetch, never a real network.
const stubs = stubApiForEachTest();

afterEach(() => {
  vi.useRealTimers();
});

const ellipsis = String.fromCodePoint(0x2026);

/** AC-38.3, design 5.5: Cheese, a raw material committed to order #12. */
const cheese: StockRow = {
  itemId: 3,
  itemName: 'Cheese',
  itemType: 'RawMaterial',
  unit: 'kg',
  warehouse: 1200,
  productionStorage: 1020,
  openDemand: 120,
  committedToOrder: 1020,
  committedOrderNumber: 12,
  pendingReturns: 0,
  freeLeftover: 0,
};

/** AC-38.3, AC-28.4, design 5.5: Shredded cheese 1 kg bag, a finished product. */
const shreddedCheese: StockRow = {
  itemId: 7,
  itemName: 'Shredded cheese 1 kg bag',
  itemType: 'FinishedProduct',
  unit: 'Bag',
  warehouse: 1001,
  productionStorage: 0,
  openDemand: 1200,
  committedToOrder: null,
  committedOrderNumber: null,
  pendingReturns: null,
  freeLeftover: null,
};

/** Design 16.3 mockup: a raw material with decimals, not used by any order in production. */
const potatoStarch: StockRow = {
  itemId: 4,
  itemName: 'Potato starch',
  itemType: 'RawMaterial',
  unit: 'kg',
  warehouse: 485,
  productionStorage: '15.300',
  openDemand: 0,
  committedToOrder: 0,
  committedOrderNumber: null,
  pendingReturns: '2.500',
  freeLeftover: '0.000',
};

/** A raw material numbered `id`, for long lists. */
function material(id: number): StockRow {
  return { ...potatoStarch, itemId: id, itemName: `Material ${id}` };
}

/** The API's page envelope (design 2.5). */
function page(items: readonly StockRow[], options: { page?: number; totalCount?: number } = {}) {
  return { items, page: options.page ?? 1, pageSize: 50, totalCount: options.totalCount ?? items.length };
}

/** The stock requests sent after the sign-in, as addresses. */
function stockRequests(): string[] {
  return stubs.fetchStub.mock.calls.map(([input]) => String(input)).filter((address) => address.startsWith('/api/v1/stock'));
}

/** Answers every stock request with the body `respond` gives for its query. */
function answerStock(respond: (query: URLSearchParams) => unknown) {
  stubs.fetchStub.mockImplementation(async (input) => {
    const address = new URL(String(input), 'http://localhost');
    return answer(200, respond(address.searchParams));
  });
}

/** Signs in with these roles and opens an address, the stock requests answered by `respond`. */
async function openStock(roles: readonly Role[], respond: (query: URLSearchParams) => unknown, address = '/stock') {
  await signInAs(stubs, roles);
  answerStock(respond);
  openAt(address);
  await screen.findByRole('heading', { level: 1, name: 'Stock' });
}

/** The table's body rows. */
function bodyRows(): HTMLElement[] {
  return screen.getAllByRole('row').slice(1);
}

/**
 * What a cell shows to the eye: its text without the parts hidden from view (the "none" a screen reader hears in
 * place of "-", design 12.7).
 */
function visibleText(cell: HTMLElement): string {
  const copy = cell.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.vh').forEach((hidden) => hidden.remove());
  return copy.textContent ?? '';
}

/** The visible text of every cell of the row whose lead cell starts with `name`. */
function rowTexts(name: string): string[] {
  const row = bodyRows().find((candidate) => within(candidate).getAllByRole('cell')[0]?.textContent?.startsWith(name));
  if (row === undefined) {
    throw new Error(`No row for ${name}.`);
  }
  return within(row).getAllByRole('cell').map(visibleText);
}

const columnHeadings = ['Item', 'Type', 'Unit', 'Warehouse', 'Production storage', 'Open demand', 'Committed', 'Pending returns', 'Free leftover'];

describe('design 16.3: the screen', () => {
  // Design 16.3, 12.2: the title, its sub-line, Refresh and the document title.
  it('shows the title, the sub-line and Refresh', async () => {
    await openStock(['Manager'], () => page([cheese]));

    expect(screen.getByText('Warehouse and production storage now, with what open sales orders ask for.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe(expectedTitle('Stock')));
  });

  // Design 16.3: "Calls: GET /stock?itemType=...&page=...&pageSize=50"; F-6: 50 rows a page.
  it('asks for page 1 of 50 rows with no filter', async () => {
    await openStock(['Manager'], () => page([cheese]));
    await screen.findByRole('table');

    // A Set, because StrictMode (as in src/main.tsx) runs each effect twice while testing, so the one read may be sent
    // twice; what matters is which address was asked for.
    expect(new Set(stockRequests())).toEqual(new Set(['/api/v1/stock?page=1&pageSize=50']));
  });
});

describe('AC-38.1: the columns and "-" for finished products', () => {
  // AC-38.1, design 16.3: the nine columns in order, numbers right-aligned.
  it('has the nine columns of design 16.3', async () => {
    await openStock(['Manager'], () => page([cheese, shreddedCheese]));
    await screen.findByRole('table');

    expect(screen.getAllByRole('columnheader').map((heading) => heading.textContent)).toEqual(columnHeadings);
    const numeric = screen.getAllByRole('columnheader').map((heading) => heading.classList.contains('n'));
    expect(numeric).toEqual([false, false, false, true, true, true, true, true, true]);
  });

  // AC-38.1, design 12.7: a finished product's Committed, Pending returns and Free leftover are "-", read as "none".
  it('shows "-" (spoken "none") for the three raw-material cells of a finished product', async () => {
    await openStock(['Manager'], () => page([shreddedCheese]));
    await screen.findByRole('table');

    const cells = within(bodyRows()[0]!).getAllByRole('cell').slice(6);
    for (const cell of cells) {
      expect(visibleText(cell)).toBe('-');
      expect(cell.querySelector('[aria-hidden="true"]')?.textContent).toBe('-');
      expect(cell.querySelector('.vh')?.textContent).toBe('none');
    }
  });

  // AC-38.1, design 16.3: zero is "0 kg", never blank; with no order in production, Committed is "0 kg" with no link.
  // Decimals follow F-7 (trailing zeros removed).
  it('shows zero as "0 kg" and decimals as F-7 writes them', async () => {
    await openStock(['Manager'], () => page([potatoStarch]));
    await screen.findByRole('table');

    expect(rowTexts('Potato starch')).toEqual(['Potato starch (#4)', 'Raw material', 'kg', '485 kg', '15.3 kg', '0 kg', '0 kg', '2.5 kg', '0 kg']);
    expect(within(bodyRows()[0]!).queryByRole('link')).toBeNull();
  });

  // Design 12.7, 12.8: the Unit cell is safe text kept on one line (class num), so "Bag" never breaks as "Ba / g".
  it('keeps the unit on one line, as safe text', async () => {
    await openStock(['Manager'], () => page([shreddedCheese]));
    await screen.findByRole('table');

    const unitCell = within(bodyRows()[0]!).getAllByRole('cell')[2]!;
    expect(unitCell.querySelector('span.num > bdi.t')?.textContent).toBe('Bag');
  });
});

describe('AC-38.3: the worked example', () => {
  // AC-38.3, design 5.5: the figures exactly.
  it('shows Cheese and Shredded cheese 1 kg bag as the PRD writes them', async () => {
    await openStock(['Manager'], () => page([shreddedCheese, cheese]));
    await screen.findByRole('table');

    expect(rowTexts('Cheese')).toEqual([
      'Cheese (#3)',
      'Raw material',
      'kg',
      '1,200 kg',
      '1,020 kg',
      '120 kg',
      '1,020 kg (order #12)',
      '0 kg',
      '0 kg',
    ]);
    expect(rowTexts('Shredded cheese')).toEqual([
      'Shredded cheese 1 kg bag (#7)',
      'Finished product',
      'Bag',
      '1,001 Bag',
      '0 Bag',
      '1,200 Bag',
      '-',
      '-',
      '-',
    ]);
  });

  // F-6: the rows in the API's order.
  it('keeps the API order', async () => {
    await openStock(['Manager'], () => page([shreddedCheese, potatoStarch, cheese]));
    await screen.findByRole('table');

    expect(bodyRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual([
      'Shredded cheese 1 kg bag (#7)',
      'Potato starch (#4)',
      'Cheese (#3)',
    ]);
  });
});

describe('AC-38.4 and AC-36.5: every role, and the committed order', () => {
  // AC-38.4: every role sees the same columns. AC-36.5: "order #12" is a link for W, P and M, plain text for S.
  it.each<[Role, boolean]>([
    ['Warehouse', true],
    ['Production', true],
    ['Manager', true],
    ['Seller', false],
  ])('for %s, the columns are the same and order #12 is a link: %s', async (role, isLink) => {
    await openStock([role], () => page([cheese]));
    await screen.findByRole('table');

    expect(screen.getAllByRole('columnheader').map((heading) => heading.textContent)).toEqual(columnHeadings);
    expect(rowTexts('Cheese')[6]).toBe('1,020 kg (order #12)');
    const link = within(bodyRows()[0]!).queryByRole('link', { name: 'order #12' });
    expect(link !== null).toBe(isLink);
    if (link !== null) {
      expect(link.getAttribute('href')).toBe('/production-orders/12');
    }
  });

  // Design 16.3: rows are not links; the item name is plain text.
  it('does not make the item name a link', async () => {
    await openStock(['Manager'], () => page([shreddedCheese]));
    await screen.findByRole('table');

    expect(within(bodyRows()[0]!).queryByRole('link')).toBeNull();
  });
});

describe('AC-38.2 and F-6: the type filter and paging', () => {
  // AC-38.2, decision #201: choosing a type sends nothing; Apply filters sends itemType and shows page 1.
  it('applies the type filter with the button', async () => {
    const user = userEvent.setup();
    await openStock(['Warehouse'], (query) => page(query.get('itemType') === 'RawMaterial' ? [cheese] : [shreddedCheese, cheese]));
    await screen.findByRole('table');
    const before = stockRequests().length;

    await user.selectOptions(screen.getByLabelText('Type'), 'Raw materials');
    expect(stockRequests()).toHaveLength(before);

    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    expect(currentAddress()).toBe('/stock?itemType=RawMaterial');
    await waitFor(() => expect(bodyRows()).toHaveLength(1));
    expect(stockRequests().at(-1)).toBe('/api/v1/stock?itemType=RawMaterial&page=1&pageSize=50');
    expect(screen.getByText('1 item')).toBeTruthy();
  });

  // Design 16.3: the three choices, and "Finished products" sends FinishedProduct.
  it('offers All items, Raw materials and Finished products', async () => {
    const user = userEvent.setup();
    await openStock(['Seller'], () => page([shreddedCheese]));

    const select = screen.getByLabelText('Type');
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['All items', 'Raw materials', 'Finished products']);
    await user.selectOptions(select, 'Finished products');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(stockRequests().at(-1)).toBe('/api/v1/stock?itemType=FinishedProduct&page=1&pageSize=50'));
  });

  // F-6: 50 rows, the total count, "Page 1 of 3" with only Next, and Next keeps the filter.
  it('shows 50 rows, the total count and the pager', async () => {
    await openStock(['Manager'], (query) => {
      const number = Number(query.get('page'));
      return page(
        Array.from({ length: number === 3 ? 20 : 50 }, (_, index) => material((number - 1) * 50 + index + 1)),
        { page: number, totalCount: 120 },
      );
    }, '/stock?itemType=RawMaterial');
    await screen.findByRole('table');

    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByText('120 items')).toBeTruthy();
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Previous page' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/stock?itemType=RawMaterial&page=2');
  });

  // F-6: the pager on the middle and last pages; the page number in the address is sent to the API.
  it('moves to the next page, keeping the filter', async () => {
    const user = userEvent.setup();
    await openStock(['Manager'], (query) => {
      const number = Number(query.get('page'));
      return page(
        Array.from({ length: number === 3 ? 20 : 50 }, (_, index) => material((number - 1) * 50 + index + 1)),
        { page: number, totalCount: 120 },
      );
    }, '/stock?itemType=RawMaterial&page=2');
    await screen.findByText('Page 2 of 3');
    expect(screen.getByRole('link', { name: 'Previous page' }).getAttribute('href')).toBe('/stock?itemType=RawMaterial');

    await user.click(screen.getByRole('link', { name: 'Next page' }));

    expect(currentAddress()).toBe('/stock?itemType=RawMaterial&page=3');
    expect(await screen.findByText('Page 3 of 3')).toBeTruthy();
    expect(bodyRows()).toHaveLength(20);
    expect(screen.queryByRole('link', { name: 'Next page' })).toBeNull();
    expect(stockRequests().at(-1)).toBe('/api/v1/stock?itemType=RawMaterial&page=3&pageSize=50');
  });

  // F-6, design 12.6: "The pager is hidden when there is one page."
  it('hides the pager when there is one page', async () => {
    await openStock(['Manager'], () => page(Array.from({ length: 50 }, (_, index) => material(index + 1)), { totalCount: 50 }));
    await screen.findByRole('table');

    expect(screen.getByText('50 items')).toBeTruthy();
    expect(screen.queryByText(/^Page /)).toBeNull();
    expect(screen.queryByRole('link', { name: /page/ })).toBeNull();
  });

  // F-6: "Changing a filter shows page 1."
  it('shows page 1 when the filter changes on page 2', async () => {
    const user = userEvent.setup();
    await openStock(['Manager'], (query) => page([material(Number(query.get('page')))], { page: Number(query.get('page')), totalCount: 120 }), '/stock?page=2');
    await screen.findByText('Page 2 of 3');

    await user.selectOptions(screen.getByLabelText('Type'), 'Raw materials');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    expect(currentAddress()).toBe('/stock?itemType=RawMaterial');
    expect(await screen.findByText('Page 1 of 3')).toBeTruthy();
    expect(stockRequests().at(-1)).toBe('/api/v1/stock?itemType=RawMaterial&page=1&pageSize=50');
  });

  // Design 12.1: a value the list does not know counts as not set: "All items", and no itemType sent.
  it('ignores an unknown type in the address', async () => {
    await openStock(['Manager'], () => page([cheese]), '/stock?itemType=rawmaterial&page=x');
    await screen.findByRole('table');

    expect((screen.getByLabelText('Type') as HTMLSelectElement).value).toBe('');
    // A Set: StrictMode may send the one read twice (see "asks for page 1 of 50 rows with no filter").
    expect(new Set(stockRequests())).toEqual(new Set(['/api/v1/stock?page=1&pageSize=50']));
  });

  // AC-36.3: Back restores the filter that was shown before, in the list and in the field.
  it('restores the filter on Back', async () => {
    const user = userEvent.setup();
    await openStock(['Manager'], (query) => page(query.get('itemType') === 'FinishedProduct' ? [shreddedCheese] : [shreddedCheese, cheese]));
    await screen.findByRole('table');
    await user.selectOptions(screen.getByLabelText('Type'), 'Finished products');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(bodyRows()).toHaveLength(1));

    act(() => window.history.back());

    await waitFor(() => expect(currentAddress()).toBe('/stock'));
    await waitFor(() => expect(bodyRows()).toHaveLength(2));
    expect((screen.getByLabelText('Type') as HTMLSelectElement).value).toBe('');
  });
});

describe('AC-38.5 and design 12.6: empty lists and a page past the end', () => {
  // AC-38.5: "With no items, the screen says 'No items yet. A Manager adds them.'" No table, no count line.
  it('says "No items yet. A Manager adds them."', async () => {
    await openStock(['Seller'], () => page([]));

    expect(await screen.findByText('No items yet. A Manager adds them.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('0 items')).toBeNull();
  });

  // Design 16.3, 18.4: with a filter set, "No items match these filters."
  it('says "No items match these filters." with a filter', async () => {
    await openStock(['Manager'], () => page([]), '/stock?itemType=FinishedProduct');

    expect(await screen.findByText('No items match these filters.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  // Design 12.6, 18.1: a page number past the end, typed into the address.
  it('says the page is past the end, with a link to page 1', async () => {
    await openStock(['Manager'], (query) => page([], { page: Number(query.get('page')), totalCount: 4 }), '/stock?itemType=RawMaterial&page=9');

    expect(await screen.findByText('This page is past the end of the list.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to page 1' }).getAttribute('href')).toBe('/stock?itemType=RawMaterial');
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('F-14 and design 12.6: Refresh', () => {
  // F-14: the screen shows the data as it was when it opened; nothing reloads by itself, however long it stays open.
  it('reads once when the screen opens, and not again by itself', async () => {
    await openStock(['Manager'], () => page([cheese]));
    await screen.findByRole('table');
    const opened = stockRequests().length;

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    act(() => vi.advanceTimersByTime(10 * 60 * 1000));

    expect(stockRequests()).toHaveLength(opened);
  });

  // F-14, design 12.6: Refresh reads again with the same filter and page; the old rows stay while it runs.
  it('reloads with the same filter and page, keeping the rows meanwhile', async () => {
    const user = userEvent.setup();
    await openStock(['Manager'], () => page([cheese], { page: 2, totalCount: 60 }), '/stock?itemType=RawMaterial&page=2');
    await screen.findByRole('table');
    const opened = stockRequests().length;
    let release: () => void = () => undefined;
    stubs.fetchStub.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(answer(200, page([{ ...cheese, warehouse: 1300 }], { page: 2, totalCount: 60 })));
        }),
    );

    const refresh = screen.getByRole('button', { name: 'Refresh' });
    await user.click(refresh);

    expect(stockRequests()).toHaveLength(opened + 1);
    expect(stockRequests().at(-1)).toBe('/api/v1/stock?itemType=RawMaterial&page=2&pageSize=50');
    expect(rowTexts('Cheese')[3]).toBe('1,200 kg');
    expect(refresh.getAttribute('aria-disabled')).toBe('true');

    await act(async () => release());
    await waitFor(() => expect(rowTexts('Cheese')[3]).toBe('1,300 kg'));
    expect(currentAddress()).toBe('/stock?itemType=RawMaterial&page=2');
  });
});

describe('design 12.11: loading and load failure', () => {
  // Design 12.11, decision #210: "Loading items..." only once the first answer has taken 300 ms; the title at once.
  it('shows "Loading items..." after 300 ms', async () => {
    await signInAs(stubs, ['Manager']);
    stubs.fetchStub.mockImplementation(() => new Promise<Response>(() => undefined));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    openAt('/stock');

    expect(screen.getByRole('heading', { level: 1, name: 'Stock' })).toBeTruthy();
    act(() => vi.advanceTimersByTime(299));
    expect(screen.queryByText(`Loading items${ellipsis}`)).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText(`Loading items${ellipsis}`)).toBeTruthy();
  });

  // Design 12.11, F-1: the API's detail word for word, Try again, and no table; Try again reads again.
  it('shows the API message and Try again, then the rows', async () => {
    const user = userEvent.setup();
    await signInAs(stubs, ['Manager']);
    // Only Stock's own reads are counted: the frame's unread count read (AC-49.5, T-059) must not use up the two failing
    // answers meant for Stock's first read (sent twice by StrictMode).
    let calls = 0;
    stubs.fetchStub.mockImplementation(async (input) =>
      String(input).startsWith('/api/v1/stock') && calls++ < 2
        ? answer(500, { type: 'about:blank', title: 'Server error', status: 500, code: 'unexpected', detail: 'An unexpected error occurred.' })
        : answer(200, page([cheese])),
    );
    openAt('/stock');

    expect(await screen.findByText('An unexpected error occurred.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table')).toBeTruthy();
    expect(screen.queryByText('An unexpected error occurred.')).toBeNull();
  });

  // Decision #271: after a Try again that succeeds, the message area and its button are gone, and focus moves to the
  // main area (the skip link's target), so the next Tab continues in the content rather than at the top of the page.
  it('moves focus to the main area when Try again succeeds', async () => {
    const user = userEvent.setup();
    await signInAs(stubs, ['Manager']);
    // Only Stock's own reads are counted, as in the test above (the frame's count read is not Stock's).
    let calls = 0;
    stubs.fetchStub.mockImplementation(async (input) =>
      String(input).startsWith('/api/v1/stock') && calls++ < 2 ? answer(502, '') : answer(200, page([cheese])),
    );
    openAt('/stock');
    await screen.findByText('The API answered with status 502 and no message. Try again.');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await screen.findByRole('table');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')));
  });

  // F-2: no answer shows the design's sentence.
  it('shows the F-2 sentence when the API does not answer', async () => {
    await signInAs(stubs, ['Manager']);
    stubs.fetchStub.mockRejectedValue(new TypeError('Failed to fetch'));
    openAt('/stock');

    expect(await screen.findByText('Cannot reach the API. Check that it is running, then try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('US-37 on Stock: API text is shown as text', () => {
  // AC-37.1, AC-37.3, design 12.8: an HTML-looking name stays text; a direction character is shown as its marker.
  it('shows names and units as text with direction markers', async () => {
    const rlo = String.fromCodePoint(0x202e);
    await openStock(['Manager'], () =>
      page([{ ...cheese, itemName: '<img src=x onerror=alert(1)>' }, { ...shreddedCheese, itemName: `Milk${rlo}gnp.exe`, unit: `B${rlo}ag` }]),
    );
    await screen.findByRole('table');

    expect(rowTexts('<img')[0]).toBe('<img src=x onerror=alert(1)> (#3)');
    expect(document.querySelector('tbody img')).toBeNull();
    expect(rowTexts('Milk')[0]).toBe('Milk[U+202E]gnp.exe (#7)');
    expect(rowTexts('Milk')[2]).toBe('B[U+202E]ag');
    expect(rowTexts('Milk')[3]).toBe('1,001 B[U+202E]ag');
    expect(document.body.textContent?.includes(rlo)).toBe(false);
  });
});
