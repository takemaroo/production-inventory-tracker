/**
 * The ship dialog of a sales order (US-53: AC-53.1 to AC-53.3; US-55, the busy state on screen; F-1, F-3, F-5; design
 * 16.23, 12.4, 12.5, 18.6; decisions #214, #232, #338 g). The Sales order detail (./SalesOrderScreen.tsx) draws it
 * while its Ship dialog is open.
 *
 * Top to bottom: the title "Ship sales order #2 for Cafe Sur (#7)?"; the message area (a refusal); the body "Every line
 * ships in full from the Warehouse. This cannot be undone."; the line about stock that could not be read, when so; the
 * table Item, To ship, Warehouse now, one row per line; the optional "Shipment note"; then "Go back" and "Ship sales
 * order". Only that button sends (F-5): `POST /sales-orders/{number}/ship`, the note left out when it is blank.
 *
 * The dialog shows the Warehouse stock and nothing more: no comparison, no warning (design 16.23, PRD row 70). Whether
 * the stock covers every line is the API's to say when the order is shipped (AC-53.2).
 */
import { memo, useEffect, useState } from 'react';
import { shipSalesOrder, type SalesOrder, type SalesOrderLine } from '../../api/salesOrders';
import type { StockRow } from '../../api/stock';
import { readStockFor, stockLookupFailedText } from '../../api/stockLookup';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, type DialogControl } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { failureProblem } from '../../components/formChecks';
import { InfoMessage } from '../../components/MessageArea';
import { Quantity, SafeText } from '../../components/SafeText';
import { useSubmit } from '../../components/useSubmit';
import { NoValue } from '../../format/NoValue';
import { OrderCustomer } from './SalesOrdersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The texts this dialog owns (design 16.23, 18.6).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.23, 18.6: the confirm button, the action's name. */
export const shipConfirmText = 'Ship sales order';

/** AC-53.1, design 16.23, 18.6: the body, above the table. */
export const shipDialogText = 'Every line ships in full from the Warehouse. This cannot be undone.';

/** AC-53.1, design 16.23: the table's column headings, in order ("Shredded cheese 1 kg bag, 500 Bag, 401 Bag"). */
export const shipColumns = { item: 'Item', toShip: 'To ship', warehouse: 'Warehouse now' } as const;

/** AC-53.1, design 16.23: the note's label and hint. */
export const shipNoteLabel = 'Shipment note (optional)';
export const shipNoteHint = 'For example the delivery note number. Up to 500 characters.';

// The ellipsis "…" as one character (U+2026), built from its code point so no editor or tool can change it (as
// src/components/LoadState.tsx builds "Loading production orders…").
const ellipsis = String.fromCodePoint(0x2026);

/** Design 16.23: what the Warehouse now column says while the stock is being read. */
export const stockLoadingText = `Loading${ellipsis}`;

/** The table's caption (visually hidden; it also names the table's scrolling frame). Design 16.23 gives none. */
function shipTableCaption(number: number): string {
  return `Lines to ship on sales order #${number}`;
}

/** The dialog's one field, by the API's name (design 5.12), so a refusal's `errors.note` lands under it. */
type ShipField = 'note';
const shipFields: readonly ShipField[] = ['note'];

// ---------------------------------------------------------------------------------------------------------------------
// The dialog.
// ---------------------------------------------------------------------------------------------------------------------

/** The props of {@link ShipDialog}. */
export interface ShipDialogProps {
  /** The sales order to ship, Created (the detail offers Ship only then, AC-51.3). */
  readonly order: SalesOrder;
  /**
   * The detail's dialog state (`useDialog`, src/components/Dialog.tsx). The dialog shows its messages, and Go back
   * closes it through it, so a refusal is copied to the detail's message area when the dialog closes (design 12.5), as
   * for the cancel dialog.
   */
  readonly dialog: DialogControl;
  /** F-4: called with the order as the API returned it, Shipped. The detail shows it, closes the dialog and the banner. */
  readonly onShipped: (shipped: SalesOrder) => void;
}

/**
 * The ship dialog (design 16.23). The detail draws it only while it is open, so each opening starts afresh: the note
 * empty and the stock read again (F-14: never refreshed by itself while the dialog is open).
 *
 * - AC-53.1: each line with its quantity and the item's current Warehouse stock, "Loading…" until the stock read
 *   answers; an optional shipment note. "Ship sales order" ships every line in full; on success the detail shows
 *   Shipped with who, when and the note, and "Sales order #2 is now Shipped." (the detail's `showSaved`).
 * - Decision #214: a line whose stock could not be read shows "-", and the dialog says "Warehouse stock could not be
 *   loaded. You can still ship; the API checks the stock.". Shipping is not held back: the API checks the stock.
 * - US-55, F-3: from the press until the answer the confirm button is busy (spinner, `aria-disabled`), a second press
 *   sends nothing, and Go back and Escape are held, however long a 500-line shipment takes.
 * - AC-53.2, AC-53.3, F-1: a refusal ("Not enough stock: ...", "This sales order has already been shipped.") shows in
 *   the dialog after "Nothing was changed.", the note is kept, and the order stays as it was on screen; Go back copies
 *   the message to the detail.
 */
export function ShipDialog({ order, dialog, onShipped }: ShipDialogProps) {
  const [note, setNote] = useState('');
  const stock = useLineStock(order.lines);

  // F-3: one press, one request; `ship.busy` is true until the answer has been handled (src/components/useSubmit.ts).
  const ship = useSubmit(() => sendShip(order.number, note));

  async function sendShip(orderNumber: number, typedNote: string) {
    // Design 16.23: `note` is "omitted when empty". A note of spaces only counts as empty, as the API itself treats a
    // blank note as none (design 5.12 note 9), and as the reject dialog of a complementary order does (decision #332 a).
    // Anything else is sent as typed; the API trims it and checks its length (AC-26.8).
    const result = await shipSalesOrder(orderNumber, typedNote.trim() === '' ? undefined : typedNote);
    if (!result.ok) {
      // AC-53.2, AC-53.3, F-1, design 12.5: "Nothing was changed." and the API's message word for word, in the dialog,
      // which stays open with the note typed. A `note` field message ("Note must be 500 characters or fewer.") also
      // goes under the field. No answer at all shows F-2's sentence the same way.
      dialog.showFailure(failureProblem(result.failure, shipFields));
      return 'done' as const;
    }
    // F-4: the detail shows the order as the API returned it and closes this dialog, which takes it off the page. So
    // the button stays busy until it is gone ('leaving'): a press in that moment must not ship a second time.
    onShipped(result.data);
    return 'leaving' as const;
  }

  // Decision #214: once the stock has been read, any line it did not return.
  const stockMissing = stock !== null && order.lines.some((line) => !stock.has(line.itemId));

  return (
    <Dialog
      // AC-53.1, design 16.23, 18.6: "Ship sales order #2 for Cafe Sur (#7)?", the customer as F-10 writes it everywhere,
      // " (inactive)" included (decision #337 a), as in the cancel dialog's title.
      title={
        <>
          {shipConfirmText} #{order.number} for <OrderCustomer customer={order.customer} />?
        </>
      }
      description={shipDialogText}
      confirmLabel={shipConfirmText}
      busy={ship.busy}
      problem={dialog.problem}
      onConfirm={ship.run}
      onGoBack={dialog.goBack}
    >
      {/* Decision #214, #322 a: the blue info box, not the error box: nothing the user must act on has failed. */}
      {stockMissing ? <InfoMessage text={stockLookupFailedText('ship')} /> : null}
      <ShipLines order={order} stock={stock} />
      {/* AC-53.1, design 16.23: the optional note, a text area. The dialog moves focus to it when it opens (design
          12.5: the first field), and Enter in it adds a line rather than confirming (F-5: only the confirm button
          sends). */}
      <Field
        id="note"
        label={shipNoteLabel}
        hint={shipNoteHint}
        multiline
        value={note}
        onChange={setNote}
        errors={dialog.problem?.fields.note}
      />
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The stock and the table.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * AC-53.1, decisions #232 and #214: reads the Warehouse stock of the order's items once, when the dialog opens, through
 * the shared `readStockFor` (src/api/stockLookup.ts): one `GET /stock/{itemId}` per item up to 10 items, otherwise
 * pages of `GET /stock` (100 rows each, no item type: a shipment can hold both kinds), so a 500-line order is at most 5
 * requests. Returns null until the answer, then the rows found by item id. `readStockFor` never fails: an item it
 * could not read is simply not in the map.
 *
 * An effect, as `useApiRead` (src/components/useApiRead.ts) explains, is code React runs after drawing, for work that
 * reaches outside React. The list at its end, `[lines]`, says when to run it again: only when the lines change, which
 * they do not while the dialog is open, so it runs once per opening. (In development and tests React's StrictMode runs
 * every effect twice on purpose, so there the stock is read twice per opening; the built front end reads it once.)
 */
function useLineStock(lines: readonly SalesOrderLine[]): ReadonlyMap<number, StockRow> | null {
  const [stock, setStock] = useState<ReadonlyMap<number, StockRow> | null>(null);
  useEffect(() => {
    // An answer that arrives after the dialog has closed (Go back, or shipped while the stock was still loading) is
    // dropped: the cleanup below turns `current` off.
    let current = true;
    void readStockFor(lines.map((line) => line.itemId)).then((found) => {
      if (current) {
        setStock(found);
      }
    });
    return () => {
      current = false;
    };
  }, [lines]);
  return stock;
}

/** The props of {@link ShipLines}. */
interface ShipLinesProps {
  readonly order: SalesOrder;
  /** The stock found by item id, or null while it is being read. */
  readonly stock: ReadonlyMap<number, StockRow> | null;
}

/**
 * AC-53.1, design 16.23: the lines in the order entered (AC-24.1), one row each: the item (named without its id, PRD row
 * 72), the quantity to ship and the Warehouse stock now, both in the line's unit (F-7): "Shredded cheese 1 kg bag, 500
 * Bag, 401 Bag". The shared `DataTable`, as Send materials' dialog uses: a full table in the 560 px dialog, one block
 * per line on a phone (design 20.5), its frame a Tab stop so the keyboard can scroll it (decision #325 a). A long table
 * makes the dialog body scroll while the buttons stay in view (the stylesheet's `.dialog__body`).
 *
 * **`memo`.** React draws a component again whenever its parent does, and the dialog draws again at every key typed in
 * the note. On a 500-line order that would redraw 1,500 cells per key. `memo` makes React skip this table while its
 * props are the same objects as at the last draw: the order does not change while the dialog is open, and the stock
 * changes once, when it arrives.
 */
const ShipLines = memo(function ShipLines({ order, stock }: ShipLinesProps) {
  const columns: readonly DataTableColumn<SalesOrderLine>[] = [
    { key: 'item', header: shipColumns.item, lead: true, cell: (line) => <SafeText text={line.itemName} /> },
    {
      key: 'to-ship',
      header: shipColumns.toShip,
      numeric: true,
      cell: (line) => <Quantity value={line.quantity} unit={line.unit} />,
    },
    {
      key: 'warehouse',
      header: shipColumns.warehouse,
      numeric: true,
      cell: (line) => <WarehouseNow line={line} stock={stock} />,
    },
  ];
  return (
    <DataTable
      caption={shipTableCaption(order.number)}
      columns={columns}
      rows={order.lines}
      // An item is on a sales order at most once (AC-24.3), so its id tells the rows apart.
      rowKey={(line) => line.itemId}
    />
  );
});

/**
 * Design 16.23: one line's Warehouse stock: "Loading…" while it is read, the figure in the line's unit once read
 * ("401 Bag", shown as it is, never compared with the quantity), or "-" (read as "none") when it could not be read
 * (decision #214).
 */
function WarehouseNow({ line, stock }: { readonly line: SalesOrderLine; readonly stock: ShipLinesProps['stock'] }) {
  if (stock === null) {
    return <>{stockLoadingText}</>;
  }
  const row = stock.get(line.itemId);
  return row === undefined ? <NoValue /> : <Quantity value={row.warehouse} unit={line.unit} />;
}
