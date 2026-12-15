/**
 * `DataTable`: the one table every list uses (design 12.6, 17.5, 19, 20.2; architecture 18 "Phone tables"; decision
 * #233; the phone-table follow-up "stacked tables need ARIA table roles or a list rendering").
 *
 * One real `<table>` serves every width; the stylesheet changes how it looks (src/styles/app.css, class `stack`):
 *
 * - 1024 px and wider: a full table.
 * - 640 to 1023 px: the same table, scrolling sideways inside its own bordered frame when it is too wide (Stock's nine
 *   columns), never the page (F-15).
 * - Below 640 px: each row becomes a block, the lead cell first and full width, then label-above-value pairs. The
 *   labels are drawn by the stylesheet from each cell's `data-label`, so they always match the column headings.
 *
 * **Why every element carries an ARIA role.** A screen reader learns that something is a table, and which heading
 * belongs to which cell, from the browser's "accessibility tree", built from the elements' roles. HTML table elements
 * have those roles built in, but Chromium (Edge, Chrome) drops them from a table whose CSS `display` is changed, as
 * the phone layout does: the cells would then be read as loose text with no headings. ARIA ("Accessible Rich Internet
 * Applications") attributes state the role explicitly: `role="table"`, `rowgroup`, `row`, `columnheader` and `cell`.
 * An explicit role is kept whatever the CSS does, so the headings stay tied to their cells at every width.
 *
 * **The scrolling frame** is a `region` landmark named by the table's caption, with `tabIndex={0}`, so a keyboard user
 * can Tab to it and scroll it with the arrow keys (design 19). Every table has a caption (visually hidden: the heading
 * above already says what the table is, design 17.5).
 */
import { useId, type ReactNode } from 'react';

/** One column of a {@link DataTable}. `Row` is the type of one row, for example `StockRow`. */
export interface DataTableColumn<Row> {
  /** A name that is unique among the columns, used by React to tell the cells apart. */
  readonly key: string;
  /** The column heading, design 16's words exactly ("Production storage"). It is also the cell's phone label. */
  readonly header: string;
  /** Draws the cell. Every API string in it must go through SafeText, NameWithId or Quantity (design 12.8). */
  readonly cell: (row: Row) => ReactNode;
  /** Design 17.5: numbers are right-aligned, in tabular figures, on one line (the stylesheet's class `n`). */
  readonly numeric?: boolean;
  /**
   * Design 12.6, 20.2: the row's lead cell (the record link or the name), bold; on a phone it is the block's first line,
   * full width and without a label. Give it to the first column.
   */
  readonly lead?: boolean;
  /** Design 20.2: a long value (description, message) that takes the full width of the block on a phone. */
  readonly wide?: boolean;
  /**
   * A heading that is read but not shown, for a column whose controls name themselves ("Mark read: notification 41"),
   * as `LineTable`'s Remove column (decision #336; mockup new-sales-order.html). A screen reader still hears the
   * heading with each cell; on a phone the cell has no label of its own, as the mockup's Remove cell.
   */
  readonly hiddenHeader?: boolean;
}

/** The props of {@link DataTable}. */
export interface DataTableProps<Row> {
  /** Design 17.5: the table's caption, for example "Stock, 4 items"; it also names the scrolling frame. */
  readonly caption: string;
  readonly columns: readonly DataTableColumn<Row>[];
  /** One API page of rows, in the API's order (F-6). */
  readonly rows: readonly Row[];
  /** A value that tells the rows apart, for example the record's id; React keeps each row's element by it. */
  readonly rowKey: (row: Row) => string | number;
  /**
   * Design 12.6: true when the whole row opens its record. The lead cell then holds a link with the class `row-link`,
   * which the stylesheet stretches over the row, so the row can be clicked or tapped while that link stays the only Tab
   * stop. Stock leaves this off: its rows are not links (design 16.3).
   */
  readonly rowsAreLinks?: boolean;
}

/**
 * Draws one page of rows as the table of design 17.5, with the explicit roles, the phone labels and the scrolling
 * frame described at the top of this file. An empty list is not drawn as an empty table: the list shows its sentence
 * instead (design 17.5, ./PagedList.tsx).
 */
export function DataTable<Row>({ caption, columns, rows, rowKey, rowsAreLinks = false }: DataTableProps<Row>) {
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
              <th key={column.key} scope="col" role="columnheader" className={column.numeric ? 'n' : undefined}>
                {column.hiddenHeader ? <span className="vh">{column.header}</span> : column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr key={rowKey(row)} role="row" className={rowsAreLinks ? 'row' : undefined}>
              {columns.map((column) => (
                // Architecture 18: `data-label` holds the heading, which the stylesheet shows above the value on a
                // phone. The lead cell's label is not drawn (it is the block's heading), but it is set like every other
                // cell's, so the rule "every cell has its label" has one exception only: a hidden heading's column, whose
                // label would repeat the controls' own words (decision #336), has an empty one.
                <td
                  key={column.key}
                  role="cell"
                  className={cellClass(column)}
                  data-label={column.hiddenHeader ? '' : column.header}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The stylesheet's classes for a cell: `lead`, `n` (numbers) and `wide`, as the column asks. */
function cellClass(column: DataTableColumn<never>): string | undefined {
  const classes = [column.lead ? 'lead' : null, column.numeric ? 'n' : null, column.wide ? 'wide' : null].filter(
    (name): name is string => name !== null,
  );
  return classes.length === 0 ? undefined : classes.join(' ');
}
