import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { LineTable, type LineTableColumn } from './LineTable';

// Component tests of the shared line table (T-053 review, decision #325; design 17.5, 19, 20.3; architecture 18). The
// screens that use it (Send materials, Edit recipe) prove it with their own rows; these tests prove the frame and the
// headings the component itself draws, with one sample row as a screen draws it.
afterEach(cleanup);

/** A sample of four columns: Edit recipe's three (design 16.29: the picker column, the amount, and Remove with a hidden
 * heading), plus a numeric one. */
const columns: readonly LineTableColumn[] = [
  { key: 'material', header: 'Raw material', id: 'col-material', picker: true },
  { key: 'amount', header: 'Amount per Bag', id: 'col-amount' },
  { key: 'planned', header: 'Planned', numeric: true },
  { key: 'remove', header: 'Remove', hiddenHeader: true },
];

/** Draws the table with one row whose input is named by its column heading and the row's name, as design 19 asks. */
function drawSample() {
  render(
    <LineTable caption="Lines of the recipe" columns={columns}>
      <tr role="row">
        <td role="cell" data-label="Raw material">
          <span id="line-0-name">Line 1</span>
        </td>
        <td role="cell" data-label="Amount per Bag">
          <input aria-labelledby="col-amount line-0-name" />
        </td>
        <td role="cell" className="n" data-label="Planned">
          1,000 kg
        </td>
        <td role="cell" data-label="">
          <button type="button">Remove</button>
        </td>
      </tr>
    </LineTable>,
  );
}

describe('LineTable (design 17.5, 19, 20.3)', () => {
  // Design 19: "A scrolling table frame is a focusable region named after its table, so it can be scrolled by
  // keyboard"; design 17.5: every table has a caption (visually hidden where the heading above says it).
  it('draws a focusable frame named by the visually hidden caption', () => {
    drawSample();
    const frame = screen.getByRole('region', { name: 'Lines of the recipe' });
    expect(frame.getAttribute('tabindex')).toBe('0');
    expect(frame.className).toBe('table-wrap');
    const table = within(frame).getByRole('table', { name: 'Lines of the recipe' });
    expect(table.className).toBe('stack');
    expect(table.querySelector('caption')?.className).toBe('vh');
  });

  // Architecture 18: the explicit table roles keep the headings tied to the cells in the phone layout. Design 19: a
  // heading with an id names the inputs in its column, with the row ("Amount per Bag Line 1"). Design 12.9, 17.5: the
  // picker column takes the spare width (`col-pick`), numbers are right-aligned (`n`), and a heading can be read but
  // not shown (Remove, whose buttons name themselves).
  it('draws the column headings with their ids and classes, and the rows given', () => {
    drawSample();
    const headings = screen.getAllByRole('columnheader');
    expect(headings.map((heading) => heading.textContent)).toEqual(['Raw material', 'Amount per Bag', 'Planned', 'Remove']);
    expect(headings.map((heading) => heading.id)).toEqual(['col-material', 'col-amount', '', '']);
    expect(headings.map((heading) => heading.className)).toEqual(['col-pick', '', 'n', '']);
    expect(headings.map((heading) => heading.getAttribute('scope'))).toEqual(['col', 'col', 'col', 'col']);
    expect(headings[3]?.querySelector('span.vh')?.textContent).toBe('Remove');
    expect(screen.getAllByRole('rowgroup')).toHaveLength(2);
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByRole('textbox', { name: 'Amount per Bag Line 1' })).toBeTruthy();
  });
});
