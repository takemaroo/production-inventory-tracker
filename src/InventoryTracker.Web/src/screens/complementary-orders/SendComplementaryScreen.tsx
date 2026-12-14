/**
 * Send complementary order (US-47: AC-47.1 to AC-47.3; US-18; design 16.13, 12.4, 12.5, 18, 19, 20.3; PRD F-1, F-3,
 * F-4, F-5, F-7, F-11, F-12; decisions #214, #232, #322, #329), at `/complementary-orders/:number/send`, for Warehouse
 * and Manager users.
 *
 * Top to bottom: the back link "Back to complementary order #3"; the title "Send complementary order #3" with the
 * sub-line "For order #12"; the message area; the line table, one row per line of the complementary order with its
 * unit, the requested amount, the accepted range, the Warehouse stock now and an empty "Quantity to send"; then "Send
 * material". That button only checks the rows and opens the F-5 dialog listing each quantity; the dialog's own "Send
 * material" sends the one request (US-18). On success the complementary order's detail opens in place of the form,
 * Sent, with the banner "Complementary order #3 is now Sent.".
 *
 * It is Send materials (src/screens/production-orders/SendMaterialsScreen.tsx, design 16.8) for a complementary order:
 * the same structure, the same shared line parts (LineTable, LineInputCell), the same dialog. What differs is the record
 * (a complementary order, read from `GET /complementary-orders/{number}`), the columns, and that the range is fixed
 * when the request is approved rather than estimated (AC-18.1: requested amount x (1 - t) to x (1 + t), no leftover).
 *
 * Every figure is the API's (PRD row 70, F-7): the requested amount and the range come with the record, the stock from
 * the stock reads; they are printed through SafeText's `Quantity` and never compared. Whether a quantity is inside its
 * range or covered by the stock is the API's to say when the form is sent (AC-47.2, AC-47.3).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document title
 * "Send complementary order #3". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx): a Production or Seller user gets "Not allowed" and this screen never runs (F-11). The
 * screen reads the checked number with `useRecordNumber()` (src/app/screenParams.tsx), never React Router's
 * `useParams()`, which gives the address as typed ("03" instead of "3").
 */
import { memo, useCallback, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { readComplementaryOrder, sendComplementaryOrder } from '../../api/complementaryOrders';
import type { ApiResult } from '../../api/http';
import type { ExactDecimal } from '../../api/json';
import type { ComplementaryOrder, ComplementaryOrderLine, SendLineRequest } from '../../api/productionOrders';
import type { StockRow } from '../../api/stock';
import { readStockFor, stockLookupFailedText } from '../../api/stockLookup';
import { RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, handFlashBanner, useBanner } from '../../components/Banner';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, useDialog } from '../../components/Dialog';
import { LineInputCell } from '../../components/LineInputCell';
import { LineTable, type LineTableColumn } from '../../components/LineTable';
import { checkDecimal, checksProblem, failureProblem, type FieldMessage, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { InfoMessage, MessageArea } from '../../components/MessageArea';
import { Quantity, QuantityRange, SafeText } from '../../components/SafeText';
import { statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { NoValue } from '../../format/NoValue';
import { orderInSentence } from '../production-orders/ProductionOrdersScreen';
import { complementaryOrderText } from './ComplementaryOrderScreen';
import { complementaryOrderPath } from './ComplementaryOrdersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.13, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.13: the title, "Send complementary order #3" (the route table gives the document title the same words). */
export function sendComplementaryTitle(number: number): string {
  return `Send complementary order #${number}`;
}

/** Design 16.13: the back link, "Back to complementary order #3", to the record's detail (16.12). */
export function backToComplementaryOrderText(number: number): string {
  return `Back to complementary order #${number}`;
}

/** Design 16.13: the sub-line under the title, "For order #12", the parent production order. */
export function forOrderText(orderNumber: number): string {
  return `For ${orderInSentence(orderNumber)}`;
}

/** Design 16.13, decision #214: what the address shows for a record that is not Approved, under the back link. */
export const onlyApprovedText = 'Only an Approved complementary order can be sent.';

/** Design 16.13, 18.2: the form's button (it opens the dialog) and the dialog's confirm button (it sends). */
export const sendMaterialButtonText = 'Send material';

/** AC-47.1, design 18.3: a row left empty. Nothing is sent. The material's name is API text (shown through SafeText). */
export function emptyRowText(materialName: string): string {
  return `Enter a quantity for ${materialName}.`;
}

/** Design 16.13, 18.6: the dialog's title, "Send material for complementary order #3?". */
export function sendDialogTitle(number: number): string {
  return `Send material for complementary order #${number}?`;
}

/** Design 16.13, 18.6: the dialog's body, above its table (the same sentence as Send materials, design 16.8). */
export const sendDialogText = 'These quantities leave the Warehouse for production storage. This cannot be undone.';

/** AC-47.1, design 16.13: the line table's column headings, in order. */
export const sendComplementaryColumns = {
  material: 'Material',
  unit: 'Unit',
  requested: 'Requested',
  range: 'Accepted range',
  warehouse: 'Warehouse now',
  quantity: 'Quantity to send',
} as const;

/** Design 16.13 ("and the table", as 16.8): the dialog table's column headings ("Cheese 20 kg"). */
export const dialogColumns = { material: 'Material', toSend: 'To send' } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Field names and ids.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Design 12.4: the field names of a row, by the API's keys with the line's material id in place of its body position.
 * An item is on a complementary order once (AC-16.3: the API refuses the same item twice in a request), so the
 * material id names the row for as long as the form is open, as on Send materials (decision #322 c). A refusal's body
 * positions are mapped to these ids with `fieldErrors`' `rowForPosition`.
 */
function quantityField(itemId: number): string {
  return `lines[${itemId}].quantity`;
}
function itemField(itemId: number): string {
  return `lines[${itemId}].itemId`;
}

/** Design 19: the id of the "Quantity to send" heading, which names every input with the row's material. */
const quantityColumnId = 'send-complementary-col-quantity';

/** The id of a row's material cell ("Cheese"), the second half of its input's name. */
function materialCellId(itemId: number): string {
  return `material-${itemId}`;
}

/** The id and name of a row's input (its message adds "-error"). */
function quantityInputId(itemId: number): string {
  return `quantity-${itemId}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The read: the complementary order, then its materials' Warehouse stock.
// ---------------------------------------------------------------------------------------------------------------------

/** What the form needs: the record with its lines, and the Warehouse stock found for its materials. */
interface RecordAndStock {
  readonly record: ComplementaryOrder;
  /**
   * The stock rows found, by material id. A material with no entry could not be read (its read failed, or the API did
   * not list it); its cell shows "-" and the form says the API checks the stock (decision #214).
   */
  readonly stock: ReadonlyMap<number, StockRow>;
}

/**
 * Design 16.13: `GET /complementary-orders/{number}`, then, only for an Approved record, the stock of its materials
 * through `readStockFor` (decision #232: one `GET /stock/{itemId}` each up to 10 materials, otherwise pages of
 * `GET /stock?itemType=RawMaterial`; a complementary order's lines are materials of its parent's recipe, so raw
 * materials). A record in any other status gets no form, so its stock is not read.
 *
 * Production orders have `readOrderAndStock` (src/screens/production-orders/readOrderAndStock.ts) for the same job, but
 * it reads a production order; this is its two-step counterpart for a complementary order, kept beside the one screen
 * that uses it, as the detail keeps its own read (decision #332 d).
 *
 * One read, so the screen has one loading line and one failure (design 12.11). Only the record read can fail it: the
 * stock read never fails, a material it could not read is simply missing from `stock` (decision #214).
 */
async function readRecordAndStock(number: number): Promise<ApiResult<RecordAndStock>> {
  const read = await readComplementaryOrder(number);
  if (!read.ok) {
    return read;
  }
  const record = read.data;
  const stock =
    record.status === 'Approved'
      ? await readStockFor(record.lines.map((line) => line.itemId), 'RawMaterial')
      : new Map<number, StockRow>();
  return { ok: true, status: read.status, data: { record, stock } };
}

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The Send complementary order screen (design 16.13). The form's rules are in {@link SendComplementaryForm}.
 *
 * - Design 12.11: while the record loads, "Loading complementary order..."; a failed read, its message and Try again.
 * - F-12, design 16.34: a `404` shows "Complementary order not found", the API's "Complementary order #9 not found."
 *   and "See all complementary orders".
 * - F-11, decision #214, design 16.13: a record that is not Approved shows "Only an Approved complementary order can be
 *   sent." under the back link, and no form; its stock is not read.
 */
export function SendComplementaryScreen() {
  // Decision #300: called first, unconditionally, before any early return, as every screen's top component does. This
  // screen never shows a banner of its own (a success leaves it at once), but taking the flash here drops any that was
  // handed to another address and not shown, so it cannot turn up later (as Send materials, decision #322 g).
  const banner = useBanner();
  const number = useRecordNumber();

  // Read once when the screen opens. A form has no Refresh (design 12.6), so the rows are never refilled under the
  // user's typing. `useCallback` keeps the same function between draws while `number` is the same, so `useApiRead`
  // does not read again at every draw.
  const load = useCallback(() => readRecordAndStock(number), [number]);
  const read = useApiRead(load);
  const { state } = read;
  const start = state.kind === 'loaded' ? state.data : null;
  const record = start?.record ?? null;

  // F-12, design 16.34: the record read answered 404.
  if (state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404) {
    return <RecordNotFoundScreen record="complementary-order" message={state.failure.detail} />;
  }

  return (
    <>
      {/* Design 16.13: "Back to complementary order #3", the record's detail; decision #214's "link back" too. */}
      <Link className="back" to={complementaryOrderPath(number)}>
        {backToComplementaryOrderText(number)}
      </Link>
      <div className="page-head">
        <div>
          <h1 className="title">{sendComplementaryTitle(number)}</h1>
          {/* Design 16.13: "For order #12", as plain text (the design shows no link; the detail behind the back link
              has one). */}
          {record !== null ? <p className="sub">{forOrderText(record.orderNumber)}</p> : null}
        </div>
      </div>
      <BannerArea slot={banner} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="complementary order" />
      {/* F-11, decision #214: a status that does not allow sending shows no form, only the sentence and the link back. */}
      {record !== null && record.status !== 'Approved' ? <p>{onlyApprovedText}</p> : null}
      {start !== null && start.record.status === 'Approved' ? (
        <SendComplementaryForm record={start.record} stock={start.stock} />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The form.
// ---------------------------------------------------------------------------------------------------------------------

/** One line the dialog lists and sends: the record's line and the quantity typed for it, checked by F-7. */
interface LineToSend {
  readonly line: ComplementaryOrderLine;
  readonly quantity: ExactDecimal;
}

/** The props of {@link SendComplementaryForm}. */
interface SendComplementaryFormProps {
  /** An Approved complementary order. */
  readonly record: ComplementaryOrder;
  /** The Warehouse stock found for its materials, by material id. */
  readonly stock: ReadonlyMap<number, StockRow>;
}

/**
 * Design 16.13: the form.
 *
 * - AC-47.1: one row per line: material, unit, requested amount, accepted range and the Warehouse stock now, and an
 *   empty "Quantity to send". Every row must be filled: an empty row shows "Enter a quantity for Cheese." under the row
 *   and in the message area, and nothing is sent. F-7: anything but digits with at most one dot shows "Enter a number
 *   such as 995 or 995.5." under its row.
 * - AC-47.1, F-5: "Send material" opens the dialog listing each material and quantity; only its confirm button sends,
 *   one request with every line once, in line order, each quantity the typed digits (an `ExactDecimal`). F-3: busy
 *   until the answer; a second press sends nothing. F-4: on success the record's detail replaces the form (the form's
 *   history entry is replaced), Sent, with "Complementary order #3 is now Sent.".
 * - AC-47.2, AC-47.3, F-1: a refusal shows "Nothing was changed." and the API's message word for word in the dialog,
 *   and once it is closed at the top of the form and under each row the API names (the range message, AC-18.2); every
 *   input stays.
 * - Decision #214: a material whose stock could not be read shows "-", and an info line says "Warehouse stock could not
 *   be loaded. You can still send; the API checks the stock.".
 */
function SendComplementaryForm({ record, stock }: SendComplementaryFormProps) {
  // `useNavigate` is React Router's hook for changing the address from code, here after the send.
  const navigate = useNavigate();
  const dialog = useDialog();
  // What is typed in each row, by its place in the record's lines, unchanged (F-7 is checked when the form is sent).
  const [quantities, setQuantities] = useState<readonly string[]>(() => record.lines.map(() => ''));
  // The form's own failed checks (nothing sent).
  const [problem, setProblem] = useState<FormProblem | null>(null);
  // What the open dialog lists and its confirm button sends: the rows as they were when the dialog opened.
  const [toSend, setToSend] = useState<readonly LineToSend[]>([]);

  // Every field a refusal may name, by row: `failureProblem` keeps only these (design 12.4). Any other key, such as
  // the API's `lines` ("Every order line needs a quantity. Missing: ..."), shows in the message area only.
  const formFields = useMemo(
    () => record.lines.flatMap((line) => [itemField(line.itemId), quantityField(line.itemId)]),
    [record.lines],
  );

  // One function for every row, kept between draws (useCallback with no inputs), so a row that did not change is not
  // drawn again when another row is typed in (see SendComplementaryRow's `memo`). It updates from the current state,
  // not from the draw it was made in, so it never needs to be remade.
  const changeQuantity = useCallback((index: number, text: string) => {
    setQuantities((current) => current.map((typed, at) => (at === index ? text : typed)));
  }, []);

  // AC-47.1, F-7, design 12.4: the front end's own checks, row by row in line order; then the dialog (F-5).
  function checkAndConfirm(event: FormEvent<HTMLFormElement>) {
    // The browser would load a new page on submit; the form is handled here instead.
    event.preventDefault();
    const checks: FieldMessage[] = [];
    const lines: LineToSend[] = [];
    record.lines.forEach((line, index) => {
      // AC-47.1: every row is required; F-7: digits with at most one dot. Every other rule (the range, the stock,
      // decimal places, zero) is the API's (AC-47.2, AC-47.3).
      const quantity = checkDecimal(quantityField(line.itemId), quantities[index] ?? '', emptyRowText(line.itemName));
      if (!quantity.ok) {
        checks.push(quantity.problem);
      } else if (quantity.value !== null) {
        lines.push({ line, quantity: quantity.value });
      }
    });
    const failedCheck = checksProblem(checks);
    if (failedCheck !== null) {
      // Nothing was sent, so everything typed stays (design 12.4). The F-7 sentence is the same for every row, so the
      // message area lists each different message once (decision #317 c); each row keeps its own.
      setProblem({ ...failedCheck, messages: [...new Set(failedCheck.messages)] });
      return;
    }
    setProblem(null);
    setToSend(lines);
    dialog.open();
  }

  const send = useSubmit(() => sendLines(toSend));

  async function sendLines(lines: readonly LineToSend[]) {
    // AC-47.1, AC-18.1, design 16.13: one `{ itemId, quantity }` per line, in line order. The quantity is the typed
    // digits, written into the JSON as they are, never through a JavaScript number (architecture 16).
    const body: SendLineRequest[] = lines.map(({ line, quantity }) => ({ itemId: line.itemId, quantity }));
    const result = await sendComplementaryOrder(record.number, body);
    if (!result.ok) {
      // AC-47.2, AC-47.3, F-1, design 12.5: in the dialog, which stays open; copied to the form when it is closed.
      // `rowForPosition` turns the API's `lines[0].quantity` (the body's first line) into that line's row, so
      // "Cheese: send must be between 19.6 and 20.4 kg (requested 20 kg)." lands under the Cheese row.
      dialog.showFailure(failureProblem(result.failure, formFields, { rowForPosition: body.map((line) => line.itemId) }));
      return 'done' as const;
    }
    const saved = result.data;
    const path = complementaryOrderPath(saved.number);
    // F-4, design 16.13 and 18.5: "Complementary order #3 is now Sent.", naming the status the API answered with, in
    // the design's words. Handed just before the navigation, to the path it goes to (decision #300). Design 12.1,
    // architecture 17: the detail replaces the form's history entry, so Back never returns to a used form.
    handFlashBanner(path, `${complementaryOrderText(saved.number)} is now ${statusWords('complementary-order', saved.status)}.`);
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // Design 12.4, 12.5: the form's own failed check, or else a refusal copied from the dialog when it was closed. Shown
  // at the top and under the rows it names.
  const shownProblem = problem ?? dialog.screenProblem;
  // Each row's messages, worked out only when the problem changes, so a row's list is the same object from one draw to
  // the next and its `memo` can skip it.
  const rowErrors = useMemo(() => {
    const byItem = new Map<number, readonly string[]>();
    for (const line of record.lines) {
      const messages = [
        ...(shownProblem?.fields[itemField(line.itemId)] ?? []),
        ...(shownProblem?.fields[quantityField(line.itemId)] ?? []),
      ];
      if (messages.length > 0) {
        byItem.set(line.itemId, messages);
      }
    }
    return byItem;
  }, [shownProblem, record.lines]);
  // Decision #214: any material whose stock could not be read.
  const stockMissing = record.lines.some((line) => !stock.has(line.itemId));

  return (
    <>
      {/* Design 12.4, 16.13: the message area under the title. */}
      <MessageArea problem={shownProblem} />
      {stockMissing ? <InfoMessage text={stockLookupFailedText('send')} /> : null}
      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. Design
          20.6: `form--wide`, as Send materials, so the six columns have the content's full width. */}
      <form className="form form--wide" noValidate onSubmit={checkAndConfirm}>
        <LineTable caption={`Materials for complementary order #${record.number}`} columns={tableColumns}>
          {record.lines.map((line, index) => (
            <SendComplementaryRow
              key={line.itemId}
              line={line}
              index={index}
              value={quantities[index] ?? ''}
              errors={rowErrors.get(line.itemId)}
              stockRow={stock.get(line.itemId)}
              onChange={changeQuantity}
            />
          ))}
        </LineTable>
        <div className="form-actions">
          {/* Not a BusyButton: it sends nothing, it only opens the dialog (F-5), whose confirm button is the busy one. */}
          <button className="btn btn--primary" type="submit">
            {sendMaterialButtonText}
          </button>
        </div>
      </form>

      {dialog.isOpen ? (
        <Dialog
          title={sendDialogTitle(record.number)}
          description={sendDialogText}
          confirmLabel={sendMaterialButtonText}
          busy={send.busy}
          problem={dialog.problem}
          onConfirm={send.run}
          onGoBack={dialog.goBack}
        >
          {/* AC-47.1, design 16.13: each material and its quantity, "Cheese 20 kg": the typed digits rounded to 3
              decimals for display only (F-7); the typed digits themselves are what is sent (decision #325 d). */}
          <DataTable caption="Quantities to send" columns={dialogTableColumns} rows={toSend} rowKey={(row) => row.line.itemId} />
        </Dialog>
      ) : null}
    </>
  );
}

/** AC-47.1, design 16.13: the dialog table's columns, Material and To send. */
const dialogTableColumns: readonly DataTableColumn<LineToSend>[] = [
  { key: 'material', header: dialogColumns.material, lead: true, cell: (row) => <SafeText text={row.line.itemName} /> },
  {
    key: 'to-send',
    header: dialogColumns.toSend,
    numeric: true,
    cell: (row) => <Quantity value={row.quantity.digits} unit={row.line.unit} />,
  },
];

// ---------------------------------------------------------------------------------------------------------------------
// The line table.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * AC-47.1, design 16.13, 20.6: the six columns of the shared line table (src/components/LineTable.tsx): a full table at
 * desktop width, scrolling sideways inside its frame between 640 and 1023 px, one block per material on a phone. The
 * figures are numbers (right-aligned); "Quantity to send" has the id its inputs are named by.
 */
const tableColumns: readonly LineTableColumn[] = [
  { key: 'material', header: sendComplementaryColumns.material },
  { key: 'unit', header: sendComplementaryColumns.unit },
  { key: 'requested', header: sendComplementaryColumns.requested, numeric: true },
  { key: 'range', header: sendComplementaryColumns.range, numeric: true },
  { key: 'warehouse', header: sendComplementaryColumns.warehouse, numeric: true },
  { key: 'quantity', header: sendComplementaryColumns.quantity, id: quantityColumnId },
];

/** The props of {@link SendComplementaryRow}. */
interface SendComplementaryRowProps {
  readonly line: ComplementaryOrderLine;
  /** The row's place in the record's lines. */
  readonly index: number;
  /** What is typed in its input. */
  readonly value: string;
  /** Its messages from a failed check or a refusal, if any. */
  readonly errors: readonly string[] | undefined;
  /** Its material's Warehouse stock, or undefined when it could not be read (decision #214). */
  readonly stockRow: StockRow | undefined;
  /** Called with the row's place and the new text at each change. */
  readonly onChange: (index: number, text: string) => void;
}

/**
 * AC-47.1, design 16.13, 20.3: one row. The material (the row's lead cell: bold, and the block's heading on a phone),
 * its unit, then its figures in that unit ("19.6 to 20.4 kg"; "-", read as "none", for a figure not known), then the
 * input with its message under it. Each cell carries its heading in `data-label`, shown above it on a phone.
 *
 * The input is the shared `LineInputCell` (src/components/LineInputCell.tsx), named by the column heading plus the
 * material (`aria-labelledby`, design 19), so a screen reader hears "Quantity to send Cheese". The unit has its own
 * column here (design 16.13), so it is not repeated beside the input, as on Request extra material (decision #330 c).
 *
 * **`memo`.** React draws a component again whenever its parent does, and the form draws again at every key press. A
 * complementary order may have up to 500 lines (decision #123). `memo` makes React skip a row whose props are the same
 * objects as at the last draw, so a key press draws only the row typed in.
 */
const SendComplementaryRow = memo(function SendComplementaryRow({
  line,
  index,
  value,
  errors,
  stockRow,
  onChange,
}: SendComplementaryRowProps) {
  const { itemId, unit } = line;
  return (
    <tr role="row">
      <td role="cell" className="lead" id={materialCellId(itemId)} data-label={sendComplementaryColumns.material}>
        <SafeText text={line.itemName} />
      </td>
      <td role="cell" data-label={sendComplementaryColumns.unit}>
        <SafeText text={unit} />
      </td>
      <td role="cell" className="n" data-label={sendComplementaryColumns.requested}>
        <Quantity value={line.requestedAmount} unit={unit} />
      </td>
      {/* AC-18.1: the API sends the range while the record is Approved; "-" if it ever did not. */}
      <td role="cell" className="n" data-label={sendComplementaryColumns.range}>
        {line.sendRangeMin !== null && line.sendRangeMax !== null ? (
          <QuantityRange low={line.sendRangeMin} high={line.sendRangeMax} unit={unit} />
        ) : (
          <NoValue />
        )}
      </td>
      {/* Decision #214: "-" when this material's stock could not be read. */}
      <td role="cell" className="n" data-label={sendComplementaryColumns.warehouse}>
        {stockRow !== undefined ? <Quantity value={stockRow.warehouse} unit={unit} /> : <NoValue />}
      </td>
      <LineInputCell
        id={quantityInputId(itemId)}
        header={sendComplementaryColumns.quantity}
        headingId={quantityColumnId}
        rowNameId={materialCellId(itemId)}
        value={value}
        onChange={(text) => onChange(index, text)}
        errors={errors}
      />
    </tr>
  );
});
