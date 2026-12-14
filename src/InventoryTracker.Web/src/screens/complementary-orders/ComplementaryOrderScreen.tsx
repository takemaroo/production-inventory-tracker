/**
 * Complementary order, the detail (US-46: AC-46.1 to AC-46.3; US-47 entry; F-11, F-12; design 16.12, 12.5, 12.10,
 * 12.11; decisions #198, #214; mockup design/mockups/complementary-order.html), at `/complementary-orders/:number` for
 * Warehouse, Production and Manager users.
 *
 * Top to bottom: the back link "Back to complementary orders"; the title "Complementary order #3" with its status badge
 * and the sub-line "Extra material for order #12, Shredded cheese 1 kg bag"; the actions the status and the user's
 * roles allow, then Refresh; the banner and the message area; the Request panel (facts); the Materials table; the
 * history. Approve and Reject each open an F-5 dialog (decision #198: approving changes the status, so it asks too).
 *
 * Every figure is the API's (PRD row 70, F-7): the accepted send ranges arrive worked out with the current tolerance
 * and are only printed here.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Complementary order #3". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx). The screen reads the checked number with `useRecordNumber()` (src/app/screenParams.tsx),
 * never React Router's `useParams()`, which gives the address as typed ("03" instead of "3").
 */
import { Fragment, useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  approveComplementaryOrder,
  readComplementaryOrder,
  rejectComplementaryOrder,
} from '../../api/complementaryOrders';
import type { ApiResult } from '../../api/http';
import {
  readProductionOrder,
  type ComplementaryOrder,
  type ComplementaryOrderHistoryEntry,
  type ComplementaryOrderLine,
  type ComplementaryOrderStatus,
} from '../../api/productionOrders';
import { canOpen } from '../../app/access';
import { RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, useBanner } from '../../components/Banner';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, useDialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { failureProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { Quantity, QuantityRange, SafeText } from '../../components/SafeText';
import { StatusBadge, statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { NoValue, ValueOrNone } from '../../format/NoValue';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { useSession } from '../../session/SessionContext';
import { orderInSentence, orderPath, orderText } from '../production-orders/ProductionOrdersScreen';
import {
  backToComplementaryOrdersText,
  complementaryOrderPath,
  complementaryOrdersListPath,
} from './ComplementaryOrdersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The read: the complementary order, and its parent order's product name for the sub-line.
// ---------------------------------------------------------------------------------------------------------------------

/** What the screen reads: the complementary order, and the name of its parent order's finished product. */
interface ComplementaryOrderAndProduct {
  readonly order: ComplementaryOrder;
  /**
   * Design 16.12, decision #214: the parent production order's finished product, for the sub-line, or null when that
   * second read failed. The complementary order itself does not carry it (design 5.8).
   */
  readonly productName: string | null;
}

/**
 * Design 16.12: `GET /complementary-orders/{number}`, then `GET /production-orders/{orderNumber}` for the product name.
 * The first read decides the screen (its failure is the screen's failure, its `404` is 16.34). The second is a helper
 * read (decision #214): if it fails for any reason, the screen still opens, with the shorter sub-line "Extra material
 * for order #12". Both run again on Refresh (F-14).
 */
async function readComplementaryOrderAndProduct(number: number): Promise<ApiResult<ComplementaryOrderAndProduct>> {
  const read = await readComplementaryOrder(number);
  if (!read.ok) {
    return read;
  }
  const parent = await readProductionOrder(read.data.orderNumber);
  return {
    ok: true,
    status: read.status,
    data: { order: read.data, productName: parent.ok ? parent.data.finishedProductName : null },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// F-11: which actions a complementary order offers, by its status and the user's roles.
// ---------------------------------------------------------------------------------------------------------------------

/** The three actions a complementary order can offer (design 16.12). Approve and reject open dialogs; send, a form. */
export type ComplementaryAction = 'approve' | 'reject' | 'send';

/** Design 18.2: each action's button text. */
export const complementaryActionText: Readonly<Record<ComplementaryAction, string>> = {
  approve: 'Approve',
  reject: 'Reject',
  send: 'Send material',
};

/** The two actions that open a dialog on this screen (decision #198), rather than a form at an address of its own. */
type Decision = Exclude<ComplementaryAction, 'send'>;

/**
 * PRD 4.2 (AC-17.4): only a Manager may approve or reject. These open dialogs, not screens, so the route table has no
 * address to ask about them; they are the actions whose roles are written out here (as cancel is on the order detail).
 */
const decisionRoles: readonly Role[] = ['Manager'];

/** Design 12.1: the address of the Send complementary order form (16.13, T-057), `/complementary-orders/3/send`. */
function sendAddress(number: number): string {
  return `${complementaryOrderPath(number)}/send`;
}

/**
 * Design 16.12: the actions each status allows, the primary one first. A PendingApproval request is decided (US-17);
 * an Approved one is sent (US-18); Rejected, Sent and Cancelled are final, so they offer nothing.
 */
const statusActions: Readonly<
  Record<ComplementaryOrderStatus, { readonly primary: ComplementaryAction | null; readonly secondary: readonly ComplementaryAction[] }>
> = {
  PendingApproval: { primary: 'approve', secondary: ['reject'] },
  Approved: { primary: 'send', secondary: [] },
  Rejected: { primary: null, secondary: [] },
  Sent: { primary: null, secondary: [] },
  Cancelled: { primary: null, secondary: [] },
};

/** What {@link offeredComplementaryActions} gives the title row. */
export interface OfferedComplementaryActions {
  /** The one primary action, or null when the user may not take it (or the status has none). */
  readonly primary: ComplementaryAction | null;
  /** The secondary actions the user may take, in the design's order. */
  readonly secondary: readonly ComplementaryAction[];
}

/**
 * F-11, AC-46.2, design 12.10 and 16.12: the actions to show for complementary order `number` in `status` to a user
 * with `roles`. PendingApproval and Manager: Approve (primary) and Reject (secondary). Approved and Warehouse or
 * Manager: Send material (primary). Otherwise none. A control is shown only when the status allows the action and at
 * least one of the user's roles does (a user with several roles gets every action any of them allows). The API still
 * checks every request; a refusal is shown by F-1 (AC-46.3).
 *
 * Who may open Send material is the route table's answer (`canOpen`, src/app/access.ts, the rule that guards that
 * screen; PRD 4.2: W, M), so the button never leads to "Not allowed" (decision #320 b).
 */
export function offeredComplementaryActions(
  number: number,
  status: ComplementaryOrderStatus,
  roles: readonly Role[],
): OfferedComplementaryActions {
  const allows = (action: ComplementaryAction) =>
    action === 'send' ? canOpen(roles, sendAddress(number)) : decisionRoles.some((role) => roles.includes(role));
  const { primary, secondary } = statusActions[status];
  return {
    primary: primary !== null && allows(primary) ? primary : null,
    secondary: secondary.filter(allows),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.12, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.12: "Complementary order #3", the title (the route table's document title too). */
export function complementaryOrderText(number: number): string {
  return `Complementary order #${number}`;
}

/** Design 16.12 (mockup): the facts panel's heading. */
export const requestPanelTitle = 'Request';

/** Design 16.12: the materials table's heading. */
export const materialsTitle = 'Materials';

/** Design 16.12: the history table's heading. */
export const historyTitle = 'History';

/** AC-46.2, design 16.12, 18.6: the end of the approve dialog's body. */
export const cannotBeUndoneText = 'This cannot be undone.';

/** AC-46.2, design 16.12, 18.6: the reject dialog's body. */
export const rejectedNeverSentText = 'A rejected request can never be sent. This cannot be undone.';

/** AC-46.2, design 16.12: the reject dialog's one field, optional. */
export const noteLabel = 'Note (optional)';

/** Design 16.12: the hint under the note (the API's limit, and where the note is shown). */
export const noteHint = 'Up to 500 characters. Shown on the complementary order.';

/** The reject dialog's one field, by the API's name (design 5.8), so a refusal's `errors.note` lands under it. */
type RejectField = 'note';
const rejectFields: readonly RejectField[] = ['note'];

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What the screen shows: the record and product name, and `source`, the read's answer they came from. When the read
 * answers again (Refresh), the newer answer replaces them; after a decision the record is as the API returned it (F-4).
 */
interface Shown {
  readonly source: ComplementaryOrderAndProduct | null;
  readonly data: ComplementaryOrderAndProduct | null;
}

/**
 * The Complementary order screen (design 16.12).
 *
 * - AC-46.1: the list's values plus the reason, the accepted send range per line while PendingApproval or Approved
 *   ("-" otherwise), the sent quantity once Sent ("-" before), the rejection or cancellation note, and the history.
 * - Design 16.12, decision #214: the sub-line names the parent order (a link) and its product; without the product if
 *   that read failed.
 * - AC-46.2, F-11: on a PendingApproval record a Manager sees Approve and Reject (see
 *   {@link offeredComplementaryActions}); each opens an F-5 dialog; Reject has an optional note. On success the detail
 *   shows Approved, or Rejected with the note, and "Complementary order #3 is now Approved." (or Rejected).
 * - AC-46.3, F-1: a record decided or cancelled in the meantime is refused in the dialog with the API's words
 *   (copied to the screen when the dialog closes).
 * - F-12: an unknown number shows 16.34, "Complementary order not found", the API's message and "See all complementary
 *   orders".
 */
export function ComplementaryOrderScreen() {
  // Decision #300: called first, unconditionally, before any early return, so a flash handed by the Send complementary
  // order form (T-057) is taken on this screen's first draw.
  const banner = useBanner();
  const number = useRecordNumber();
  const roles = useSession()?.roles ?? [];

  // Design 16.12: read when the screen opens and again only on Refresh (F-14).
  const load = useCallback(() => readComplementaryOrderAndProduct(number), [number]);
  const read = useApiRead(load);
  const { state } = read;
  const loaded = state.kind === 'loaded' ? state.data : null;

  // A newer answer of the read replaces what is shown (adjusting state while drawing, as the production order detail
  // does: React draws again at once, before anything reaches the screen).
  const [shown, setShown] = useState<Shown>({ source: loaded, data: loaded });
  let current = shown;
  if (loaded !== null && shown.source !== loaded) {
    current = { source: loaded, data: loaded };
    setShown(current);
  }
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale record is shown.
  const data = loaded !== null ? current.data : null;
  const order = data?.order ?? null;

  // One dialog at a time, so one dialog state serves both decisions; `decision` says which one is open. A refusal
  // copied to the screen on closing is then always the latest one (design 12.5).
  const dialog = useDialog();
  const [decision, setDecision] = useState<Decision>('approve');
  const [note, setNote] = useState('');

  const submit = useSubmit(() => (order === null ? null : sendDecision(order.number, decision, note)));

  async function sendDecision(orderNumber: number, chosen: Decision, typedNote: string) {
    // AC-46.2, design 16.12: approve has no body; reject sends the note as typed (the API trims it), and leaves it out
    // when it is blank, as the API also treats a blank note as none (design 2.6).
    const result =
      chosen === 'approve'
        ? await approveComplementaryOrder(orderNumber)
        : await rejectComplementaryOrder(orderNumber, typedNote.trim() === '' ? undefined : typedNote);
    if (!result.ok) {
      // AC-46.3, F-1, design 12.5: "Nothing was changed." and the API's words, in the dialog, which stays open with the
      // note kept, for example "Complementary order #3 is Approved. Only a PendingApproval complementary order can be
      // approved or rejected." when another Manager decided it meanwhile. Copied to the screen when the dialog closes.
      dialog.showFailure(failureProblem(result.failure, chosen === 'reject' ? rejectFields : []));
      return 'done' as const;
    }
    const saved = result.data;
    // AC-46.2, F-4: the detail now shows the record as the API returned it (Approved, or Rejected with the note), and
    // keeps the product name of the last read: a decision does not change the parent order.
    setShown((previous) => ({
      source: previous.source,
      data: { order: saved, productName: previous.data?.productName ?? null },
    }));
    dialog.close();
    // Design 18.5: "Complementary order #3 is now Approved." (or Rejected.), naming the status the API answered with,
    // in the design's words.
    banner.show(`${complementaryOrderText(saved.number)} is now ${statusWords('complementary-order', saved.status)}.`);
    return 'done' as const;
  }

  function openDecision(chosen: Decision) {
    // Each time a dialog opens, its note starts empty (useDialog clears its messages the same way).
    setDecision(chosen);
    setNote('');
    dialog.open();
  }

  // F-12, design 16.12 and 16.34: the read answered 404 (no such complementary order).
  if (state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404) {
    return <RecordNotFoundScreen record="complementary-order" message={state.failure.detail} />;
  }

  const actions =
    order !== null ? offeredComplementaryActions(order.number, order.status, roles) : { primary: null, secondary: [] };

  /** One action as its control: a link to the send form, or the button that opens a decision's dialog. */
  function actionControl(action: ComplementaryAction, variant: 'primary' | 'secondary', recordNumber: number) {
    const className = `btn btn--${variant}`;
    if (action === 'send') {
      return (
        <Link key={action} className={className} to={sendAddress(recordNumber)}>
          {complementaryActionText.send}
        </Link>
      );
    }
    return (
      <button key={action} className={className} type="button" onClick={() => openDecision(action)}>
        {complementaryActionText[action]}
      </button>
    );
  }

  return (
    <>
      <Link className="back" to={complementaryOrdersListPath}>
        {backToComplementaryOrdersText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.12: "Complementary order #3" and its badge. The space keeps the title's plain text
              "Complementary order #3 PendingApproval"; on screen the title's flex gap does the spacing. */}
          <h1 className="title">
            {complementaryOrderText(number)}
            {order !== null ? (
              <>
                {' '}
                <StatusBadge kind="complementary-order" status={order.status} />
              </>
            ) : null}
          </h1>
          {data !== null ? <SubLine data={data} /> : null}
        </div>
        <div className="actions">
          {/* Design 16.12, 19: the primary action first, then the secondary, Refresh last (F-11: only those allowed). */}
          {order !== null && actions.primary !== null ? actionControl(actions.primary, 'primary', order.number) : null}
          {order !== null ? actions.secondary.map((action) => actionControl(action, 'secondary', order.number)) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in a dialog, copied here when the dialog was closed. */}
      <MessageArea problem={dialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="complementary order" />

      {order !== null ? (
        <>
          <RequestFacts order={order} />
          <Materials order={order} />
          <History order={order} />
        </>
      ) : null}

      {dialog.isOpen && order !== null ? (
        decision === 'approve' ? (
          <Dialog
            // AC-46.2, design 16.12, 18.6: "Approve complementary order #3 for order #12?"
            title={`Approve complementary order #${order.number} for ${orderInSentence(order.orderNumber)}?`}
            // Design 16.12: "The Warehouse can then send Cheese 20 kg. This cannot be undone.", the materials listed as
            // in the list.
            description={
              <>
                The Warehouse can then send <MaterialsInSentence lines={order.lines} />. {cannotBeUndoneText}
              </>
            }
            confirmLabel={complementaryActionText.approve}
            busy={submit.busy}
            problem={dialog.problem}
            onConfirm={submit.run}
            onGoBack={dialog.goBack}
          />
        ) : (
          <Dialog
            // AC-46.2, design 16.12, 18.6: "Reject complementary order #3 for order #12?", with the red Reject.
            title={`Reject complementary order #${order.number} for ${orderInSentence(order.orderNumber)}?`}
            description={rejectedNeverSentText}
            confirmLabel={complementaryActionText.reject}
            destructive
            busy={submit.busy}
            problem={dialog.problem}
            onConfirm={submit.run}
            onGoBack={dialog.goBack}
          >
            {/* AC-46.2: the optional note, a text area. The dialog moves focus to it when it opens (design 12.5), and
                Enter in it adds a line rather than confirming (F-5: only the confirm button sends). */}
            <Field
              id="note"
              label={noteLabel}
              hint={noteHint}
              multiline
              value={note}
              onChange={setNote}
              errors={dialog.problem?.fields.note}
            />
          </Dialog>
        )
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The parts of the detail.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Design 16.12, decision #214: "Extra material for order #12, Shredded cheese 1 kg bag", the order a link (plain text
 * for a role that cannot open it, AC-36.5), the product name as API text. When the product could not be read, the
 * sub-line stops after the order: "Extra material for order #12".
 */
function SubLine({ data }: { readonly data: ComplementaryOrderAndProduct }) {
  const { orderNumber } = data.order;
  return (
    <p className="sub">
      Extra material for <RecordLink to={orderPath(orderNumber)}>{orderInSentence(orderNumber)}</RecordLink>
      {data.productName !== null ? (
        <>
          , <SafeText text={data.productName} />
        </>
      ) : null}
    </p>
  );
}

/**
 * Design 16.12: the approve dialog's materials, "Cheese 20 kg" each, as the list writes them, joined with ", " to make
 * one sentence ("Cheese 20 kg, Potato starch 2.5 kg"). Each name is API text in its own SafeText (design 12.8).
 */
function MaterialsInSentence({ lines }: { readonly lines: readonly ComplementaryOrderLine[] }) {
  return (
    <>
      {lines.map((line, index) => (
        // An item is on a complementary order once (AC-16.3), so its id tells the lines apart.
        <Fragment key={line.itemId}>
          {index > 0 ? ', ' : null}
          <SafeText text={line.itemName} /> <Quantity value={line.requestedAmount} unit={line.unit} />
        </Fragment>
      ))}
    </>
  );
}

/** One fact of the facts panel: the label above its value (design 17.5). `wide` takes the panel's full width. */
function Fact({ label, wide = false, children }: { readonly label: string; readonly wide?: boolean; readonly children: ReactNode }) {
  return (
    <div className={wide ? 'wide' : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * AC-46.1, design 16.12: the Request panel. Production order (a link, "Order #12"), Requested by (email, F-9),
 * Requested (local time, F-8), Reason; and, only when set, the Rejection note (`decisionNote`, AC-17.2) or the
 * Cancellation note ("Parent order completed" or "Parent order cancelled", AC-19.6, AC-21.4). Design 12.8: reasons and
 * notes keep their line breaks.
 */
function RequestFacts({ order }: { readonly order: ComplementaryOrder }) {
  return (
    <section className="panel" aria-labelledby="request-panel-heading">
      <h2 className="h2" id="request-panel-heading">
        {requestPanelTitle}
      </h2>
      <dl className="facts">
        <Fact label="Production order">
          <RecordLink to={orderPath(order.orderNumber)}>{orderText(order.orderNumber)}</RecordLink>
        </Fact>
        <Fact label="Requested by">
          <SafeText text={order.requestedBy.email} />
        </Fact>
        <Fact label="Requested">
          <span className="num">{formatLocalTime(order.requestedAt)}</span>
        </Fact>
        <Fact label="Reason" wide>
          <SafeText text={order.reason} keepLineBreaks />
        </Fact>
        {order.decisionNote !== null ? (
          <Fact label="Rejection note" wide>
            <SafeText text={order.decisionNote} keepLineBreaks />
          </Fact>
        ) : null}
        {order.cancellationNote !== null ? (
          <Fact label="Cancellation note" wide>
            <SafeText text={order.cancellationNote} keepLineBreaks />
          </Fact>
        ) : null}
      </dl>
    </section>
  );
}

/**
 * AC-46.1, design 16.12: the Materials table, one row per line in the order requested. The accepted send range is the
 * API's (AC-18.1: worked out with the current tolerance, sent only while PendingApproval or Approved), so "-" (read as
 * "none") whenever the API sent none; the sent quantity is "-" until the record is Sent.
 */
function Materials({ order }: { readonly order: ComplementaryOrder }) {
  const columns: readonly DataTableColumn<ComplementaryOrderLine>[] = [
    { key: 'material', header: 'Material', lead: true, cell: (line) => <SafeText text={line.itemName} /> },
    { key: 'unit', header: 'Unit', cell: (line) => <SafeText text={line.unit} /> },
    {
      key: 'requested',
      header: 'Requested',
      numeric: true,
      cell: (line) => <Quantity value={line.requestedAmount} unit={line.unit} />,
    },
    {
      key: 'range',
      header: 'Accepted send range',
      numeric: true,
      // AC-46.1: "19.6 to 20.4 kg", both ends the API's.
      cell: (line) =>
        line.sendRangeMin !== null && line.sendRangeMax !== null ? (
          <QuantityRange low={line.sendRangeMin} high={line.sendRangeMax} unit={line.unit} />
        ) : (
          <NoValue />
        ),
    },
    {
      key: 'sent',
      header: 'Sent',
      numeric: true,
      cell: (line) => (
        <ValueOrNone value={line.sentQuantity} format={(value) => <Quantity value={value} unit={line.unit} />} />
      ),
    },
  ];
  return (
    <>
      <h2 className="h2">{materialsTitle}</h2>
      <DataTable
        caption={`Materials requested on complementary order #${order.number}`}
        columns={columns}
        rows={order.lines}
        // An item is on a complementary order once (AC-16.3), so its id tells the rows apart.
        rowKey={(line) => line.itemId}
      />
    </>
  );
}

/**
 * AC-46.1, design 16.12 ("History table as 16.7"): the status badge, the local time, who (their email, F-9) and the
 * note ("-" when none; it keeps its line breaks, design 12.8), oldest first as the API sends it.
 */
function History({ order }: { readonly order: ComplementaryOrder }) {
  const columns: readonly DataTableColumn<ComplementaryOrderHistoryEntry>[] = [
    {
      key: 'status',
      header: 'Status',
      lead: true,
      cell: (entry) => <StatusBadge kind="complementary-order" status={entry.status} />,
    },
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
        caption={`History of complementary order #${order.number}`}
        columns={columns}
        rows={order.history}
        // A complementary order passes through each status once (PendingApproval, then Approved and Sent, or Rejected,
        // or Cancelled; design 3.1), so the status tells the rows apart.
        rowKey={(entry) => entry.status}
      />
    </>
  );
}
