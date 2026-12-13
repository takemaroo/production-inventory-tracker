/**
 * Complete order (US-43: AC-43.1 to AC-43.4; design 16.9, 12.4, 12.5, 12.7, 18, 19, 20.3, 20.6; PRD US-19, F-1, F-3,
 * F-4, F-5, F-7; decision #232), at `/production-orders/:number/complete`, for Production and Manager users.
 *
 * Top to bottom: the back link "Back to order #12"; the title "Complete order #12" with the sub-line "Shredded cheese
 * 1 kg bag, 1,000 Bag ordered" and the InProduction badge; the message area; "Produced quantity" with the product's
 * unit; the instruction line; the line table, one row per order line with the material's production storage stock now
 * and an empty "Leftover"; "Reason" with its hint; then "Complete order". That button only checks the form and opens
 * the F-5 dialog, which repeats the produced quantity in its title and lists each leftover; the dialog's own "Complete
 * order" sends the one request (US-19). On success the order's detail opens in place of the form, Completed, with
 * every variance and the banner "Order #12 is now Completed.".
 *
 * Every figure is the API's (PRD row 70, F-7): the stock comes from the stock reads and is printed through src/format/,
 * never compared. Whether a leftover exceeds production storage, and whether a reason is needed, are the API's to say
 * when the form is sent (design 16.9: "Whether a reason is needed is the API's to say"; AC-19.4).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document title
 * "Complete order #12". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx). The screen reads the checked number with `useRecordNumber()` (src/app/screenParams.tsx),
 * never React Router's `useParams()`, which gives the address as typed ("012" instead of "12").
 *
 * The structure is Send materials' (./SendMaterialsScreen.tsx, decision #322), which this screen follows on purpose:
 * one read, rows keyed by the material id, refusals mapped to rows with `rowForPosition`, the dialog's confirm button
 * the only busy one, and `memo`ised rows for long orders.
 */
import { memo, useCallback, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ApiResult } from '../../api/http';
import type { ExactDecimal } from '../../api/json';
import {
  completeOrder,
  readProductionOrder,
  type CompleteOrderRequest,
  type ProductionOrder,
  type ProductionOrderLine,
} from '../../api/productionOrders';
import type { StockRow } from '../../api/stock';
import { readStockFor } from '../../api/stockLookup';
import { RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, handFlashBanner, useBanner } from '../../components/Banner';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, useDialog } from '../../components/Dialog';
import { Field, FieldError } from '../../components/Field';
import { LineTable, type LineTableColumn } from '../../components/LineTable';
import { checkDecimal, checksProblem, failureProblem, type FieldMessage, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { Quantity, SafeText } from '../../components/SafeText';
import { StatusBadge, statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { NoValue } from '../../format/NoValue';
import { orderPath, orderText } from './ProductionOrdersScreen';
import { backToOrderText } from './SendMaterialsScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.9, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.9: the title, "Complete order #12" (the route table gives the document title the same words). */
export function completeOrderTitle(number: number): string {
  return `Complete order #${number}`;
}

/** Design 16.9: what the address shows for an order that is not InProduction, under the back link. */
export const onlyInProductionText = 'Only an order in production can be completed.';

/** AC-43.1, design 16.9: the produced quantity's label; the product's unit sits beside the field. */
export const producedQuantityLabel = 'Produced quantity';

/** Design 12.4, 7.1: the API's own wording for an empty produced quantity, so the user sees one sentence either way. */
export const producedQuantityRequiredText = 'Produced quantity is required.';

/** AC-43.1, PRD row 1, design 16.9: the line above the table. */
export const completeInstructionsText =
  'Enter the total quantity of each material physically left in production storage, including leftover from earlier ' +
  'orders.';

/** AC-43.1, design 16.9: the reason's label. */
export const reasonLabel = 'Reason';

/** AC-43.1, design 16.9, 18.7: the reason's hint, word for word (the design writes it without a full stop). */
export const reasonHint = 'Required when any leftover is above 0';

/** Design 16.9, 18.2: the form's button (it opens the dialog) and the dialog's confirm button (it sends). */
export const completeOrderButtonText = 'Complete order';

/** AC-43.2, design 18.3: a leftover row left empty. Nothing is sent. The material's name is API text (SafeText). */
export function emptyLeftoverText(materialName: string): string {
  return `Enter the leftover for ${materialName} (0 if none).`;
}

/** AC-43.3, design 16.9, 18.6: the dialog's body, above its table. */
export const completeDialogText = 'This cannot be undone.';

/** AC-43.1, design 16.9: the line table's column headings, in order. */
export const completeColumns = {
  material: 'Material',
  storage: 'Production storage now',
  leftover: 'Leftover',
} as const;

/** AC-43.3, design 16.9: the dialog table's column headings ("Cheese 4 kg"). */
export const completeDialogColumns = { material: 'Material', leftover: 'Leftover' } as const;

/**
 * The dialog table's caption (visually hidden; it also names the table's scrolling frame). Design 16.9 gives none and
 * there is no mockup; the words follow the table's two columns (decision #327 b).
 */
export const leftoverTableCaption = 'Leftover per material';

/** Design 16.9: an order inside a sentence, "order #12", as in the line table's caption "Materials for order #12". */
function orderInSentence(number: number): string {
  return `order #${number}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Field names and ids.
// ---------------------------------------------------------------------------------------------------------------------

/** Design 12.4: the API's key for the produced quantity, also the field's id, so a refusal lands under it. */
const producedField = 'producedQuantity';

/** Design 12.4: the API's key for the reason, also the field's id (AC-43.4: "A reason is required..." under it). */
const reasonField = 'reason';

/**
 * Design 12.4: the field names of a row, by the API's keys with the line's material id in place of its body position.
 * An item is on an order once (the order copies its lines from the recipe, AC-13.1, which never has the same raw item
 * twice, AC-08.2), so the material id names the row for as long as the form is open (as on Send materials, decision
 * #322 c). A refusal's `lines[0].leftover` is mapped to its row with `fieldErrors`' `rowForPosition`.
 */
function leftoverField(itemId: number): string {
  return `lines[${itemId}].leftover`;
}
function itemField(itemId: number): string {
  return `lines[${itemId}].itemId`;
}

/** Design 19: the id of the "Leftover" heading, which names every input with the row's material. */
const leftoverColumnId = 'complete-col-leftover';

/** The id of a row's material cell ("Cheese"), the second half of its input's name. */
function materialCellId(itemId: number): string {
  return `material-${itemId}`;
}

/** The id and name of a row's input. */
function leftoverInputId(itemId: number): string {
  return `leftover-${itemId}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The read.
// ---------------------------------------------------------------------------------------------------------------------

/** What the form needs: the order with its lines, and the stock found for its materials. */
interface CompleteStart {
  readonly order: ProductionOrder;
  /** A material with no entry could not be read; its cell shows "-" (decision #214's pattern). */
  readonly stock: ReadonlyMap<number, StockRow>;
}

/**
 * Design 16.9: `GET /production-orders/{number}`, then, for an InProduction order, the stock of its materials through
 * `readStockFor` (decision #232: one `GET /stock/{itemId}` each up to 10 materials, otherwise `GET
 * /stock?itemType=RawMaterial` pages of 100, so 500 lines are at most 5 requests). The production storage figure is
 * the stock row's `productionStorage` (AC-43.1). One read, so the screen has one loading line and one failure; the
 * stock read never fails the whole read, a material it could not read is simply missing. An order that is not
 * InProduction needs no stock.
 */
async function readOrderAndStock(number: number): Promise<ApiResult<CompleteStart>> {
  const orderRead = await readProductionOrder(number);
  if (!orderRead.ok) {
    return orderRead;
  }
  const order = orderRead.data;
  const materialIds = order.lines.map((line) => line.itemId);
  const stock =
    order.status === 'InProduction' ? await readStockFor(materialIds, 'RawMaterial') : new Map<number, StockRow>();
  return { ok: true, status: orderRead.status, data: { order, stock } };
}

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The Complete order screen (design 16.9). The form's rules are in {@link CompleteForm}.
 *
 * - Design 12.11: while the order loads, "Loading production order..."; a failed read, its message and Try again.
 * - F-12, AC-40.7: a `404` shows 16.34, "Order not found", the API's "Order #99 not found." and "See all production
 *   orders".
 * - Design 16.9: an order that is not InProduction shows "Only an order in production can be completed." under the
 *   back link to the order, and no form; its stock is not read.
 */
export function CompleteOrderScreen() {
  // Decision #300, #322 g and the T-054 brief: called first, unconditionally, before any early return. This screen
  // never shows a banner of its own (a success leaves it at once), but taking the flash here drops any that was handed
  // to another address and not shown, so it cannot turn up later.
  const banner = useBanner();
  const number = useRecordNumber();

  // Read once when the screen opens. A form has no Refresh (design 12.6), so the rows are never refilled under the
  // user's typing.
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
      {/* Design 16.9: the back link to the order's detail, also the "link back" for an order not InProduction. */}
      <Link className="back" to={orderPath(number)}>
        {backToOrderText(number)}
      </Link>
      <div className="page-head">
        <div>
          <h1 className="title">{completeOrderTitle(number)}</h1>
          {order !== null ? (
            // Design 16.9 "sub-line", as on Send materials: the product and the ordered quantity, then the status badge.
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
      {order !== null && order.status !== 'InProduction' ? <p>{onlyInProductionText}</p> : null}
      {start !== null && start.order.status === 'InProduction' ? (
        <CompleteForm order={start.order} stock={start.stock} />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The form.
// ---------------------------------------------------------------------------------------------------------------------

/** One line the dialog lists: the order line and the leftover typed for it, checked by F-7. */
interface LineLeftover {
  readonly line: ProductionOrderLine;
  readonly leftover: ExactDecimal;
}

/** What the open dialog shows and its confirm button sends: the form as it was when the dialog opened. */
interface PendingCompletion {
  readonly produced: ExactDecimal;
  readonly lines: readonly LineLeftover[];
  /** The reason as typed, or undefined when the field is blank (design 16.9: "omitted when empty"). */
  readonly reason: string | undefined;
}

/** The props of {@link CompleteForm}. */
interface CompleteFormProps {
  /** An InProduction order. */
  readonly order: ProductionOrder;
  /** The stock found for its materials, by material id. */
  readonly stock: ReadonlyMap<number, StockRow>;
}

/**
 * Design 16.9: the form.
 *
 * - AC-43.1: the produced quantity with the product's unit; per line the material, its production storage stock now
 *   ("1,020 kg") and an empty "Leftover" with the unit beside it; the instruction line; the reason with its hint
 *   "Required when any leftover is above 0".
 * - AC-43.2, design 16.9: an empty produced quantity shows "Produced quantity is required."; an empty leftover row shows
 *   "Enter the leftover for Cheese (0 if none)." under the row and in the message area; F-7: anything but digits with
 *   at most one dot shows "Enter a number such as 995 or 995.5.". Nothing is sent. Whether a reason is needed is the
 *   API's to say, so the form does not check it.
 * - AC-43.3, F-5: "Complete order" opens the dialog "Complete order #12 with 1,001 Bag produced?", which lists each
 *   leftover; only its confirm button sends, one request with the produced quantity, every line once in line order and
 *   the reason (left out when blank). F-3: busy until the answer. F-4: on success the order's detail replaces the form
 *   (the form's history entry is replaced), Completed, with every variance and "Order #12 is now Completed.".
 * - AC-43.4, F-1: a refusal shows "Nothing was changed." and the API's message word for word in the dialog, and once it
 *   is closed at the top of the form and under the field or row the API names; every input stays.
 */
function CompleteForm({ order, stock }: CompleteFormProps) {
  // `useNavigate` is React Router's hook for changing the address from code, here after the completion.
  const navigate = useNavigate();
  const dialog = useDialog();
  // What is typed, unchanged (F-7 is checked when the form is sent): the produced quantity, each row's leftover by its
  // place in the order's lines, and the reason.
  const [produced, setProduced] = useState('');
  const [leftovers, setLeftovers] = useState<readonly string[]>(() => order.lines.map(() => ''));
  const [reason, setReason] = useState('');
  // The form's own failed checks (nothing sent).
  const [problem, setProblem] = useState<FormProblem | null>(null);
  // What the open dialog shows and sends; null while it is closed.
  const [pending, setPending] = useState<PendingCompletion | null>(null);

  // Every field a refusal may name: `fieldErrors` keeps only these (design 12.4). Any other key (`lines`) shows in the
  // message area only, which already holds the whole `detail`.
  const formFields = useMemo(
    () => [
      producedField,
      reasonField,
      ...order.lines.flatMap((line) => [itemField(line.itemId), leftoverField(line.itemId)]),
    ],
    [order.lines],
  );

  // One function for every row, kept between draws, so a row that did not change is not drawn again when another row
  // is typed in (see LeftoverRow's `memo`), as on Send materials.
  const changeLeftover = useCallback((index: number, text: string) => {
    setLeftovers((current) => current.map((typed, at) => (at === index ? text : typed)));
  }, []);

  // AC-43.2, F-7, design 12.4: the front end's own checks, in the order of the form (the produced quantity, then each
  // row in line order); then the dialog (F-5).
  function checkAndConfirm(event: FormEvent<HTMLFormElement>) {
    // The browser would load a new page on submit; the form is handled here instead (src/components/useSubmit.ts).
    event.preventDefault();
    const checks: FieldMessage[] = [];
    // Design 16.9: "Produced quantity is required."; F-7 its format. Zero, decimals and the maximum are the API's
    // (AC-19.4: "greater than zero").
    const producedCheck = checkDecimal(producedField, produced, producedQuantityRequiredText);
    if (!producedCheck.ok) {
      checks.push(producedCheck.problem);
    }
    const lines: LineLeftover[] = [];
    order.lines.forEach((line, index) => {
      // AC-43.2: every row is required ("0 if none"); F-7: digits with at most one dot. Whether the leftover fits in
      // production storage is the API's (AC-19.4).
      const leftover = checkDecimal(leftoverField(line.itemId), leftovers[index] ?? '', emptyLeftoverText(line.itemName));
      if (!leftover.ok) {
        checks.push(leftover.problem);
      } else if (leftover.value !== null) {
        lines.push({ line, leftover: leftover.value });
      }
    });
    const failedCheck = checksProblem(checks);
    if (failedCheck !== null || !producedCheck.ok || producedCheck.value === null) {
      // Nothing was sent, so everything typed stays (design 12.4). The F-7 sentence is the same for every field, so the
      // message area lists each different message once (decision #317 c); each field keeps its own.
      setProblem(failedCheck === null ? null : { ...failedCheck, messages: [...new Set(failedCheck.messages)] });
      return;
    }
    setProblem(null);
    // Design 16.9: the reason is "omitted when empty". Blank (only spaces) counts as empty, as the API judges it
    // (design 2.6: trimmed first, blank is not given); otherwise it is sent as typed and the API trims it.
    setPending({ produced: producedCheck.value, lines, reason: reason.trim() === '' ? undefined : reason });
    dialog.open();
  }

  const complete = useSubmit(() => (pending === null ? null : sendCompletion(pending)));

  async function sendCompletion({ produced: producedQuantity, lines, reason: sentReason }: PendingCompletion) {
    // AC-43.3, design 16.9: `producedQuantity`, one `{ itemId, leftover }` per line in line order, and `reason`. The
    // quantities are the typed digits, written into the JSON as they are, never through a JavaScript number
    // (architecture 16). An undefined reason is left out of the body (src/api/productionOrders.ts).
    const body: CompleteOrderRequest = {
      producedQuantity,
      lines: lines.map(({ line, leftover }) => ({ itemId: line.itemId, leftover })),
      reason: sentReason,
    };
    const result = await completeOrder(order.number, body);
    if (!result.ok) {
      // AC-43.4, F-1, design 12.5: in the dialog, which stays open; copied to the form when it is closed.
      // `rowForPosition` turns the API's `lines[0].leftover` (the body's first line) into that line's row.
      dialog.showFailure(
        failureProblem(result.failure, formFields, { rowForPosition: body.lines.map((line) => line.itemId) }),
      );
      return 'done' as const;
    }
    const saved = result.data;
    const path = orderPath(saved.number);
    // F-4, design 18.5: "Order #12 is now Completed.", naming the status the API answered with, in the design's words.
    // Handed just before the navigation, to the path it goes to (decision #300). Design 12.1, architecture 17: the
    // detail replaces the form's history entry, so Back never returns to a form whose order has been completed.
    handFlashBanner(path, `${orderText(saved.number)} is now ${statusWords('production-order', saved.status)}.`);
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // Design 12.4, 12.5: the form's own failed check, or else a refusal copied from the dialog when it was closed. Shown
  // at the top and under the fields and rows it names.
  const shownProblem = problem ?? dialog.screenProblem;
  // Each row's messages, worked out only when the problem changes, so a row's list is the same object from one draw to
  // the next and its `memo` can skip it.
  const rowErrors = useMemo(() => {
    const byItem = new Map<number, readonly string[]>();
    for (const line of order.lines) {
      const messages = [
        ...(shownProblem?.fields[itemField(line.itemId)] ?? []),
        ...(shownProblem?.fields[leftoverField(line.itemId)] ?? []),
      ];
      if (messages.length > 0) {
        byItem.set(line.itemId, messages);
      }
    }
    return byItem;
  }, [shownProblem, order.lines]);

  return (
    <>
      {/* Design 12.4: the message area under the title. */}
      <MessageArea problem={shownProblem} />
      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead.
          `form--lines`: the line table may be up to 880 px wide while the fields stay at 640 px (design 20.3). */}
      <form className="form form--lines" noValidate onSubmit={checkAndConfirm}>
        <Field
          id={producedField}
          label={producedQuantityLabel}
          inputMode="decimal"
          autoComplete="off"
          unit={order.unit}
          value={produced}
          onChange={setProduced}
          errors={shownProblem?.fields[producedField]}
        />
        <p className="lead-text">{completeInstructionsText}</p>
        {/* Mockup new-sales-order.html: a line table among fields sits in `field lines`, which spaces it from the
            Reason below like any field, and keeps the table's full 880 px (the 640 px limit skips `.lines`). A plain
            div, not the mockup's fieldset: the table's caption already names it, and a legend would repeat it. */}
        <div className="field lines">
          <LineTable caption={`Materials for ${orderInSentence(order.number)}`} columns={completeTableColumns}>
            {order.lines.map((line, index) => (
              <LeftoverRow
                key={line.itemId}
                line={line}
                index={index}
                value={leftovers[index] ?? ''}
                errors={rowErrors.get(line.itemId)}
                stockRow={stock.get(line.itemId)}
                onChange={changeLeftover}
              />
            ))}
          </LineTable>
        </div>
        <Field
          id={reasonField}
          label={reasonLabel}
          hint={reasonHint}
          multiline
          value={reason}
          onChange={setReason}
          errors={shownProblem?.fields[reasonField]}
        />
        <div className="form-actions">
          {/* Not a BusyButton: it sends nothing, it only opens the dialog (F-5), whose confirm button is the busy one. */}
          <button className="btn btn--primary" type="submit">
            {completeOrderButtonText}
          </button>
        </div>
      </form>

      {dialog.isOpen && pending !== null ? (
        <Dialog
          // AC-43.3, design 18.6: "Complete order #12 with 1,001 Bag produced?", the produced quantity repeated as typed
          // (F-7: thousands commas, at most 3 decimals shown) with the product's unit, which is API text.
          title={
            <>
              {completeOrderTitle(order.number)} with <Quantity value={pending.produced.digits} unit={order.unit} />{' '}
              produced?
            </>
          }
          description={completeDialogText}
          confirmLabel={completeOrderButtonText}
          busy={complete.busy}
          problem={dialog.problem}
          onConfirm={complete.run}
          onGoBack={dialog.goBack}
        >
          {/* AC-43.3, design 16.9: each material and its leftover, "Cheese 4 kg", rounded to 3 decimals for display
              only (F-7); the typed digits themselves are what is sent. */}
          <DataTable
            caption={leftoverTableCaption}
            columns={dialogTableColumns}
            rows={pending.lines}
            rowKey={(row) => row.line.itemId}
          />
        </Dialog>
      ) : null}
    </>
  );
}

/** AC-43.3, design 16.9: the dialog table's columns, Material and Leftover. */
const dialogTableColumns: readonly DataTableColumn<LineLeftover>[] = [
  {
    key: 'material',
    header: completeDialogColumns.material,
    lead: true,
    cell: (row) => <SafeText text={row.line.itemName} />,
  },
  {
    key: 'leftover',
    header: completeDialogColumns.leftover,
    numeric: true,
    cell: (row) => <Quantity value={row.leftover.digits} unit={row.line.unit} />,
  },
];

// ---------------------------------------------------------------------------------------------------------------------
// The line table.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * AC-43.1, design 16.9, 20.3: the three columns of the shared line table (src/components/LineTable.tsx): a table at
 * desktop and tablet width, one block per material on a phone, where each figure shows its heading above it
 * ("Production storage now" over "1,020 kg"). "Leftover" has the id its inputs are named by.
 */
const completeTableColumns: readonly LineTableColumn[] = [
  { key: 'material', header: completeColumns.material },
  { key: 'storage', header: completeColumns.storage, numeric: true },
  { key: 'leftover', header: completeColumns.leftover, id: leftoverColumnId },
];

/** The props of {@link LeftoverRow}. */
interface LeftoverRowProps {
  readonly line: ProductionOrderLine;
  /** The row's place in the order's lines. */
  readonly index: number;
  /** What is typed in its input. */
  readonly value: string;
  /** Its messages from a failed check or a refusal, if any. */
  readonly errors: readonly string[] | undefined;
  /** Its material's stock, or undefined when it could not be read. */
  readonly stockRow: StockRow | undefined;
  /** Called with the row's place and the new text at each change. */
  readonly onChange: (index: number, text: string) => void;
}

/**
 * AC-43.1, design 16.9, 20.3: one row. The material (the row's lead cell: bold, and the block's heading on a phone),
 * its production storage stock now in its unit ("-", read as "none", when it could not be read), then the input with
 * the unit beside it and its message under it. Each cell carries its heading in `data-label`, shown above it on a
 * phone.
 *
 * The input is named by the column heading plus the material (`aria-labelledby`, design 19), so a screen reader hears
 * "Leftover Cheese", and is described by its message, then its unit, as `Field` describes a quantity.
 *
 * `memo` (React skips a row whose props are the same objects as at the last draw) keeps a key press to one row on a
 * long order, as Send materials' rows do (decision #322 i).
 */
const LeftoverRow = memo(function LeftoverRow({ line, index, value, errors, stockRow, onChange }: LeftoverRowProps) {
  const { itemId, unit } = line;
  const inputId = leftoverInputId(itemId);
  const errorId = `${inputId}-error`;
  const unitId = `${inputId}-unit`;
  const invalid = errors !== undefined && errors.length > 0;
  return (
    <tr role="row">
      <td role="cell" className="lead" id={materialCellId(itemId)} data-label={completeColumns.material}>
        <SafeText text={line.itemName} />
      </td>
      {/* AC-43.1: the material's production storage stock now, read when the form opened (decision #232). */}
      <td role="cell" className="n" data-label={completeColumns.storage}>
        {stockRow !== undefined ? <Quantity value={stockRow.productionStorage} unit={unit} /> : <NoValue />}
      </td>
      <td role="cell" className="wide" data-label={completeColumns.leftover}>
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
            aria-labelledby={`${leftoverColumnId} ${materialCellId(itemId)}`}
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
