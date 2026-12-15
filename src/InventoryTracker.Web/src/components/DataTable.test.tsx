import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
// "?raw" gives the stylesheet's text (vite.config.ts lets Vitest read CSS this way, decision #261 b). Read only.
import stylesheet from '../styles/app.css?raw';
import { DataTable, type DataTableColumn } from './DataTable';

// Component tests of the shared table (architecture 18 "Phone tables", decision #233, design 17.5 and 19; the
// phone-table follow-up). The simulated page applies no stylesheet, so the phone layout itself is checked in Edge;
// these tests check the markup the stylesheet and screen readers rely on.

// Each test draws on a fresh page.
afterEach(cleanup);

interface SampleRow {
  readonly id: number;
  readonly name: string;
  readonly amount: string;
  readonly note: string;
}

const columns: readonly DataTableColumn<SampleRow>[] = [
  { key: 'name', header: 'Item', lead: true, cell: (row) => row.name },
  { key: 'amount', header: 'Warehouse', numeric: true, cell: (row) => row.amount },
  { key: 'note', header: 'Message', wide: true, cell: (row) => row.note },
];

const rows: readonly SampleRow[] = [
  { id: 3, name: 'Cheese', amount: '1,200 kg', note: 'First' },
  { id: 7, name: 'Shredded cheese 1 kg bag', amount: '1,001 Bag', note: 'Second' },
];

function drawTable(rowsAreLinks = false) {
  return render(<DataTable caption="Stock, 2 items" columns={columns} rows={rows} rowKey={(row) => row.id} rowsAreLinks={rowsAreLinks} />);
}

describe('architecture 18, decision #233: the table keeps its roles at every width', () => {
  // T-043 criterion "the table's roles are present on every element": Chromium drops a table's built-in roles when the
  // phone layout changes its display, so each element states its role itself.
  it('puts an explicit role on the table and on every row group, row, heading and cell', () => {
    const { container } = drawTable();

    expect(container.querySelector('table')?.getAttribute('role')).toBe('table');
    const groups = Array.from(container.querySelectorAll('thead, tbody'));
    expect(groups).toHaveLength(2);
    expect(groups.every((group) => group.getAttribute('role') === 'rowgroup')).toBe(true);
    const tableRows = Array.from(container.querySelectorAll('tr'));
    expect(tableRows).toHaveLength(3);
    expect(tableRows.every((row) => row.getAttribute('role') === 'row')).toBe(true);
    const headings = Array.from(container.querySelectorAll('th'));
    expect(headings).toHaveLength(3);
    expect(headings.every((heading) => heading.getAttribute('role') === 'columnheader' && heading.getAttribute('scope') === 'col')).toBe(true);
    const cells = Array.from(container.querySelectorAll('td'));
    expect(cells).toHaveLength(6);
    expect(cells.every((cell) => cell.getAttribute('role') === 'cell')).toBe(true);
  });

  // Design 17.5, 19: every table has a caption (visually hidden here), and the scrolling frame is a focusable region
  // named after it, so a keyboard user can reach and scroll it.
  it('has a hidden caption that names a focusable scrolling region', () => {
    drawTable();

    const region = screen.getByRole('region', { name: 'Stock, 2 items' });
    expect(region.classList.contains('table-wrap')).toBe(true);
    expect(region.getAttribute('tabindex')).toBe('0');
    const caption = within(region).getByText('Stock, 2 items');
    expect(caption.tagName).toBe('CAPTION');
    expect(caption.classList.contains('vh')).toBe(true);
    expect(screen.getByRole('table', { name: 'Stock, 2 items' })).toBeTruthy();
  });

  // Design 20.2: the cells are tied to their headings, so a screen reader names each value by its column.
  it('ties each cell to its column heading', () => {
    drawTable();

    const headers = screen.getAllByRole('columnheader').map((heading) => heading.textContent);
    expect(headers).toEqual(['Item', 'Warehouse', 'Message']);
    const secondRow = screen.getAllByRole('row')[2];
    expect(within(secondRow!).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Shredded cheese 1 kg bag', '1,001 Bag', 'Second']);
  });
});

describe('architecture 18: the phone labels', () => {
  // Architecture 18, design 20.2: every cell's data-label is its column heading, so the label drawn above the value on
  // a phone is the heading's exact words.
  it('gives every cell its column heading as data-label', () => {
    const { container } = drawTable();

    for (const row of Array.from(container.querySelectorAll('tbody tr'))) {
      expect(Array.from(row.querySelectorAll('td')).map((cell) => cell.getAttribute('data-label'))).toEqual(['Item', 'Warehouse', 'Message']);
    }
  });

  // T-043 criterion "the phone label is spoken once (the CSS rule of architecture 18)": the label is generated with an
  // empty spoken alternative, `content: attr(data-label) / ""`, so a screen reader hears the heading once (from the
  // column heading), not twice.
  // (The rule is in src/styles/app.css; the delivery manager authorised T-043 to change it, decision #270.)
  it('generates the phone label with an empty spoken alternative', () => {
    expect(stylesheet).toMatch(/\.stack td::before \{ content: attr\(data-label\) \/ ""; /);
  });

  // The stylesheet the rule above is about: the label is drawn from data-label below 640 px, and not for the lead cell.
  it('draws the label from data-label in the phone layout, and none for the lead cell', () => {
    expect(stylesheet).toMatch(/\.stack td::before \{ content: attr\(data-label\)/);
    expect(stylesheet).toContain('.stack td.lead::before { content: none; }');
  });
});

describe('design 17.5 and 12.6: cell classes', () => {
  // Design 17.5: numbers right-aligned (class n) in the heading and the cells; the lead cell bold (class lead); a long
  // value full width on a phone (class wide, design 20.2).
  it('marks numeric, lead and wide cells', () => {
    const { container } = drawTable();

    expect(Array.from(container.querySelectorAll('th')).map((heading) => heading.className)).toEqual(['', 'n', '']);
    const firstRow = container.querySelector('tbody tr');
    expect(Array.from(firstRow?.querySelectorAll('td') ?? []).map((cell) => cell.className)).toEqual(['lead', 'n', 'wide']);
  });

  // Design 12.6: a list whose rows open their record marks the rows (class row), so the lead link covers the row.
  // Stock leaves it off (design 16.3: its rows are not links).
  it('marks the rows only when they are links', () => {
    const plain = drawTable();
    expect(Array.from(plain.container.querySelectorAll('tbody tr')).some((row) => row.classList.contains('row'))).toBe(false);
    plain.unmount();

    const linked = drawTable(true);
    expect(Array.from(linked.container.querySelectorAll('tbody tr')).every((row) => row.classList.contains('row'))).toBe(true);
  });
});

describe('decision #336: a heading that is read but not shown', () => {
  // Decision #336 (T-059), as LineTable's Remove column (mockup new-sales-order.html): a column whose controls name
  // themselves has its heading visually hidden but still read with each cell, and no phone label of its own. Columns
  // without the option are drawn as before.
  it('hides the heading from sight only, and gives its cells an empty phone label', () => {
    const withButton: readonly DataTableColumn<SampleRow>[] = [
      ...columns,
      { key: 'mark', header: 'Mark read', hiddenHeader: true, cell: (row) => <button type="button">{`Mark ${row.id}`}</button> },
    ];
    render(<DataTable caption="Stock, 2 items" columns={withButton} rows={rows} rowKey={(row) => row.id} />);

    const headings = screen.getAllByRole('columnheader');
    expect(headings.map((heading) => heading.textContent)).toEqual(['Item', 'Warehouse', 'Message', 'Mark read']);
    expect(headings[3]?.querySelector('span.vh')?.textContent).toBe('Mark read');
    // The other headings hold their words directly, as before.
    expect(headings.slice(0, 3).map((heading) => heading.querySelector('span'))).toEqual([null, null, null]);
    const firstRow = screen.getAllByRole('row')[1]!;
    expect(within(firstRow).getAllByRole('cell').map((cell) => cell.getAttribute('data-label'))).toEqual([
      'Item',
      'Warehouse',
      'Message',
      '',
    ]);
  });
});
