/**
 * Request extra material (US-45: AC-45.1 to AC-45.3; US-16: AC-16.1 to AC-16.3; design 16.10, 12.4, 12.5, 12.7, 18,
 * 19, 20.3; PRD F-1, F-3, F-4, F-5, F-7; decisions #214, #328), at `/production-orders/:number/request-material`, for
 * Production and Manager users.
 *
 * Top to bottom: the back link "Back to order #12"; the title "Request extra material for order #12"; the message
 * area; the line "Enter an amount only for the materials you need."; the line table, one row per material on the order
 * with its unit and an empty "Requested amount"; "Reason" with its hint; then "Request material", which sends at once.
 * There is no dialog: a request only creates a record, which a Manager still has to approve before any material moves
 * (F-5 lists the actions that ask first; this is not one of them). On success the order's detail opens in place of the
 * form, with the banner "Complementary order #3 is waiting for approval." and #3 PendingApproval among its
 * complementary orders.
 *
 * Only the filled rows are sent (AC-45.1: "Rows left empty are not requested."), so the body's line `i` is not the
 * screen's row `i`. The API names a line's problem by its body position (`lines[0].requestedAmount`); the screen keeps
 * the map from body position to row and files each message under the row that was sent there (design 12.4, 16.10).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document title
 * "Request extra material for order #12". The frame has already checked the address and the user's roles before this
 * is drawn (src/app/ScreenGate.tsx). The screen reads the checked number with `useRecordNumber()`
 * (src/app/screenParams.tsx), never React Router's `useParams()`, which gives the address as typed ("012" for "12").
 */
import { memo, useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  readProductionOrder,
  requestExtraMaterial,
  type ExtraMaterialLineRequest,
  type ExtraMaterialRequest,
  type ProductionOrder,
  type ProductionOrderLine,
} from '../../api/productionOrders';
import { RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, handFlashBanner, useBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field } from '../../components/Field';
import { LineInputCell } from '../../components/LineInputCell';
import { LineTable, type LineTableColumn } from '../../components/LineTable';
import {
  checkDecimal,
  checkRequired,
  checksProblem,
  failureProblem,
  type FieldMessage,
  type FormProblem,
} from '../../components/formChecks';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { SafeText } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { reasonLabel, reasonRequiredText } from './ProductionOrderScreen';
import { backToOrderText, orderInSentence, orderPath } from './ProductionOrdersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.10, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.10: the title (the route table gives the document title the same words). */
export function requestMaterialTitle(number: number): string {
  return `Request extra material for ${orderInSentence(number)}`;
}

/** Design 16.10, decision #214: what the address shows for an order that is not InProduction, under the back link. */
export const onlyInProductionText = 'Extra material can be requested only while the order is in production.';

/** AC-45.1, design 16.10: the line above the table. */
export const requestInstructionsText = 'Enter an amount only for the materials you need.';

/** AC-45.1, design 16.10, 18.7: the reason's hint (the API's limit, and who reads it). */
export const requestReasonHint = 'Up to 500 characters. The Manager reads it before deciding.';

/** Design 16.10, 18.2: the send button (primary). */
export const requestMaterialButtonText = 'Request material';

/** AC-45.2, design 18.3: every row left empty. Nothing is sent. */
export const atLeastOneAmountText = 'Enter an amount for at least one material.';

/** AC-45.1, design 16.10, 18.5: the banner on the order's detail after the request, "Complementary order #3 ...". */
export function waitingForApprovalText(complementaryNumber: number): string {
  return `Complementary order #${complementaryNumber} is waiting for approval.`;
}

/** AC-45.1, design 16.10: the line table's column headings, in order. */
export const requestColumns = {
  material: 'Material',
  unit: 'Unit',
  amount: 'Requested amount',
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Field names and ids.
// ---------------------------------------------------------------------------------------------------------------------

/** Design 12.4: the API's key for the reason, also the field's id, so "Reason is required." from the API lands there. */
const reasonField = 'reason';

/**
 * Design 12.4: the API's key for the list as a whole ("At least one line is required."). No field shows it, so it is in
 * the message area only; the screen's own AC-45.2 check is filed under it for the same reason.
 */
const linesField = 'lines';

/**
 * Design 12.4: the field names of a row, by the API's keys with the line's material id in place of its body position.
 * An item is on an order once (AC-13.1, AC-08.2), so the material id names the row for as long as the form is open, as
 * on Send materials (decision #322 c). A refusal's body positions are turned into these ids with `rowForPosition`.
 */
function amountField(itemId: number): string {
  return `lines[${itemId}].requestedAmount`;
}
function itemField(itemId: number): string {
  return `lines[${itemId}].itemId`;
}

/** Design 19: the id of the "Requested amount" heading, which names every input with the row's material. */
const amountColumnId = 'request-col-amount';

/** The id of a row's material cell ("Cheese"), the second half of its input's name. */
function materialCellId(itemId: number): string {
  return `material-${itemId}`;
}

/** The id and name of a row's input (its message adds "-error"). */
function amountInputId(itemId: number): string {
  return `amount-${itemId}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The Request extra material screen (design 16.10). The form's rules are in {@link RequestForm}.
 *
 * - Design 12.11: while the order loads, "Loading production order..."; a failed read, its message and Try again.
 * - F-12, AC-40.7: a `404` shows 16.34, "Order not found", the API's "Order #99 not found." and "See all production
 *   orders".
 * - Design 16.10, decision #214: an order that is not InProduction shows "Extra material can be requested only while
 *   the order is in production." under the back link to the order, and no form.
 */
export function RequestMaterialScreen() {
  // Decision #300, #322 g and the T-055 brief: called first, unconditionally, before any early return. This screen
  // never shows a banner of its own (a success leaves it at once), but taking the flash here drops any that was handed
  // to another address and not shown, so it cannot turn up later.
  const banner = useBanner();
  const number = useRecordNumber();

  // Design 16.10: `GET /production-orders/{number}` for the materials, only the order's own lines (AC-16.3). Read once
  // when the screen opens: a form has no Refresh (design 12.6), so the rows are never refilled under the user's typing.
  // No stock is read: this form shows none.
  const load = useCallback(() => readProductionOrder(number), [number]);
  const read = useApiRead(load);
  const { state } = read;
  const order = state.kind === 'loaded' ? state.data : null;

  // F-12, design 16.34: the order read answered 404.
  if (state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404) {
    return <RecordNotFoundScreen record="production-order" message={state.failure.detail} />;
  }

  return (
    <>
      {/* Design 16.10: the back link to the order's detail, also the "link back" for an order not InProduction. */}
      <Link className="back" to={orderPath(number)}>
        {backToOrderText(number)}
      </Link>
      <div className="page-head">
        <h1 className="title">{requestMaterialTitle(number)}</h1>
      </div>
      <BannerArea slot={banner} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="production order" />
      {order !== null && order.status !== 'InProduction' ? <p>{onlyInProductionText}</p> : null}
      {order !== null && order.status === 'InProduction' ? <RequestForm order={order} /> : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The form.
// ---------------------------------------------------------------------------------------------------------------------

/** The props of {@link RequestForm}. */
interface RequestFormProps {
  /** An InProduction order. */
  readonly order: ProductionOrder;
}

/**
 * Design 16.10: the form.
 *
 * - AC-45.1: one row per material on the order (only those, AC-16.3) with its unit and an empty "Requested amount",
 *   and a required reason with the hint "Up to 500 characters. The Manager reads it before deciding.". Rows left empty
 *   are not sent: the body holds one `{ itemId, requestedAmount }` per filled row, in row order, each amount the typed
 *   digits (an `ExactDecimal`), and the reason as typed (the API trims it).
 * - AC-45.2: with every row empty, "Enter an amount for at least one material." in the message area, and nothing is
 *   sent. Design 16.10: a blank reason shows "Reason is required." under Reason; F-7 on the filled rows ("Enter a
 *   number such as 995 or 995.5." under the row). Zero, decimal places and the maximum are the API's (AC-16.3).
 * - F-3: while the request runs, "Request material" is busy and further presses send nothing. F-4, AC-45.1: on
 *   success (`201`) the order's detail replaces the form (the form's history entry is replaced) with "Complementary
 *   order #3 is waiting for approval.".
 * - AC-45.3, F-1: a refusal shows "Nothing was changed." and the API's message word for word at the top of the form
 *   (focused), and each field message under the reason or the row the API names, by the body-position-to-row map;
 *   every input stays.
 */
function RequestForm({ order }: RequestFormProps) {
  // `useNavigate` is React Router's hook for changing the address from code, here after the request.
  const navigate = useNavigate();
  // What is typed in each row, by its place in the order's lines, unchanged (F-7 is checked when the form is sent).
  const [amounts, setAmounts] = useState<readonly string[]>(() => order.lines.map(() => ''));
  const [reason, setReason] = useState('');
  // The form's own failed checks, or the API's refusal.
  const [problem, setProblem] = useState<FormProblem | null>(null);

  // Every field a refusal may name: `fieldErrors` keeps only these (design 12.4). Any other key (`lines`) shows in the
  // message area only, which already holds the whole `detail`.
  const formFields = useMemo(
    () => [reasonField, ...order.lines.flatMap((line) => [itemField(line.itemId), amountField(line.itemId)])],
    [order.lines],
  );

  // One function for every row, kept between draws, so a row that did not change is not drawn again when another row
  // is typed in (see RequestRow's `memo`), as on Send materials.
  const changeAmount = useCallback((index: number, text: string) => {
    setAmounts((current) => current.map((typed, at) => (at === index ? text : typed)));
  }, []);

  const submit = useSubmit(() => {
    // Design 12.4: the front end's own checks, in the order of the form (the rows in line order, then the reason).
    const checks: FieldMessage[] = [];
    const lines: ExtraMaterialLineRequest[] = [];
    order.lines.forEach((line, index) => {
      // AC-45.1: an empty row is simply not requested (no required message). F-7 on a filled row.
      const amount = checkDecimal(amountField(line.itemId), amounts[index] ?? '');
      if (!amount.ok) {
        checks.push(amount.problem);
      } else if (amount.value !== null) {
        lines.push({ itemId: line.itemId, requestedAmount: amount.value });
      }
    });
    // AC-45.2: every row empty (spaces count as empty, as `checkDecimal` judges them). A row with text that is not a
    // number is not empty: it has its own F-7 message.
    if (amounts.every((typed) => typed.trim() === '')) {
      checks.push({ field: linesField, message: atLeastOneAmountText });
    }
    // Design 16.10, 12.4: "Reason is required.", the API's own sentence; blank means empty or only spaces (design 2.6).
    const reasonCheck = checkRequired(reasonField, reason, reasonRequiredText);
    if (reasonCheck !== null) {
      checks.push(reasonCheck);
    }
    const failedCheck = checksProblem(checks);
    if (failedCheck !== null) {
      // Nothing was sent, so everything typed stays (design 12.4). The F-7 sentence is the same for every row, so the
      // message area lists each different message once (decision #317 c); each row keeps its own.
      setProblem({ ...failedCheck, messages: [...new Set(failedCheck.messages)] });
      return null;
    }
    return send({ reason, lines });
  });

  async function send(body: ExtraMaterialRequest) {
    // Design 16.10: `POST /production-orders/{number}/complementary-orders` with the reason and the filled rows. The
    // amounts are the typed digits, written into the JSON as they are, never through a JavaScript number
    // (architecture 16).
    const result = await requestExtraMaterial(order.number, body);
    if (!result.ok) {
      // AC-45.3, F-1, design 12.4: the API's message word for word at the top, each field message under its field.
      // Design 16.10: only the filled rows were sent, so the body's line `i` is the row of the `i`th sent line, not
      // the `i`th row on screen. `rowForPosition` turns `lines[0].requestedAmount` into that row's key.
      setProblem(failureProblem(result.failure, formFields, { rowForPosition: body.lines.map((line) => line.itemId) }));
      return 'done' as const;
    }
    const path = orderPath(order.number);
    // F-4, AC-45.1, design 18.5: "Complementary order #3 is waiting for approval.", with the number the API gave it.
    // Handed just before the navigation, to the path it goes to (decision #300). Design 12.1, architecture 17: the
    // detail replaces the form's history entry, so Back never returns to a form whose request has been made.
    handFlashBanner(path, waitingForApprovalText(result.data.number));
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // Each row's messages, worked out only when the problem changes, so a row's list is the same object from one draw to
  // the next and its `memo` can skip it.
  const rowErrors = useMemo(() => {
    const byItem = new Map<number, readonly string[]>();
    for (const line of order.lines) {
      const messages = [
        ...(problem?.fields[itemField(line.itemId)] ?? []),
        ...(problem?.fields[amountField(line.itemId)] ?? []),
      ];
      if (messages.length > 0) {
        byItem.set(line.itemId, messages);
      }
    }
    return byItem;
  }, [problem, order.lines]);

  return (
    <>
      {/* Design 12.4: the message area under the title. */}
      <MessageArea problem={problem} />
      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead.
          `form--lines`: the line table may be up to 880 px wide while the fields stay at 640 px (design 20.3). */}
      <form className="form form--lines" noValidate onSubmit={submit.onSubmit}>
        <p className="lead-text">{requestInstructionsText}</p>
        {/* As on Complete order (decision #327 e): `field lines` spaces the table from the Reason below like any field
            and keeps its full width. */}
        <div className="field lines">
          <LineTable caption={`Materials for ${orderInSentence(order.number)}`} columns={requestTableColumns}>
            {order.lines.map((line, index) => (
              <RequestRow
                key={line.itemId}
                line={line}
                index={index}
                value={amounts[index] ?? ''}
                errors={rowErrors.get(line.itemId)}
                onChange={changeAmount}
              />
            ))}
          </LineTable>
        </div>
        <Field
          id={reasonField}
          label={reasonLabel}
          hint={requestReasonHint}
          multiline
          value={reason}
          onChange={setReason}
          errors={problem?.fields[reasonField]}
        />
        <div className="form-actions">
          <BusyButton busy={submit.busy} type="submit" variant="primary">
            {requestMaterialButtonText}
          </BusyButton>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The line table.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * AC-45.1, design 16.10, 20.3: the three columns of the shared line table (src/components/LineTable.tsx): a table at
 * desktop and tablet width, one block per material on a phone. "Requested amount" has the id its inputs are named by.
 */
const requestTableColumns: readonly LineTableColumn[] = [
  { key: 'material', header: requestColumns.material },
  { key: 'unit', header: requestColumns.unit },
  { key: 'amount', header: requestColumns.amount, id: amountColumnId },
];

/** The props of {@link RequestRow}. */
interface RequestRowProps {
  readonly line: ProductionOrderLine;
  /** The row's place in the order's lines. */
  readonly index: number;
  /** What is typed in its input. */
  readonly value: string;
  /** Its messages from a failed check or a refusal, if any. */
  readonly errors: readonly string[] | undefined;
  /** Called with the row's place and the new text at each change. */
  readonly onChange: (index: number, text: string) => void;
}

/**
 * AC-45.1, design 16.10, 20.3: one row. The material (the row's lead cell: bold, and the block's heading on a phone),
 * its unit, then the shared input cell (src/components/LineInputCell.tsx) with its message under it. The unit has its
 * own column here (design 16.10), so the input cell draws none beside the input. The input is named by the column
 * heading plus the material (`aria-labelledby`, design 19): "Requested amount Cheese".
 *
 * `memo` (React skips a row whose props are the same objects as at the last draw) keeps a key press to one row on a
 * long order, as Send materials' rows do (decision #322 i).
 */
const RequestRow = memo(function RequestRow({ line, index, value, errors, onChange }: RequestRowProps) {
  const { itemId } = line;
  return (
    <tr role="row">
      <td role="cell" className="lead" id={materialCellId(itemId)} data-label={requestColumns.material}>
        <SafeText text={line.itemName} />
      </td>
      <td role="cell" data-label={requestColumns.unit}>
        <SafeText text={line.unit} />
      </td>
      <LineInputCell
        id={amountInputId(itemId)}
        header={requestColumns.amount}
        headingId={amountColumnId}
        rowNameId={materialCellId(itemId)}
        value={value}
        onChange={(text) => onChange(index, text)}
        errors={errors}
      />
    </tr>
  );
});
