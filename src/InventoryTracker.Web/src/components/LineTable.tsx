/**
 * `LineTable`: the frame, caption and column headings of a line form's table (design 16.8 to 16.10, 16.13, 16.22,
 * 16.29; 17.5, 19, 20.3, 20.6; architecture 18; decisions #233, #318, #323, #325). Send materials and Edit recipe use it
 * now; Complete order, Request extra material, Send a complementary order and New sales order (T-054, T-055, T-057,
 * T-062) are meant to.
 *
 * A line form is a table whose rows hold inputs: "Quantity to send" per material, or a picker and an amount per recipe
 * line. `DataTable` (./DataTable.tsx) draws lists, whose cells only show values; a line table differs in one way that
 * matters: each input is named by its column heading plus its row (design 19: "Quantity to send Cheese"), through
 * `aria-labelledby`, so a heading needs an id. The screen draws the rows, because what is in a row (an input, a picker,
 * a Remove button, its message) is the screen's.
 *
 * What it shares with `DataTable`, for the same reasons (see that file): explicit ARIA table roles, so the phone layout
 * (the stylesheet's `stack` class, one block per row) keeps the headings tied to the cells; and the scrolling frame, a
 * `region` named by the caption with `tabIndex={0}`, so a table wider than the screen can be scrolled by keyboard. A
 * picker's open list inside the frame is drawn over it, not cut off by it (src/styles/app.css, decision #323).
 *
 * **Rows the screen draws** follow the same pattern: `<tr role="row">`, and each cell `<td role="cell">` with
 * `data-label` set to its column's `header` (shown above the value on a phone; "" for a cell without a label), and the
 * classes `lead` (the row's name, bold, the block's heading on a phone), `n` (numbers) or `wide` (full width on a
 * phone) as the cell needs.
 */
import { useId, type ReactNode } from 'react';

/** One column of a {@link LineTable}. */
export interface LineTableColumn {
  /** Tells the headings apart for React; unique among the columns. */
  readonly key: string;
  /** The heading, design 16's words exactly ("Quantity to send"); also the phone label the row's cells repeat. */
  readonly header: string;
  /**
   * The heading's id, for a column whose inputs are named by it (design 19): the input's `aria-labelledby` lists it
   * first, then the row's name. Unique on the page.
   */
  readonly id?: string;
  /** Design 17.5: numbers are right-aligned, so their heading is too (the stylesheet's `n`). */
  readonly numeric?: boolean;
  /** Design 12.9, 20.3: the picker column, which takes every pixel the other columns leave, at least 280 px. */
  readonly picker?: boolean;
  /** A heading that is read but not shown, for a column whose buttons name themselves ("Remove line 1"). */
  readonly hiddenHeader?: boolean;
}

/** The props of {@link LineTable}. */
export interface LineTableProps {
  /** Design 17.5: the caption (visually hidden: the screen's title already says it), which also names the frame. */
  readonly caption: string;
  readonly columns: readonly LineTableColumn[];
  /** The rows, one `<tr role="row">` per line, drawn by the screen (see the top of this file). */
  readonly children: ReactNode;
}

/** Draws a line form's table: the frame, the caption, the headings, then the screen's rows. */
export function LineTable({ caption, columns, children }: LineTableProps) {
  // useId gives an id that is unique on the page and the same on every draw, so the frame can point at its caption.
  const captionId = useId();
  return (
    <div className="table-wrap" role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className="stack" role="table">
        <caption id={captionId} className="vh">
          {caption}
        </caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((column) => (
              <th key={column.key} scope="col" role="columnheader" id={column.id} className={headingClass(column)}>
                {column.hiddenHeader ? <span className="vh">{column.header}</span> : column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">{children}</tbody>
      </table>
    </div>
  );
}

/** The stylesheet's classes for a heading: `col-pick` for the picker column, `n` for numbers. */
function headingClass(column: LineTableColumn): string | undefined {
  if (column.picker) {
    return 'col-pick';
  }
  return column.numeric ? 'n' : undefined;
}
