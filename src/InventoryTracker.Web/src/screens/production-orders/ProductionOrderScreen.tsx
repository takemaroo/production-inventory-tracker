/**
 * Production order, the detail (US-40: AC-40.2 to AC-40.7; US-44: AC-44.1 to AC-44.3; F-11, F-12; design 16.7, 12.5,
 * 12.10, 12.11; the detail pattern of design/mockups/complementary-order.html), at `/production-orders/:number` for
 * Warehouse, Production and Manager users.
 *
 * Top to bottom: the back link "Back to production orders"; the title "Order #12" with its status badge and the
 * sub-line "Shredded cheese 1 kg bag, 1,000 Bag ordered"; the actions the status and the user's roles allow, then
 * Refresh; the banner and the message area; the Order panel (facts); the Materials panel with one block per order line;
 * the order's complementary orders; and its history. Cancel order opens the F-5 dialog with a required reason.
 *
 * Every figure on this screen is the API's (PRD row 70, F-7): the estimate, the ranges, every variance and the "above
 * tolerance" verdict arrive worked out, and are only printed here through src/format/ and the `Quantity` component.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Order #12". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx). The screen reads the checked number with `useRecordNumber()` (src/app/screenParams.tsx),
 * never React Router's `useParams()`, which gives the address as typed ("012" instead of "12").
 */
import { Fragment, useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  cancelOrder,
  readProductionOrder,
  type LinkedComplementaryOrder,
  type OrderHistoryEntry,
  type OrderStatus,
  type ProductionOrder,
  type ProductionOrderLine,
} from '../../api/productionOrders';
import { canOpen } from '../../app/access';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, useBanner } from '../../components/Banner';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, useDialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { checkRequired, checksProblem, failureProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { Quantity, QuantityRange, SafeText } from '../../components/SafeText';
import { AboveToleranceBadge, StatusBadge, statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import type { ApiNumber } from '../../api/json';
import { ValueOrNone } from '../../format/NoValue';
import { formatPercent, formatSignedPercent } from '../../format/numbers';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { useSession } from '../../session/SessionContext';
import { backToProductionOrdersText, orderPath, orderText, productionOrdersListPath } from './ProductionOrdersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// F-11: which actions an order offers, by its status and the user's roles.
// ---------------------------------------------------------------------------------------------------------------------

/** The four actions an order can offer (AC-40.6). Each opens a form, except cancel, which opens a dialog. */
export type OrderAction = 'send' | 'complete' | 'request' | 'cancel';

/** Design 18.2: each action's button text. */
export const orderActionText: Readonly<Record<OrderAction, string>> = {
  send: 'Send materials',
  complete: 'Complete order',
  request: 'Request extra material',
  cancel: 'Cancel order',
};

/** The actions that open a form at an address of their own (design 12.1); cancel opens a dialog instead. */
type FormAction = Exclude<OrderAction, 'cancel'>;

/** Design 12.1: the form each action opens, under the order's address: `/production-orders/12/send`. */
const actionPaths: Readonly<Record<FormAction, string>> = {
  send: 'send',
  complete: 'complete',
  request: 'request-material',
};

/** Design 12.1: the address of the form an action opens for order `number`. */
function actionAddress(action: FormAction, number: number): string {
  return `${orderPath(number)}/${actionPaths[action]}`;
}

/**
 * PRD 4.2 (AC-21.6): only a Manager may cancel an order. Cancel opens a dialog, not a screen, so the route table has no
 * address to ask about it; this is the one action whose roles are written out here.
 */
const cancelRoles: readonly Role[] = ['Manager'];

/**
 * AC-40.6, design 16.7: the actions each status allows, the primary one first. A Created order can be sent or
 * cancelled (US-15, US-21); an order in production can be completed, given extra material, or cancelled (US-19, US-16,
 * US-21); Completed and Cancelled are final, so they offer nothing.
 */
const statusActions: Readonly<Record<OrderStatus, { readonly primary: OrderAction | null; readonly secondary: readonly OrderAction[] }>> = {
  Created: { primary: 'send', secondary: ['cancel'] },
  InProduction: { primary: 'complete', secondary: ['request', 'cancel'] },
  Completed: { primary: null, secondary: [] },
  Cancelled: { primary: null, secondary: [] },
};

/** What {@link offeredActions} gives the title row. */
export interface OfferedActions {
  /** The one primary action, or null when the user may not take it (or the status has none). */
  readonly primary: OrderAction | null;
  /** The secondary actions the user may take, in the design's order. */
  readonly secondary: readonly OrderAction[];
}

/**
 * F-11, AC-40.6, design 12.10 and 16.7: the actions to show for order `number` in `status` to a user with `roles`. A
 * control is shown only when the status allows the action and at least one of the user's roles allows it (a user with
 * several roles gets every action any of them allows). A user who may take only the secondary actions sees them as
 * secondary buttons, with no primary. The API still checks every request (F-11); a refusal is shown by F-1.
 *
 * Who may open Send materials, Complete order and Request extra material is the route table's answer (`canOpen`,
 * src/app/access.ts, the same rule that guards those screens; PRD 4.2: send W, M; complete and request P, M), so a
 * button never leads to "Not allowed" and the roles are written in one place only.
 */
export function offeredActions(number: number, status: OrderStatus, roles: readonly Role[]): OfferedActions {
  const allows = (action: OrderAction) =>
    action === 'cancel'
      ? cancelRoles.some((role) => roles.includes(role))
      : canOpen(roles, actionAddress(action, number));
  const { primary, secondary } = statusActions[status];
  return {
    primary: primary !== null && allows(primary) ? primary : null,
    secondary: secondary.filter(allows),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.7, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.7: the facts panel's heading. */
export const orderPanelTitle = 'Order';

/** Design 16.7: the lines panel's heading. */
export const materialsTitle = 'Materials';

/** Design 16.7: the heading of the complementary orders table. */
export const complementaryOrdersTitle = 'Complementary orders';

/** Design 16.7, 18.4: in place of the complementary orders table when there are none. */
export const noComplementaryOrdersText = 'No complementary orders for this order.';

/** Design 16.7: the heading of the history table. */
export const historyTitle = 'History';

/** AC-40.3, design 16.7: the estimate group's heading, word for word. */
export const estimateTitle = 'Estimate (recalculated each time the order is opened)';

/** AC-40.4, design 16.7: a completed line's percentage when the API could not work one out (decision #49). */
export const notApplicableText = 'n/a';

/** AC-44.1, design 16.7, 18.6: the cancel dialog's body. */
export const cancelCannotBeUndoneText = 'This cannot be undone.';

/** AC-44.2, design 16.7, 18.6: the cancel dialog's extra sentence for an order in production (AC-21.3). */
export const materialStaysText = 'Material already sent stays in production storage as leftover.';

/** AC-44.1, design 16.7: the reason field's label. */
export const reasonLabel = 'Reason';

/** AC-44.1, design 16.7: the hint under the reason field (the API's limit, and where the reason is shown). */
export const reasonHint = 'Up to 500 characters. Shown in the order history.';

/** AC-44.1, design 12.4, 18.3: a blank reason, in the API's own words (design 7.2). */
export const reasonRequiredText = 'Reason is required.';

/** The dialog's one field, by the API's name (design 5.7), so a refusal's `errors.reason` lands under it. */
type CancelField = 'reason';
const cancelFields: readonly CancelField[] = ['reason'];

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What the screen shows: the order, and `source`, the read's answer it came from. When the read answers again
 * (Refresh), the newer order replaces it; after a cancel it is the order as the API returned it (F-4).
 */
interface Shown {
  readonly source: ProductionOrder | null;
  readonly order: ProductionOrder | null;
}

/**
 * The Production order screen (design 16.7).
 *
 * - AC-40.2: every value of AC-14.2, "-" (read as "none") where it is not known yet.
 * - AC-40.3: while the order is Created, each line's "Estimate (recalculated each time the order is opened)".
 * - AC-40.4: "Above tolerance" beside a completed line's percentage that the API flags, also when the percentage is
 *   "n/a".
 * - AC-40.5: examples A and B read exactly as the PRD writes them (the figures are the API's, printed by F-7).
 * - AC-40.6, F-11: the actions the status and the roles allow (see {@link offeredActions}), Refresh always.
 * - AC-40.7, F-12: an unknown number shows 16.34, "Order not found", the API's "Order #99 not found." and "See all
 *   production orders".
 * - AC-44.1 to AC-44.3: Cancel order opens the F-5 dialog with a required reason; a blank reason is refused in the
 *   dialog; on success the detail shows the order Cancelled with its reason and "Order #12 is now Cancelled."; a
 *   refusal stays in the dialog (and is copied to the screen when it closes).
 */
export function ProductionOrderScreen() {
  // Decision #300: called first, unconditionally, before any early return, so a flash handed by the order forms (new,
  // send, complete, request; T-052 to T-055) is taken on this screen's first draw.
  const banner = useBanner();
  const number = useRecordNumber();
  const roles = useSession()?.roles ?? [];

  // Design 16.7: `GET /production-orders/{number}`, read when the screen opens and again only on Refresh (F-14). A
  // Created order's estimate is worked out afresh by the API on each read (AC-40.3).
  const load = useCallback(() => readProductionOrder(number), [number]);
  const read = useApiRead(load);
  const { state } = read;
  const loaded = state.kind === 'loaded' ? state.data : null;

  // A newer answer of the read replaces what is shown (adjusting state while drawing, as src/screens/units/
  // UnitScreen.tsx does: React draws again at once, before anything reaches the screen).
  const [shown, setShown] = useState<Shown>({ source: loaded, order: loaded });
  let current = shown;
  if (loaded !== null && shown.source !== loaded) {
    current = { source: loaded, order: loaded };
    setShown(current);
  }
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale order is shown.
  const order = loaded !== null ? current.order : null;

  const cancelDialog = useDialog();
  const [reason, setReason] = useState('');

  const cancel = useSubmit(() => {
    if (order === null) {
      return null;
    }
    // AC-44.1, design 12.5: a blank reason shows "Reason is required." under the field and in the dialog's message
    // area, and nothing is sent. Every other rule (the 500 characters, the status) is the API's.
    const failedCheck = checksProblem<CancelField>([checkRequired('reason', reason, reasonRequiredText)]);
    if (failedCheck !== null) {
      cancelDialog.showCheck(failedCheck);
      return null;
    }
    return sendCancel(order.number, reason);
  });

  async function sendCancel(orderNumber: number, typedReason: string) {
    // The reason is sent as typed; the API trims it and stores it trimmed (design 2.6).
    const result = await cancelOrder(orderNumber, typedReason);
    if (!result.ok) {
      // AC-44.3, F-1, design 12.5: "Nothing was changed." and the API's message word for word, in the dialog, which
      // stays open with the reason typed (for example "Order #12 is completed and cannot be cancelled." when someone
      // else completed it meanwhile). It is copied to the screen's message area when the dialog is closed.
      cancelDialog.showFailure(failureProblem(result.failure, cancelFields));
      return 'done' as const;
    }
    const saved = result.data;
    // AC-44.1, F-4: the detail now shows the order as the API returned it, Cancelled with the reason, and no action
    // (a Cancelled order offers none, AC-40.6).
    setShown((previous) => ({ source: previous.source, order: saved }));
    cancelDialog.close();
    // Design 18.5: "Order #12 is now Cancelled.", naming the status the API answered with, in the design's words.
    banner.show(`${orderText(saved.number)} is now ${statusWords('production-order', saved.status)}.`);
    return 'done' as const;
  }

  function openCancel() {
    // Each time the dialog opens, its reason starts empty (useDialog clears its messages the same way).
    setReason('');
    cancelDialog.open();
  }

  // F-12, AC-40.7, design 16.34: the read answered 404 (no such order).
  if (state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404) {
    return <RecordNotFoundScreen record="production-order" message={state.failure.detail} />;
  }

  const actions = order !== null ? offeredActions(order.number, order.status, roles) : { primary: null, secondary: [] };

  /** One action as its control: a link to its form, or the button that opens the cancel dialog. */
  function actionControl(action: OrderAction, variant: 'primary' | 'secondary', orderNumber: number) {
    const className = `btn btn--${variant}`;
    if (action === 'cancel') {
      return (
        <button key={action} className={className} type="button" onClick={openCancel}>
          {orderActionText.cancel}
        </button>
      );
    }
    return (
      <Link key={action} className={className} to={actionAddress(action, orderNumber)}>
        {orderActionText[action]}
      </Link>
    );
  }

  return (
    <>
      <Link className="back" to={productionOrdersListPath}>
        {backToProductionOrdersText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.7: "Order #12" and its status badge; the sub-line names the product and the ordered quantity.
              The space keeps the title's text "Order #12 Created" for anything that reads it as plain text; on screen the
              title's flex gap does the spacing, and a space between flex items is not drawn. */}
          <h1 className="title">
            {orderText(number)}
            {order !== null ? (
              <>
                {' '}
                <StatusBadge kind="production-order" status={order.status} />
              </>
            ) : null}
          </h1>
          {order !== null ? (
            <p className="sub">
              <SafeText text={order.finishedProductName} />, <Quantity value={order.orderedQuantity} unit={order.unit} />{' '}
              ordered
            </p>
          ) : null}
        </div>
        <div className="actions">
          {/* Design 16.7, 19: the primary action first, then the secondaries, Refresh last (F-11: only those allowed). */}
          {order !== null && actions.primary !== null ? actionControl(actions.primary, 'primary', order.number) : null}
          {order !== null ? actions.secondary.map((action) => actionControl(action, 'secondary', order.number)) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in the cancel dialog, copied here when the dialog was closed. */}
      <MessageArea problem={cancelDialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="production order" />

      {order !== null ? (
        <>
          <OrderFacts order={order} />
          <section className="panel" aria-labelledby="materials-heading">
            <h2 className="h2" id="materials-heading">
              {materialsTitle}
            </h2>
            {/* Design 16.7: one block per order line, in the recipe's line order. An item is on an order once (the
                order copies its lines from the recipe, AC-13.1, and a recipe never has the same raw item twice,
                AC-08.2), so its id tells the blocks apart. */}
            {order.lines.map((line) => (
              <OrderLineBlock key={line.itemId} line={line} productUnit={order.unit} />
            ))}
          </section>
          <ComplementaryOrders order={order} />
          <History order={order} />
        </>
      ) : null}

      {cancelDialog.isOpen && order !== null ? (
        <Dialog
          // AC-44.1, design 16.7, 18.6: "Cancel order #12 for 1,000 Bag of Shredded cheese 1 kg bag?", the product's
          // name and the unit as API text (design 12.8).
          title={
            <>
              Cancel order #{order.number} for <Quantity value={order.orderedQuantity} unit={order.unit} /> of{' '}
              <SafeText text={order.finishedProductName} />?
            </>
          }
          // AC-44.2: an order in production has had material sent, which stays in production storage (AC-21.3).
          description={
            order.status === 'InProduction' ? `${cancelCannotBeUndoneText} ${materialStaysText}` : cancelCannotBeUndoneText
          }
          confirmLabel={orderActionText.cancel}
          destructive
          busy={cancel.busy}
          problem={cancelDialog.problem}
          onConfirm={cancel.run}
          onGoBack={cancelDialog.goBack}
        >
          {/* AC-44.1, design 16.7: the reason, a text area. The dialog moves focus to it when it opens (design 12.5),
              and Enter in it adds a line rather than confirming (F-5: only the confirm button sends). */}
          <Field
            id="reason"
            label={reasonLabel}
            hint={reasonHint}
            multiline
            value={reason}
            onChange={setReason}
            errors={cancelDialog.problem?.fields.reason}
          />
        </Dialog>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The parts of the detail.
// ---------------------------------------------------------------------------------------------------------------------

/** One fact of a facts panel: the label above its value (design 17.5). `wide` takes the panel's full width. */
function Fact({ label, wide = false, children }: { readonly label: string; readonly wide?: boolean; readonly children: ReactNode }) {
  return (
    <div className={wide ? 'wide' : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * AC-40.2, design 16.7: the Order panel. Finished product; ordered quantity; status; created (time and email);
 * produced quantity; output variance ("+1 Bag, +0.10%"); the tolerance at completion ("2.00%"); and the one reason that
 * applies: the cancellation reason on a Cancelled order, otherwise the completion reason. "-" where not known yet.
 */
function OrderFacts({ order }: { readonly order: ProductionOrder }) {
  const cancelled = order.status === 'Cancelled';
  return (
    <section className="panel" aria-labelledby="order-panel-heading">
      <h2 className="h2" id="order-panel-heading">
        {orderPanelTitle}
      </h2>
      {/* Design 16.7, mockup complementary-order.html: the facts as a description list, each term with its value. */}
      <dl className="facts">
        <Fact label="Finished product">
          <SafeText text={order.finishedProductName} />
        </Fact>
        <Fact label="Ordered quantity">
          <Quantity value={order.orderedQuantity} unit={order.unit} />
        </Fact>
        <Fact label="Status">
          <StatusBadge kind="production-order" status={order.status} />
        </Fact>
        <Fact label="Created">
          {/* F-8, F-9: the local time, and the person by their email. */}
          <span className="num">{formatLocalTime(order.createdAt)}</span> by <SafeText text={order.createdBy.email} />
        </Fact>
        <Fact label="Produced quantity">
          <ValueOrNone value={order.producedQuantity} format={(value) => <Quantity value={value} unit={order.unit} />} />
        </Fact>
        <Fact label="Output variance">
          {/* AC-40.5: "+1 Bag, +0.10%", in the finished product's unit (design 5.7), both figures the API's. */}
          <ValueOrNone
            value={order.outputVariance}
            format={(value) => (
              <>
                <Quantity value={value} unit={order.unit} form="signed" />,{' '}
                <span className="num">
                  <ValueOrNone value={order.outputVariancePercent} format={formatSignedPercent} />
                </span>
              </>
            )}
          />
        </Fact>
        <Fact label="Tolerance at completion">
          {/* Design 12.7: the tolerance is not a difference, so it has no sign: "2.00%". */}
          <span className="num">
            <ValueOrNone value={order.toleranceAtCompletionPercent} format={formatPercent} />
          </span>
        </Fact>
        {/* Design 16.7: only the reason that applies. A Cancelled order's cancellation reason (AC-44.1); on every other
            order the completion reason, which stays "-" until the order is completed with leftover (AC-19.1).
            Design 12.8: reasons keep their line breaks. */}
        <Fact label={cancelled ? 'Cancellation reason' : 'Completion reason'} wide>
          <ValueOrNone
            value={cancelled ? order.cancellationReason : order.completionReason}
            format={(text) => <SafeText text={text} keepLineBreaks />}
          />
        </Fact>
      </dl>
    </section>
  );
}

/** One label and value pair of a line group (design 17.5: label left, value right-aligned). */
interface Pair {
  readonly label: string;
  readonly value: ReactNode;
}

/** Design 16.7, 17.5: one group of a line block, its title, then its label and value pairs. */
function LineGroup({ title, pairs }: { readonly title: string; readonly pairs: readonly Pair[] }) {
  return (
    <div>
      <p className="group__title">{title}</p>
      <dl className="pairs">
        {pairs.map((pair) => (
          <Fragment key={pair.label}>
            <dt>{pair.label}</dt>
            <dd>{pair.value}</dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

/** A quantity of a line in the line's unit, or "-" (read as "none") when the API has not filled it yet. */
function lineQuantity(value: ApiNumber | null, unit: string, form: 'quantity' | 'signed' = 'quantity'): ReactNode {
  return <ValueOrNone value={value} format={(known) => <Quantity value={known} unit={unit} form={form} />} />;
}

/** True when any of the values is known: the group they belong to then applies (design 17.5). */
function anyKnown(values: readonly unknown[]): boolean {
  return values.some((value) => value !== null);
}

/**
 * AC-40.2 to AC-40.5, design 16.7 and 17.5: one order line as a block. The heading names the material, its unit and
 * the amount per unit ("1 kg per Bag"); under it the groups, side by side on a desktop and stacked on a phone (the
 * stylesheet's `groups`):
 *
 * - Plan: the planned amount. Always.
 * - Estimate, only while the order is Created (the API sends `estimate` then and `null` otherwise, AC-40.3).
 * - Sent, once the order has been sent (the API fills those four figures at send, design 5.7). A Cancelled order keeps
 *   them if it was sent before it was cancelled.
 * - Result, once the order is completed (the API fills those figures at completion).
 *
 * Design 17.5: groups that do not apply yet are not shown. Inside a group that applies, a value the API sent as `null`
 * is still "-" (AC-40.2), except the completed line's percentage, which is "n/a" (AC-40.4, decision #49).
 */
function OrderLineBlock({ line, productUnit }: { readonly line: ProductionOrderLine; readonly productUnit: string }) {
  const { unit, estimate } = line;
  const sent = anyKnown([line.leftoverApplied, line.warehouseSend, line.complementarySends, line.carriedLeftover]);
  const completed = anyKnown([
    line.leftoverEntered,
    line.actualUsage,
    line.requiredForActualOutput,
    line.usageVariance,
    line.usageVariancePercent,
    line.usageVarianceAboveTolerance,
  ]);

  return (
    <div className="line">
      <div className="line__head">
        {/* Design 19: the material's name is the block's heading, under the panel's h2, so no level is skipped. */}
        <h3 className="line__name">
          <SafeText text={line.itemName} />
        </h3>
        <span className="muted">
          <SafeText text={unit} />
        </span>
        {/* Design 12.7, decision #203: an amount per unit shows up to 6 decimals, "0.015 kg per Bag". */}
        <span className="muted">
          <Quantity value={line.amountPerUnit} unit={unit} form="amount-per-unit" /> per <SafeText text={productUnit} />
        </span>
      </div>
      <div className="groups">
        <LineGroup title="Plan" pairs={[{ label: 'Planned amount', value: lineQuantity(line.plannedAmount, unit) }]} />
        {estimate !== null ? (
          <LineGroup
            title={estimateTitle}
            pairs={[
              { label: 'Leftover applied', value: lineQuantity(estimate.leftoverApplied, unit) },
              { label: 'Nominal send', value: lineQuantity(estimate.nominalSend, unit) },
              // AC-40.3: "975 to 1,015 kg", both ends the API's.
              {
                label: 'Accepted send range',
                value: <QuantityRange low={estimate.sendRangeMin} high={estimate.sendRangeMax} unit={unit} />,
              },
            ]}
          />
        ) : null}
        {sent ? (
          <LineGroup
            title="Sent"
            pairs={[
              { label: 'Leftover applied', value: lineQuantity(line.leftoverApplied, unit) },
              { label: 'Warehouse send', value: lineQuantity(line.warehouseSend, unit) },
              { label: 'Complementary sends', value: lineQuantity(line.complementarySends, unit) },
              { label: 'Carried leftover', value: lineQuantity(line.carriedLeftover, unit) },
            ]}
          />
        ) : null}
        {completed ? (
          <LineGroup
            title="Result"
            pairs={[
              { label: 'Leftover entered', value: lineQuantity(line.leftoverEntered, unit) },
              { label: 'Actual usage', value: lineQuantity(line.actualUsage, unit) },
              { label: 'Required for actual output', value: lineQuantity(line.requiredForActualOutput, unit) },
              // AC-40.5: "+15 kg", "+29 kg".
              { label: 'Usage variance', value: lineQuantity(line.usageVariance, unit, 'signed') },
              { label: 'Usage variance %', value: <UsageVariancePercent line={line} /> },
            ]}
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * AC-40.4, AC-40.5, design 16.7: a completed line's usage variance percentage, "+1.50%", or "n/a" when the API sent
 * none (decision #49: RequiredForActualOutput rounded to 0). "Above tolerance" sits beside it whenever the API flags
 * the line, "n/a" included. The flag is the API's (D-9); the screen compares nothing itself.
 */
function UsageVariancePercent({ line }: { readonly line: ProductionOrderLine }) {
  return (
    <>
      <span className="num">
        {line.usageVariancePercent !== null ? formatSignedPercent(line.usageVariancePercent) : notApplicableText}
      </span>
      {line.usageVarianceAboveTolerance === true ? (
        <>
          {' '}
          <AboveToleranceBadge />
        </>
      ) : null}
    </>
  );
}

/**
 * AC-40.2, design 16.7: the order's complementary orders: the number ("#3") as a link to its detail (design 16.12),
 * its status badge and when it was requested. With none: "No complementary orders for this order."
 */
function ComplementaryOrders({ order }: { readonly order: ProductionOrder }) {
  const columns: readonly DataTableColumn<LinkedComplementaryOrder>[] = [
    {
      key: 'number',
      header: 'Number',
      lead: true,
      // AC-36.5: RecordLink is plain text for a role that cannot open complementary orders (every role that sees this
      // screen can, design 12.1, so in practice it is always a link).
      cell: (linked) => (
        <RecordLink to={`${recordKinds['complementary-order'].listPath}/${linked.number}`} className="row-link">
          #{linked.number}
        </RecordLink>
      ),
    },
    { key: 'status', header: 'Status', cell: (linked) => <StatusBadge kind="complementary-order" status={linked.status} /> },
    {
      key: 'requested',
      header: 'Requested',
      cell: (linked) => <span className="num">{formatLocalTime(linked.requestedAt)}</span>,
    },
  ];
  return (
    <>
      <h2 className="h2">{complementaryOrdersTitle}</h2>
      {order.complementaryOrders.length === 0 ? (
        <p className="lead-text">{noComplementaryOrdersText}</p>
      ) : (
        <DataTable
          caption={`Complementary orders of order #${order.number}`}
          columns={columns}
          rows={order.complementaryOrders}
          rowKey={(linked) => linked.number}
          rowsAreLinks
        />
      )}
    </>
  );
}

/**
 * AC-40.2, design 16.7: the history, oldest first as the API sends it: the status badge, the local time, who (their
 * email, F-9) and the note ("-" when none; a reason keeps its line breaks, design 12.8).
 */
function History({ order }: { readonly order: ProductionOrder }) {
  const columns: readonly DataTableColumn<OrderHistoryEntry>[] = [
    { key: 'status', header: 'Status', lead: true, cell: (entry) => <StatusBadge kind="production-order" status={entry.status} /> },
    { key: 'time', header: 'Time', cell: (entry) => <span className="num">{formatLocalTime(entry.at)}</span> },
    { key: 'by', header: 'By', cell: (entry) => <SafeText text={entry.by.email} /> },
    {
      key: 'note',
      header: 'Note',
      wide: true,
      cell: (entry) => <ValueOrNone value={entry.note} format={(text) => <SafeText text={text} keepLineBreaks />} />,
    },
  ];
  return (
    <>
      <h2 className="h2">{historyTitle}</h2>
      <DataTable
        caption={`History of order #${order.number}`}
        columns={columns}
        rows={order.history}
        // An order passes through each status once (Created, InProduction, then Completed or Cancelled), so the status
        // tells the rows apart.
        rowKey={(entry) => entry.status}
      />
    </>
  );
}
