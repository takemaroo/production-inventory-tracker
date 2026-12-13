/**
 * Send materials (US-42: AC-42.1 to AC-42.5; design 16.8, 12.4, 12.5, 12.7, 18, 19, 20.3, 20.6; PRD F-1, F-3, F-4,
 * F-5, F-7; decisions #214, #232; mockup design/mockups/send-materials.html), at `/production-orders/:number/send`, for
 * Warehouse and Manager users.
 *
 * Top to bottom: the back link "Back to order #12"; the title "Send materials for order #12" with the sub-line
 * "Shredded cheese 1 kg bag, 1,000 Bag ordered" and the Created badge; the message area; the instruction line; the line
 * table, one row per order line with the API's plan and estimate, the Warehouse stock now and an empty "Quantity to
 * send"; then "Send materials". That button only checks the rows and opens the F-5 dialog listing each quantity; the
 * dialog's own "Send materials" sends the one request (US-15). On success the order's detail opens in place of the
 * form, InProduction, with the banner "Order #12 is now InProduction.".
 *
 * Every figure is the API's (PRD row 70, F-7): the planned amount, the estimate and the range come with the order, the
 * stock from the stock reads; they are printed through src/format/ and never compared. Whether a quantity is inside its
 * range or covered by the stock is the API's to say when the form is sent (AC-42.5).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document title
 * "Send materials for order #12". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx). The screen reads the checked number with `useRecordNumber()` (src/app/screenParams.tsx),
 * never React Router's `useParams()`, which gives the address as typed ("012" instead of "12").
 */
import { memo, useCallback, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ApiResult } from '../../api/http';
import type { ExactDecimal } from '../../api/json';
import {
  readProductionOrder,
  sendMaterials,
  type ProductionOrder,
  type ProductionOrderLine,
  type SendLineRequest,
} from '../../api/productionOrders';
import type { StockRow } from '../../api/stock';
import { readStockFor, stockLookupFailedText } from '../../api/stockLookup';
import { RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, handFlashBanner, useBanner } from '../../components/Banner';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, useDialog } from '../../components/Dialog';
import { FieldError } from '../../components/Field';
import { LineTable, type LineTableColumn } from '../../components/LineTable';
import { checkDecimal, checksProblem, failureProblem, type FieldMessage, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { InfoMessage, MessageArea } from '../../components/MessageArea';
import { Quantity, QuantityRange, SafeText } from '../../components/SafeText';
import { StatusBadge, statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { NoValue, ValueOrNone } from '../../format/NoValue';
import { orderPath, orderText } from './ProductionOrdersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.8, 18).
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Design 16.8: an order inside a sentence, "order #12" ("Back to order #12", "Send materials for order #12"). The list
 * and the detail's title start with it, "Order #12" (`orderText`), as does the banner.
 */
function orderInSentence(number: number): string {
  return `order #${number}`;
}

/** Design 16.8: the back link, to the order's detail. */
export function backToOrderText(number: number): string {
  return `Back to ${orderInSentence(number)}`;
}

/** Design 16.8: the title, "Send materials for order #12" (the route table gives the document title the same words). */
export function sendMaterialsTitle(number: number): string {
  return `Send materials for ${orderInSentence(number)}`;
}

/** Design 16.8: the line above the table (AC-42.1, AC-42.5). */
export const sendInstructionsText =
  'Enter what you weighed out for each material, 0 if none is sent. The ranges are the estimate from when this form ' +
  'opened; the API checks them again when you send.';

/** Decision #214, design 16.8: what the address shows for an order that is not Created, under the back link. */
export const onlyWhileCreatedText = 'Materials can be sent only while the order is Created.';

/** Design 16.8, 18.2: the form's button (it opens the dialog) and the dialog's confirm button (it sends). */
export const sendMaterialsButtonText = 'Send materials';

/** AC-42.1, design 18.3: a row left empty. Nothing is sent. The material's name is API text (shown through SafeText). */
export function emptyRowText(materialName: string): string {
  return `Enter a quantity for ${materialName} (0 if none is sent).`;
}

/** AC-42.2, design 16.8, 18.6: the dialog's title. */
export function sendDialogTitle(number: number): string {
  return `Send materials for ${orderInSentence(number)}?`;
}

/** AC-42.2, design 16.8, 18.6: the dialog's body, above its table. */
export const sendDialogText = 'These quantities leave the Warehouse for production storage. This cannot be undone.';

/** AC-42.4, design 16.8, 18.1: the link after a `pending-return` refusal, to the Returns list filtered to Pending. */
export const seePendingReturnsText = 'See pending returns';

/** AC-42.4, design 16.8: where "See pending returns" goes (the Returns list's own filter, design 12.1). */
export const pendingReturnsPath = '/returns?status=Pending';

/** Design 7.2: the code of the refusal that "See pending returns" follows (AC-15.11). */
const pendingReturnCode = 'pending-return';

/** AC-42.1, design 16.8: the line table's column headings, in order. */
export const sendColumns = {
  material: 'Material',
  planned: 'Planned',
  leftover: 'Leftover applied (estimate)',
  nominal: 'Nominal send',
  range: 'Accepted range',
  warehouse: 'Warehouse now',
  quantity: 'Quantity to send',
} as const;

/** Design 16.8: the dialog table's column headings ("Cheese 995 kg"). */
export const dialogColumns = { material: 'Material', toSend: 'To send' } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Field names and ids.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Design 12.4: the field names of a row, by the API's keys with the line's material id in place of its body position.
 * An item is on an order once (the order copies its lines from the recipe, AC-13.1, which never has the same raw item
 * twice, AC-08.2), so the material id names the row for as long as the form is open: the key that never changes, as
 * Edit recipe's line keys (src/screens/items/RecipeForm.tsx). A refusal's body positions are mapped to these ids with
 * `fieldErrors`' `rowForPosition`.
 */
function quantityField(itemId: number): string {
  return `lines[${itemId}].quantity`;
}
function itemField(itemId: number): string {
  return `lines[${itemId}].itemId`;
}

/** Design 19: the id of the "Quantity to send" heading, which names every input with the row's material. */
const quantityColumnId = 'send-col-quantity';

/** The id of a row's material cell ("Cheese"), the second half of its input's name. */
function materialCellId(itemId: number): string {
  return `material-${itemId}`;
}

/** The id and name of a row's input. */
function quantityInputId(itemId: number): string {
  return `quantity-${itemId}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The read.
// ---------------------------------------------------------------------------------------------------------------------

/** What the form needs: the order with its lines and estimate, and the Warehouse stock found for its materials. */
interface SendStart {
  readonly order: ProductionOrder;
  /** Decision #214: a material with no entry could not be read; its cell shows "-". */
  readonly stock: ReadonlyMap<number, StockRow>;
}

/**
 * Design 16.8: `GET /production-orders/{number}` (the lines and the estimate, AC-40.3), then, for a Created order, the
 * Warehouse stock of its materials through `readStockFor` (decision #232: one `GET /stock/{itemId}` each up to 10
 * materials, otherwise `GET /stock?itemType=RawMaterial` pages of 100, so 500 lines are at most 5 requests). One read,
 * so the screen has one loading line and one failure. The stock read never fails the whole read: a material it could
 * not read is simply missing (decision #214). An order that is not Created needs no stock.
 */
async function readOrderAndStock(number: number): Promise<ApiResult<SendStart>> {
  const orderRead = await readProductionOrder(number);
  if (!orderRead.ok) {
    return orderRead;
  }
  const order = orderRead.data;
  const materialIds = order.lines.map((line) => line.itemId);
  const stock = order.status === 'Created' ? await readStockFor(materialIds, 'RawMaterial') : new Map<number, StockRow>();
  return { ok: true, status: orderRead.status, data: { order, stock } };
}

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The Send materials screen (design 16.8). The form's rules are in {@link SendForm}.
 *
 * - Design 12.11: while the order loads, "Loading production order..."; a failed read, its message and Try again.
 * - F-12, AC-40.7: a `404` shows 16.34, "Order not found", the API's "Order #99 not found." and "See all production
 *   orders".
 * - Decision #214: an order that is not Created shows "Materials can be sent only while the order is Created." under
 *   the back link to the order, and no form; its stock is not read.
 */
export function SendMaterialsScreen() {
  // Decision #300 and the T-053 brief: called first, unconditionally, before any early return, as every screen's top
  // component does. This screen never shows a banner of its own (a success leaves it at once), but taking the flash
  // here drops any that was handed to another address and not shown, so it cannot turn up later.
  const banner = useBanner();
  const number = useRecordNumber();

  // Read once when the screen opens. A form has no Refresh (design 12.6), so the rows are never refilled under the
  // user's typing, and the ranges stay the estimate from when the form opened (AC-42.5).
  const load = useCallback(() => readOrderAndStock(number), [number]);
  const read = useApiRead(load);
  const { state } = read;
  const start = state.kind === 'loaded' ? state.data : null;
  const order = start?.order ?? null;

  // F-12, design 16.34: the order read answered 404.
  if (state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404) {
    return <RecordNotFoundScreen record="production-order" message={state.failure.detail} />;
  }

  return (
    <>
      {/* Design 16.8: "Back to order #12", the order's detail; decision #214's "link back" for an order not Created. */}
      <Link className="back" to={orderPath(number)}>
        {backToOrderText(number)}
      </Link>
      <div className="page-head">
        <div>
          <h1 className="title">{sendMaterialsTitle(number)}</h1>
          {order !== null ? (
            // Design 16.8, mockup send-materials.html: the product and the ordered quantity, then the status badge.
            <p className="sub">
              <SafeText text={order.finishedProductName} />, <Quantity value={order.orderedQuantity} unit={order.unit} />{' '}
              ordered, <StatusBadge kind="production-order" status={order.status} />
            </p>
          ) : null}
        </div>
      </div>
      <BannerArea slot={banner} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="production order" />
      {order !== null && order.status !== 'Created' ? <p>{onlyWhileCreatedText}</p> : null}
      {start !== null && start.order.status === 'Created' ? <SendForm order={start.order} stock={start.stock} /> : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The form.
// ---------------------------------------------------------------------------------------------------------------------

/** One line the dialog lists and sends: the order line and the quantity typed for it, checked by F-7. */
interface LineToSend {
  readonly line: ProductionOrderLine;
  readonly quantity: ExactDecimal;
}

/** The props of {@link SendForm}. */
interface SendFormProps {
  /** A Created order. */
  readonly order: ProductionOrder;
  /** The Warehouse stock found for its materials, by material id. */
  readonly stock: ReadonlyMap<number, StockRow>;
}

/**
 * Design 16.8: the form.
 *
 * - AC-42.1: one row per order line: material, planned amount, estimated leftover applied, nominal send, accepted
 *   range and the Warehouse stock now, each with its unit, and an empty "Quantity to send" with the unit beside it.
 *   Every row must be filled, 0 included: an empty row shows "Enter a quantity for Cheese (0 if none is sent)." under
 *   the row and in the message area, and nothing is sent. F-7: anything but digits with at most one dot shows "Enter a
 *   number such as 995 or 995.5." under its row.
 * - AC-42.2, F-5: "Send materials" opens the dialog listing each material and quantity; only its confirm button sends,
 *   one request with every line once, in line order, each quantity the typed digits (an `ExactDecimal`). F-3: busy
 *   until the answer; a second press sends nothing. F-4: on success the order's detail replaces the form (the form's
 *   history entry is replaced), with "Order #12 is now InProduction.".
 * - AC-42.3, AC-42.4, F-1: a refusal shows "Nothing was changed." and the API's message word for word in the dialog,
 *   and once it is closed at the top of the form and under each row the API names; every input stays. After a
 *   `pending-return` refusal the message is followed by "See pending returns".
 * - AC-42.5: the ranges are not reloaded by a refusal; the API's message states the current range.
 * - Decision #214: a material whose stock could not be read shows "-", and the message area says "Warehouse stock could
 *   not be loaded. You can still send; the API checks the stock.".
 */
function SendForm({ order, stock }: SendFormProps) {
  // `useNavigate` is React Router's hook for changing the address from code, here after the send.
  const navigate = useNavigate();
  const dialog = useDialog();
  // What is typed in each row, by its place in the order's lines, unchanged (F-7 is checked when the form is sent).
  const [quantities, setQuantities] = useState<readonly string[]>(() => order.lines.map(() => ''));
  // The form's own failed checks (nothing sent).
  const [problem, setProblem] = useState<FormProblem | null>(null);
  // What the open dialog lists and its confirm button sends: the rows as they were when the dialog opened.
  const [toSend, setToSend] = useState<readonly LineToSend[]>([]);
  // The last refusal's code, for the "See pending returns" link that follows a `pending-return` refusal (AC-42.4).
  const [refusalCode, setRefusalCode] = useState<string | undefined>(undefined);

  // Every field a refusal may name, by row: `fieldErrors` keeps only these (design 12.4).
  const formFields = useMemo(
    () => order.lines.flatMap((line) => [itemField(line.itemId), quantityField(line.itemId)]),
    [order.lines],
  );

  // One function for every row, kept between draws (useCallback with no inputs), so a row that did not change is not
  // drawn again when another row is typed in (see SendRow's `memo`). It updates from the current state, not from the
  // draw it was made in, so it never needs to be remade.
  const changeQuantity = useCallback((index: number, text: string) => {
    setQuantities((current) => current.map((typed, at) => (at === index ? text : typed)));
  }, []);

  // AC-42.1, F-7, design 12.4: the front end's own checks, row by row in line order; then the dialog (F-5).
  function checkAndConfirm(event: FormEvent<HTMLFormElement>) {
    // The browser would load a new page on submit; the form is handled here instead (src/components/useSubmit.ts).
    event.preventDefault();
    const checks: FieldMessage[] = [];
    const lines: LineToSend[] = [];
    order.lines.forEach((line, index) => {
      // AC-42.1: every row is required ("0 if none is sent"); F-7: digits with at most one dot. Every other rule (the
      // range, the stock, decimal places) is the API's.
      const quantity = checkDecimal(quantityField(line.itemId), quantities[index] ?? '', emptyRowText(line.itemName));
      if (!quantity.ok) {
        checks.push(quantity.problem);
      } else if (quantity.value !== null) {
        lines.push({ line, quantity: quantity.value });
      }
    });
    const failedCheck = checksProblem(checks);
    if (failedCheck !== null) {
      // Nothing was sent, so everything typed stays (design 12.4). Each empty row's sentence names its material; the
      // F-7 sentence is the same for every row, so the message area lists each different message once (as Edit
      // recipe does, decision #317 c); each row keeps its own.
      setProblem({ ...failedCheck, messages: [...new Set(failedCheck.messages)] });
      return;
    }
    setProblem(null);
    setToSend(lines);
    setRefusalCode(undefined);
    dialog.open();
  }

  const send = useSubmit(() => sendLines(toSend));

  async function sendLines(lines: readonly LineToSend[]) {
    // AC-42.2, design 16.8: one `{ itemId, quantity }` per line, in line order. The quantity is the typed digits,
    // written into the JSON as they are, never through a JavaScript number (architecture 16).
    const body: SendLineRequest[] = lines.map(({ line, quantity }) => ({ itemId: line.itemId, quantity }));
    const result = await sendMaterials(order.number, body);
    if (!result.ok) {
      // AC-42.3, AC-42.4, F-1, design 12.5: in the dialog, which stays open; copied to the form when it is closed.
      // `rowForPosition` turns the API's `lines[0].quantity` (the body's first line) into that line's row.
      setRefusalCode(result.failure.kind === 'refused' ? result.failure.code : undefined);
      dialog.showFailure(failureProblem(result.failure, formFields, { rowForPosition: body.map((line) => line.itemId) }));
      return 'done' as const;
    }
    const saved = result.data;
    const path = orderPath(saved.number);
    // F-4, design 18.5: "Order #12 is now InProduction.", naming the status the API answered with, in the design's
    // words (as the detail's cancel banner does). Handed just before the navigation, to the path it goes to (decision
    // #300). Design 12.1, architecture 17: the detail replaces the form's history entry, so Back never returns to a
    // form whose order has been sent.
    handFlashBanner(path, `${orderText(saved.number)} is now ${statusWords('production-order', saved.status)}.`);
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
    for (const line of order.lines) {
      const messages = [
        ...(shownProblem?.fields[itemField(line.itemId)] ?? []),
        ...(shownProblem?.fields[quantityField(line.itemId)] ?? []),
      ];
      if (messages.length > 0) {
        byItem.set(line.itemId, messages);
      }
    }
    return byItem;
  }, [shownProblem, order.lines]);
  // AC-42.4: the link follows a `pending-return` message wherever that message shows.
  const pendingReturn = refusalCode === pendingReturnCode;
  // Decision #214: any material whose stock could not be read.
  const stockMissing = order.lines.some((line) => !stock.has(line.itemId));

  return (
    <>
      {/* Design 12.4: the message area under the title. */}
      <MessageArea problem={shownProblem} />
      {pendingReturn && problem === null && dialog.screenProblem !== null ? <PendingReturnsLink /> : null}
      {stockMissing ? <InfoMessage text={stockLookupFailedText('send')} /> : null}
      <p className="lead-text">{sendInstructionsText}</p>
      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. Design
          20.6: `form--wide`, as the mockup, so the seven columns have the content's full width. */}
      <form className="form form--wide" noValidate onSubmit={checkAndConfirm}>
        <LineTable caption={`Materials for ${orderInSentence(order.number)}`} columns={sendTableColumns}>
          {order.lines.map((line, index) => (
            <SendRow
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
            {sendMaterialsButtonText}
          </button>
        </div>
      </form>

      {dialog.isOpen ? (
        <Dialog
          title={sendDialogTitle(order.number)}
          description={sendDialogText}
          confirmLabel={sendMaterialsButtonText}
          busy={send.busy}
          problem={dialog.problem}
          onConfirm={send.run}
          onGoBack={dialog.goBack}
        >
          {pendingReturn && dialog.problem !== null ? <PendingReturnsLink /> : null}
          {/* AC-42.2, design 16.8: each material and its quantity, "Cheese 995 kg": the typed digits rounded to 3
              decimals for display only (F-7); the typed digits themselves are what is sent. */}
          <DataTable
            caption="Quantities to send"
            columns={dialogTableColumns}
            rows={toSend}
            rowKey={(row) => row.line.itemId}
          />
        </Dialog>
      ) : null}
    </>
  );
}

/** AC-42.4, design 16.8: the link after a `pending-return` refusal. */
function PendingReturnsLink() {
  return (
    <p className="lead-text">
      <Link to={pendingReturnsPath}>{seePendingReturnsText}</Link>
    </p>
  );
}

/** AC-42.2, design 16.8: the dialog table's columns, Material and To send. */
const dialogTableColumns: readonly DataTableColumn<LineToSend>[] = [
  { key: 'material', header: dialogColumns.material, lead: true, cell: (row) => <SafeText text={row.line.itemName} /> },
  {
    key: 'to-send',
    header: dialogColumns.toSend,
    numeric: true,
    // F-7: the typed digits with thousands commas and the unit, "1,015.001 kg", rounded to 3 decimals for display only
    // ("995.0004" shows as "995 kg"); the typed digits are sent, and the API refuses more than 3 decimals.
    cell: (row) => <Quantity value={row.quantity.digits} unit={row.line.unit} />,
  },
];

// ---------------------------------------------------------------------------------------------------------------------
// The line table.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * AC-42.1, design 16.8, 20.6: the seven columns of the shared line table (src/components/LineTable.tsx): a full table at
 * desktop width, scrolling sideways inside its frame between 640 and 1023 px, one block per material on a phone. The
 * figures are numbers (right-aligned); "Quantity to send" has the id its inputs are named by.
 */
const sendTableColumns: readonly LineTableColumn[] = [
  { key: 'material', header: sendColumns.material },
  { key: 'planned', header: sendColumns.planned, numeric: true },
  { key: 'leftover', header: sendColumns.leftover, numeric: true },
  { key: 'nominal', header: sendColumns.nominal, numeric: true },
  { key: 'range', header: sendColumns.range, numeric: true },
  { key: 'warehouse', header: sendColumns.warehouse, numeric: true },
  { key: 'quantity', header: sendColumns.quantity, id: quantityColumnId },
];

/** The props of {@link SendRow}. */
interface SendRowProps {
  readonly line: ProductionOrderLine;
  /** The row's place in the order's lines. */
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
 * AC-42.1, design 16.8, 20.3: one row. The material (the row's lead cell: bold, and the block's heading on a phone),
 * then its figures in its unit ("975 to 1,015 kg"; "-", read as "none", for a figure not known), then the input with
 * the unit beside it and its message under it. Each cell carries its heading in `data-label`, shown above it on a phone.
 *
 * The input is named by the column heading plus the material (`aria-labelledby`, design 16.8 and 19), so a screen
 * reader hears "Quantity to send Cheese", and is described by its message, then its unit, as `Field` describes a
 * quantity (src/components/Field.tsx).
 *
 * **`memo`.** React draws a component again whenever its parent does, and the form draws again at every key press. On a
 * 500-line order that would be 500 rows per key. `memo` makes React skip a row whose props are the same objects as at
 * the last draw, so a key press draws only the row typed in (as the picker's options do, src/components/Picker.tsx).
 */
const SendRow = memo(function SendRow({ line, index, value, errors, stockRow, onChange }: SendRowProps) {
  const { itemId, unit, estimate } = line;
  const inputId = quantityInputId(itemId);
  const errorId = `${inputId}-error`;
  const unitId = `${inputId}-unit`;
  const invalid = errors !== undefined && errors.length > 0;
  return (
    <tr role="row">
      <td role="cell" className="lead" id={materialCellId(itemId)} data-label={sendColumns.material}>
        <SafeText text={line.itemName} />
      </td>
      <td role="cell" className="n" data-label={sendColumns.planned}>
        <Quantity value={line.plannedAmount} unit={unit} />
      </td>
      {/* AC-40.3: the estimate is the API's, sent with every Created order; "-" if it ever were not. */}
      <td role="cell" className="n" data-label={sendColumns.leftover}>
        <ValueOrNone value={estimate?.leftoverApplied ?? null} format={(known) => <Quantity value={known} unit={unit} />} />
      </td>
      <td role="cell" className="n" data-label={sendColumns.nominal}>
        <ValueOrNone value={estimate?.nominalSend ?? null} format={(known) => <Quantity value={known} unit={unit} />} />
      </td>
      <td role="cell" className="n" data-label={sendColumns.range}>
        {estimate !== null ? <QuantityRange low={estimate.sendRangeMin} high={estimate.sendRangeMax} unit={unit} /> : <NoValue />}
      </td>
      {/* Decision #214: "-" when this material's stock could not be read. */}
      <td role="cell" className="n" data-label={sendColumns.warehouse}>
        {stockRow !== undefined ? <Quantity value={stockRow.warehouse} unit={unit} /> : <NoValue />}
      </td>
      <td role="cell" className="wide" data-label={sendColumns.quantity}>
        <div className="with-unit">
          <input
            // Design 17.5: the number-as-text field, right-aligned, 140 px wide (full width on a phone).
            className="input input--qty"
            id={inputId}
            name={inputId}
            type="text"
            // Design 12.7: a phone shows a number pad, and the browser does not reformat what is typed.
            inputMode="decimal"
            autoComplete="off"
            aria-labelledby={`${quantityColumnId} ${materialCellId(itemId)}`}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? `${errorId} ${unitId}` : unitId}
            value={value}
            onChange={(event) => onChange(index, event.target.value)}
          />
          <span className="unit" id={unitId}>
            <SafeText text={unit} />
          </span>
        </div>
        {invalid ? <FieldError id={errorId} messages={errors} /> : null}
      </td>
    </tr>
  );
});
