/**
 * Sales order, the detail (US-51: AC-51.2, AC-51.3; US-54: AC-54.1, AC-54.2; US-53 entry; F-5, F-10, F-11, F-12;
 * design 16.23, 12.5, 12.10, 12.11), at `/sales-orders/:number` for Warehouse, Manager and Seller users.
 *
 * The detail pattern: the back link "Back to sales orders"; the title "Sales order #2" with its status badge; the
 * actions the status and the user's roles allow ("Ship", "Cancel sales order"), then Refresh; the banner and the
 * message area; the facts panel; the lines table in the order they were entered; the history table. Cancel sales order
 * opens the F-5 dialog with a required reason; Ship opens the ship dialog of ./ShipDialog.tsx (US-53).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Sales order #2". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx). The screen reads the checked number with `useRecordNumber()` (src/app/screenParams.tsx),
 * never React Router's `useParams()`, which gives the address as typed ("012" instead of "12").
 */
import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  cancelSalesOrder,
  readSalesOrder,
  type SalesOrder,
  type SalesOrderHistoryEntry,
  type SalesOrderLine,
  type SalesOrderStatus,
} from '../../api/salesOrders';
import { RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, useBanner } from '../../components/Banner';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, useDialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { checkRequired, checksProblem, failureProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { Quantity, SafeText } from '../../components/SafeText';
import { StatusBadge, statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { NoValue, ValueOrNone } from '../../format/NoValue';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { useSession } from '../../session/SessionContext';
import { customersListPath } from '../customers/CustomersScreen';
import { itemTypeWords } from '../items/ItemsScreen';
import { cancelCannotBeUndoneText, reasonLabel, reasonRequiredText } from '../production-orders/ProductionOrderScreen';
import { backToSalesOrdersText, OrderCustomer, salesOrdersListPath, salesOrderText } from './SalesOrdersScreen';
import { ShipDialog } from './ShipDialog';

// ---------------------------------------------------------------------------------------------------------------------
// F-11: which actions a sales order offers, by its status and the user's roles.
// ---------------------------------------------------------------------------------------------------------------------

/** The two actions a sales order can offer (AC-51.3). Both open a dialog; neither has an address of its own. */
export type SalesOrderAction = 'ship' | 'cancel';

/** Design 16.23, 18.2: each action's button text. */
export const salesOrderActionText: Readonly<Record<SalesOrderAction, string>> = {
  ship: 'Ship',
  cancel: 'Cancel sales order',
};

/**
 * PRD 4.2, AC-51.3: Ship is for Warehouse and Manager users (US-53), Cancel for Seller and Manager users (US-54). Both
 * open dialogs, not screens, so the route table has no address to ask about them; their roles are written out here, as
 * on the return and customer details (decision #320 b).
 */
const actionRoles: Readonly<Record<SalesOrderAction, readonly Role[]>> = {
  ship: ['Warehouse', 'Manager'],
  cancel: ['Seller', 'Manager'],
};

/**
 * AC-51.3, design 16.23: the actions each status allows, the primary one (Ship) first. Only a Created sales order can
 * be shipped or cancelled (AC-26.7, AC-27.2); Shipped and Cancelled are final, so they offer nothing.
 */
const statusActions: Readonly<Record<SalesOrderStatus, readonly SalesOrderAction[]>> = {
  Created: ['ship', 'cancel'],
  Shipped: [],
  Cancelled: [],
};

/**
 * F-11, AC-51.3, design 12.10 and 16.23: the actions to show to a user with `roles` on a sales order in `status`, in
 * the design's order. A control is shown only when the status allows the action and at least one of the user's roles
 * allows it (a user with several roles gets every action any of them allows). Ship is always the primary button and
 * Cancel sales order a secondary one, so a Seller sees Cancel as a secondary button and no primary. The API still
 * checks every request; a refusal is shown by F-1.
 */
export function offeredSalesOrderActions(status: SalesOrderStatus, roles: readonly Role[]): readonly SalesOrderAction[] {
  return statusActions[status].filter((action) => actionRoles[action].some((role) => roles.includes(role)));
}

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.23, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** The facts panel's heading (design 16.23 lists the facts without one; the production order detail names its own). */
export const salesOrderPanelTitle = 'Sales order';

/** Design 16.23: the heading of the lines table. */
export const linesTitle = 'Lines';

/** Design 16.23: the heading of the history table. */
export const historyTitle = 'History';

/** AC-54.1, design 16.23: the hint under the reason field (the API's limit, and where the reason is shown). */
export const cancelReasonHint = 'Up to 500 characters. Shown in the sales order history.';

/** The cancel dialog's one field, by the API's name (design 5.12), so a refusal's `errors.reason` lands under it. */
type CancelField = 'reason';
const cancelFields: readonly CancelField[] = ['reason'];

/** Design 16.23: a sales order inside a sentence or caption, "sales order #2". */
function salesOrderInSentence(number: number): string {
  return `sales order #${number}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What the screen shows: the sales order, and `source`, the read's answer it came from. When the read answers again
 * (Refresh), the newer order replaces it; after a change it is the order as the API returned it (F-4).
 */
interface Shown {
  readonly source: SalesOrder | null;
  readonly order: SalesOrder | null;
}

/**
 * The Sales order screen (design 16.23).
 *
 * - AC-51.2: every value of AC-25.2: number, customer with id and active status (F-10), customer reference, status,
 *   who created it and when, who shipped it and when, the shipment note and the cancellation reason ("-", read as
 *   "none", where not known), each line's item, type, unit and quantity in the order entered, and the history (status,
 *   time, user's email, note).
 * - AC-51.3, F-11: a Created order offers Ship (Warehouse, Manager) and Cancel sales order (Seller, Manager); Shipped
 *   and Cancelled orders offer none (see {@link offeredSalesOrderActions}); Refresh always. An unknown number shows
 *   16.34 (F-12): "Sales order not found", the API's "Sales order #99 not found." and "See all sales orders".
 * - AC-54.1: Cancel sales order opens the F-5 dialog with a required reason; a blank reason shows "Reason is
 *   required." in the dialog and sends nothing; on success the detail shows Cancelled with the reason, and "Sales order
 *   #4 is now Cancelled.".
 * - AC-54.2: a refusal ("This sales order has been shipped and cannot be cancelled.") stays in the dialog with the
 *   reason kept, and is copied to the screen when the dialog closes.
 */
export function SalesOrderScreen() {
  // Decision #300: called first, unconditionally, before any early return, so the "Sales order #3 is now Created."
  // flash that New sales order (T-062) hands to this screen is taken on its first draw.
  const banner = useBanner();
  const number = useRecordNumber();
  const roles = useSession()?.roles ?? [];

  // Design 16.23: `GET /sales-orders/{number}`, read when the screen opens and again only on Refresh (F-14).
  const load = useCallback(() => readSalesOrder(number), [number]);
  const read = useApiRead(load);
  const { state } = read;
  const loaded = state.kind === 'loaded' ? state.data : null;

  // A newer answer of the read replaces what is shown (adjusting state while drawing, as the production order detail
  // does: React draws again at once, before anything reaches the screen).
  const [shown, setShown] = useState<Shown>({ source: loaded, order: loaded });
  let current = shown;
  if (loaded !== null && shown.source !== loaded) {
    current = { source: loaded, order: loaded };
    setShown(current);
  }
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale order is shown.
  const order = loaded !== null ? current.order : null;

  // One dialog at a time, so one dialog state serves both actions; `action` says which one is open. A refusal copied
  // to the screen on closing is then always the latest one (design 12.5), as on the customer detail.
  const dialog = useDialog();
  const [action, setAction] = useState<SalesOrderAction>('cancel');
  const [reason, setReason] = useState('');

  /**
   * F-4, design 18.5: after a successful change, the detail shows the order as the API returned it (with the actions of
   * its new status, which for Shipped and Cancelled are none), the dialog closes, and the banner names the order and
   * the status the API answered with, in the design's words: "Sales order #4 is now Cancelled." (or Shipped.). Cancel
   * uses it; the ship dialog (./ShipDialog.tsx) is given it as its success handler.
   */
  function showSaved(saved: SalesOrder) {
    setShown((previous) => ({ source: previous.source, order: saved }));
    dialog.close();
    banner.show(`${salesOrderText(saved.number)} is now ${statusWords('sales-order', saved.status)}.`);
  }

  const cancel = useSubmit(() => {
    if (order === null) {
      return null;
    }
    // AC-54.1, design 12.5: a blank reason (spaces only included) shows "Reason is required." under the field and in
    // the dialog's message area, and nothing is sent. Every other rule (the 500 characters, the status) is the API's.
    const failedCheck = checksProblem<CancelField>([checkRequired('reason', reason, reasonRequiredText)]);
    if (failedCheck !== null) {
      dialog.showCheck(failedCheck);
      return null;
    }
    return sendCancel(order.number, reason);
  });

  async function sendCancel(orderNumber: number, typedReason: string) {
    // The reason is sent as typed; the API trims it and stores it trimmed (design 2.6).
    const result = await cancelSalesOrder(orderNumber, typedReason);
    if (!result.ok) {
      // AC-54.2, F-1, design 12.5: "Nothing was changed." and the API's message word for word, in the dialog, which
      // stays open with the reason typed (for example "This sales order has been shipped and cannot be cancelled."
      // when the Warehouse shipped it meanwhile). It is copied to the screen's message area when the dialog closes.
      dialog.showFailure(failureProblem(result.failure, cancelFields));
      return 'done' as const;
    }
    showSaved(result.data);
    return 'done' as const;
  }

  function openAction(chosen: SalesOrderAction) {
    // Each time the cancel dialog opens, its reason starts empty (useDialog clears its messages the same way).
    setReason('');
    setAction(chosen);
    dialog.open();
  }

  // F-12, AC-51.3, design 16.34: the read answered 404 (no such sales order).
  if (state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404) {
    return <RecordNotFoundScreen record="sales-order" message={state.failure.detail} />;
  }

  const actions = order !== null ? offeredSalesOrderActions(order.status, roles) : [];

  return (
    <>
      <Link className="back" to={salesOrdersListPath}>
        {backToSalesOrdersText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.23: "Sales order #2" and its status badge. The space keeps the title's plain text "Sales order #2
              Created"; on screen the title's flex gap does the spacing, and a space between flex items is not drawn. */}
          <h1 className="title">
            {salesOrderText(number)}
            {order !== null ? (
              <>
                {' '}
                <StatusBadge kind="sales-order" status={order.status} />
              </>
            ) : null}
          </h1>
        </div>
        <div className="actions">
          {/* Design 16.23, 19: Ship (primary) first, then Cancel sales order (secondary), Refresh last; F-11: only those
              allowed. Each button has its own key, so after a change the pressed one is gone and the dialog moves focus
              to the main area (decision #307 e). */}
          {actions.map((offered) => (
            <button
              key={offered}
              className={offered === 'ship' ? 'btn btn--primary' : 'btn btn--secondary'}
              type="button"
              onClick={() => openAction(offered)}
            >
              {salesOrderActionText[offered]}
            </button>
          ))}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in a dialog, copied here when the dialog was closed. */}
      <MessageArea problem={dialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="sales order" />

      {order !== null ? (
        <>
          <SalesOrderFacts order={order} />
          <Lines order={order} />
          <History order={order} />
        </>
      ) : null}

      {/* AC-53.1, design 16.23: the ship dialog (./ShipDialog.tsx), with this screen's dialog state, so a refusal is
          copied here when it closes, and `showSaved` as its success handler. */}
      {dialog.isOpen && action === 'ship' && order !== null ? (
        <ShipDialog order={order} dialog={dialog} onShipped={showSaved} />
      ) : null}

      {dialog.isOpen && action === 'cancel' && order !== null ? (
        <Dialog
          // AC-54.1, design 16.23, 18.6: "Cancel sales order #4 for Cafe Sur (#7)?", the customer as F-10 writes it
          // everywhere, " (inactive)" included (decision #337 a); its name is API text (design 12.8).
          title={
            <>
              {salesOrderActionText.cancel} #{order.number} for <OrderCustomer customer={order.customer} />?
            </>
          }
          description={cancelCannotBeUndoneText}
          confirmLabel={salesOrderActionText.cancel}
          destructive
          busy={cancel.busy}
          problem={dialog.problem}
          onConfirm={cancel.run}
          onGoBack={dialog.goBack}
        >
          {/* AC-54.1, design 16.23: the reason, a text area. The dialog moves focus to it when it opens (design 12.5),
              and Enter in it adds a line rather than confirming (F-5: only the confirm button sends). */}
          <Field
            id="reason"
            label={reasonLabel}
            hint={cancelReasonHint}
            multiline
            value={reason}
            onChange={setReason}
            errors={dialog.problem?.fields.reason}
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

/** F-8, F-9: when and by whom, "2026-12-01 09:00 by sofia.vidal@example.com". */
function WhenAndWho({ at, email }: { readonly at: string; readonly email: string }) {
  return (
    <>
      <span className="num">{formatLocalTime(at)}</span> by <SafeText text={email} />
    </>
  );
}

/**
 * AC-51.2, design 16.23: the facts, in the design's order. Customer ("Cafe Sur (#7)", " (inactive)" when so, a link to
 * the customer); Customer reference; Created (time and email); Shipped (time and email of the Shipped history entry,
 * design 5.12); Shipment note; Cancellation reason. "-" (read as "none") where a value is not known (AC-25.2). Notes
 * and reasons keep their line breaks (design 12.8). The status is the title's badge.
 *
 * Created, Shipped, the note and the reason take the panel's full width (`wide`): in the phone's two half-width
 * columns "first.manager@example.com" broke mid-word (T-061 browser check, 360 px), as Created by did on the customer
 * detail (decision #337 d). Customer and Customer reference share the first row.
 */
function SalesOrderFacts({ order }: { readonly order: SalesOrder }) {
  const shipped = order.history.find((entry) => entry.status === 'Shipped');
  return (
    <section className="panel" aria-labelledby="sales-order-panel-heading">
      <h2 className="h2" id="sales-order-panel-heading">
        {salesOrderPanelTitle}
      </h2>
      {/* Design 17.5: the facts as a description list, each term above its value. */}
      <dl className="facts">
        <Fact label="Customer">
          {/* AC-36.5: a link for every role that can open customers (all who see this screen, design 12.1). */}
          <RecordLink to={`${customersListPath}/${order.customer.id}`}>
            <OrderCustomer customer={order.customer} />
          </RecordLink>
        </Fact>
        <Fact label="Customer reference">
          <ValueOrNone value={order.customerReference} format={(text) => <SafeText text={text} />} />
        </Fact>
        <Fact label="Created" wide>
          <WhenAndWho at={order.createdAt} email={order.createdBy.email} />
        </Fact>
        <Fact label="Shipped" wide>
          {shipped === undefined ? <NoValue /> : <WhenAndWho at={shipped.at} email={shipped.by.email} />}
        </Fact>
        <Fact label="Shipment note" wide>
          <ValueOrNone value={order.shipmentNote} format={(text) => <SafeText text={text} keepLineBreaks />} />
        </Fact>
        <Fact label="Cancellation reason" wide>
          <ValueOrNone value={order.cancellationReason} format={(text) => <SafeText text={text} keepLineBreaks />} />
        </Fact>
      </dl>
    </section>
  );
}

/**
 * AC-51.2, design 16.23: the lines, in the order they were entered (AC-24.1): Item, Type in words ("Finished product"),
 * Unit, Quantity ("500 Bag", F-7). Order lines name items without their id (design 12.8, PRD row 72).
 */
function Lines({ order }: { readonly order: SalesOrder }) {
  const columns: readonly DataTableColumn<SalesOrderLine>[] = [
    { key: 'item', header: 'Item', lead: true, cell: (line) => <SafeText text={line.itemName} /> },
    { key: 'type', header: 'Type', cell: (line) => itemTypeWords[line.itemType] },
    { key: 'unit', header: 'Unit', cell: (line) => <SafeText text={line.unit} /> },
    { key: 'quantity', header: 'Quantity', numeric: true, cell: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
  ];
  return (
    <>
      <h2 className="h2">{linesTitle}</h2>
      <DataTable
        caption={`Lines of ${salesOrderInSentence(order.number)}`}
        columns={columns}
        rows={order.lines}
        // An item is on a sales order at most once (AC-24.3), so its id tells the rows apart.
        rowKey={(line) => line.itemId}
      />
    </>
  );
}

/**
 * AC-51.2, design 16.23: the history, oldest first as the API sends it: the status badge, the local time, who (their
 * email, F-9) and the note ("-" when none; the Shipped entry's is the shipment note, the Cancelled entry's the reason,
 * with their line breaks, design 12.8).
 */
function History({ order }: { readonly order: SalesOrder }) {
  const columns: readonly DataTableColumn<SalesOrderHistoryEntry>[] = [
    { key: 'status', header: 'Status', lead: true, cell: (entry) => <StatusBadge kind="sales-order" status={entry.status} /> },
    { key: 'time', header: 'Time', cell: (entry) => <span className="num">{formatLocalTime(entry.at)}</span> },
    // `wide`: the block's full width on a phone, where a half-width cell broke the email mid-word (T-061 browser check).
    { key: 'by', header: 'By', wide: true, cell: (entry) => <SafeText text={entry.by.email} /> },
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
        caption={`History of ${salesOrderInSentence(order.number)}`}
        columns={columns}
        rows={order.history}
        // A sales order passes through each status once (Created, then Shipped or Cancelled), so the status tells the
        // rows apart.
        rowKey={(entry) => entry.status}
      />
    </>
  );
}
