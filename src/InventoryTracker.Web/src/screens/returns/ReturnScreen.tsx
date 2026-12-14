/**
 * Return, the detail (US-48: AC-48.1, AC-48.3, AC-48.4; F-5, F-11, F-12; design 16.16, 12.5, 12.10, 12.11), at
 * `/returns/:number` for Warehouse, Production and Manager users.
 *
 * Top to bottom: the back link "Back to returns"; the title "Return #5" with its status badge and the sub-line "20 kg of
 * Cheese"; the actions the status and the user's roles allow, then Refresh; the banner and the message area; the
 * Return panel (facts); the history. Receive and Cancel return each open an F-5 dialog.
 *
 * Receiving moves the quantity from production storage to the Warehouse (AC-22.4); the Stock screen then shows it
 * (AC-48.3). This screen shows only the return: every figure is the API's (PRD row 70).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Return #5". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx). The screen reads the checked number with `useRecordNumber()` (src/app/screenParams.tsx),
 * never React Router's `useParams()`, which gives the address as typed ("05" instead of "5").
 */
import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  cancelReturn,
  readReturn,
  receiveReturn,
  type LeftoverReturn,
  type ReturnHistoryEntry,
  type ReturnStatus,
} from '../../api/returns';
import { RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { RecordLink } from '../../app/RecordLink';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, useBanner } from '../../components/Banner';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Dialog, useDialog } from '../../components/Dialog';
import { failureProblem } from '../../components/formChecks';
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
import { orderPath, orderText } from '../production-orders/ProductionOrdersScreen';
import { backToReturnsText, createdEntry, returnsListPath } from './ReturnsScreen';

// ---------------------------------------------------------------------------------------------------------------------
// F-11: which actions a return offers, by its status and the user's roles.
// ---------------------------------------------------------------------------------------------------------------------

/** The two actions a return can offer (design 16.16). Both open dialogs; neither has an address of its own. */
export type ReturnAction = 'receive' | 'cancel';

/** Design 16.16, 18.2: each action's button text on the screen. */
export const returnActionText: Readonly<Record<ReturnAction, string>> = {
  receive: 'Receive',
  cancel: 'Cancel return',
};

/** Design 16.16, 18.6: each dialog's confirm button. */
export const returnConfirmText: Readonly<Record<ReturnAction, string>> = {
  receive: 'Receive return',
  cancel: 'Cancel return',
};

/**
 * PRD 4.2 (AC-22.6): receiving is Warehouse or Manager; cancelling is Manager only. These open dialogs, not screens, so
 * the route table has no address to ask about them; their roles are written out here, as approve and reject are on
 * the complementary order detail (decision #320 b).
 */
const actionRoles: Readonly<Record<ReturnAction, readonly Role[]>> = {
  receive: ['Warehouse', 'Manager'],
  cancel: ['Manager'],
};

/** What {@link offeredReturnActions} gives the title row. */
export interface OfferedReturnActions {
  /** Receive, the primary action, or null when the user may not take it (or the return is not Pending). */
  readonly primary: ReturnAction | null;
  /** Cancel return, when the user may take it. */
  readonly secondary: readonly ReturnAction[];
}

/**
 * AC-48.3, F-11, design 12.10 and 16.16: the actions to show for a return in `status` to a user with `roles`. Pending
 * only: "Receive" (primary) for Warehouse and Manager users, "Cancel return" (secondary) for Managers. Received and
 * Cancelled are final, so they offer nothing. A user with several roles gets every action any of them allows. The API
 * still checks every request; a refusal is shown by F-1 (AC-48.4).
 */
export function offeredReturnActions(status: ReturnStatus, roles: readonly Role[]): OfferedReturnActions {
  if (status !== 'Pending') {
    return { primary: null, secondary: [] };
  }
  const allows = (action: ReturnAction) => actionRoles[action].some((role) => roles.includes(role));
  return {
    primary: allows('receive') ? 'receive' : null,
    secondary: allows('cancel') ? ['cancel'] : [],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.16, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.16: "Return #5", the title (the route table's document title too) and the banners' start. */
export function returnText(number: number): string {
  return `Return #${number}`;
}

/** The facts panel's heading (design 16.16 lists the facts without one; the order and item details name theirs). */
export const returnPanelTitle = 'Return';

/** Design 16.16: the history table's heading. */
export const historyTitle = 'History';

/** AC-48.3, design 16.16, 18.6: the receive dialog's body. */
export const receiveBodyText = 'Record this when the material is back in the Warehouse. This cannot be undone.';

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What the screen shows: the return, and `source`, the read's answer it came from. When the read answers again
 * (Refresh), the newer answer replaces it; after Receive or Cancel return it is the return as the API returned it (F-4).
 */
interface Shown {
  readonly source: LeftoverReturn | null;
  readonly data: LeftoverReturn | null;
}

/**
 * The Return screen (design 16.16).
 *
 * - AC-48.1: the list's values (material, quantity, reason, order, who created it and when) and the history.
 * - AC-48.3, F-11: on a Pending return, Warehouse and Manager users see Receive; Managers also see Cancel return (see
 *   {@link offeredReturnActions}). Each opens an F-5 dialog. On success the detail shows Received or Cancelled, and
 *   "Return #5 is now Received." (or Cancelled.).
 * - AC-48.4, F-1: a return received or cancelled meanwhile, or not enough stock in production storage, is refused in
 *   the dialog with the API's words (copied to the screen when the dialog closes).
 * - F-12: an unknown number shows 16.34, "Return not found", the API's message and "See all returns".
 */
export function ReturnScreen() {
  // Decision #300: called first, unconditionally, before any early return, so the flash handed by New return is taken
  // on this screen's first draw.
  const banner = useBanner();
  const number = useRecordNumber();
  const roles = useSession()?.roles ?? [];

  // Design 16.16: read when the screen opens and again only on Refresh (F-14).
  const load = useCallback(() => readReturn(number), [number]);
  const read = useApiRead(load);
  const { state } = read;
  const loaded = state.kind === 'loaded' ? state.data : null;

  // A newer answer of the read replaces what is shown (adjusting state while drawing, as the complementary order detail
  // does: React draws again at once, before anything reaches the screen).
  const [shown, setShown] = useState<Shown>({ source: loaded, data: loaded });
  let current = shown;
  if (loaded !== null && shown.source !== loaded) {
    current = { source: loaded, data: loaded };
    setShown(current);
  }
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale record is shown.
  const leftoverReturn = loaded !== null ? current.data : null;

  // One dialog at a time, so one dialog state serves both actions; `action` says which one is open. A refusal copied
  // to the screen on closing is then always the latest one (design 12.5).
  const dialog = useDialog();
  const [action, setAction] = useState<ReturnAction>('receive');

  const submit = useSubmit(() => (leftoverReturn === null ? null : sendAction(leftoverReturn.number, action)));

  async function sendAction(returnNumber: number, chosen: ReturnAction) {
    // AC-48.3, design 16.16: neither request has a body.
    const result = chosen === 'receive' ? await receiveReturn(returnNumber) : await cancelReturn(returnNumber);
    if (!result.ok) {
      // AC-48.4, F-1, design 12.5: "Nothing was changed." and the API's words, in the dialog, which stays open, for
      // example "Return #5 is Received. Only a Pending return can be received or cancelled." when someone else acted
      // meanwhile. Copied to the screen when the dialog closes. The dialog has no field for a message to go under.
      dialog.showFailure(failureProblem(result.failure, []));
      return 'done' as const;
    }
    const saved = result.data;
    // AC-48.3, F-4: the detail now shows the return as the API returned it, Received or Cancelled, with its history.
    setShown((previous) => ({ source: previous.source, data: saved }));
    dialog.close();
    // Design 18.5: "Return #5 is now Received." (or Cancelled.), naming the status the API answered with, in the
    // design's words.
    banner.show(`${returnText(saved.number)} is now ${statusWords('return', saved.status)}.`);
    return 'done' as const;
  }

  function openAction(chosen: ReturnAction) {
    setAction(chosen);
    dialog.open();
  }

  // F-12, design 16.16 and 16.34: the read answered 404 (no such return).
  if (state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404) {
    return <RecordNotFoundScreen record="return" message={state.failure.detail} />;
  }

  const actions =
    leftoverReturn !== null ? offeredReturnActions(leftoverReturn.status, roles) : { primary: null, secondary: [] };

  return (
    <>
      <Link className="back" to={returnsListPath}>
        {backToReturnsText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.16: "Return #5" and its badge. The space keeps the title's plain text "Return #5 Pending"; on
              screen the title's flex gap does the spacing. */}
          <h1 className="title">
            {returnText(number)}
            {leftoverReturn !== null ? (
              <>
                {' '}
                <StatusBadge kind="return" status={leftoverReturn.status} />
              </>
            ) : null}
          </h1>
          {leftoverReturn !== null ? (
            // Design 16.16: the sub-line "20 kg of Cheese".
            <p className="sub">
              <QuantityOfMaterial leftoverReturn={leftoverReturn} />
            </p>
          ) : null}
        </div>
        <div className="actions">
          {/* Design 16.16, 19: the primary action first, then the secondary, Refresh last (F-11: only those allowed). */}
          {actions.primary !== null ? (
            <button className="btn btn--primary" type="button" onClick={() => openAction('receive')}>
              {returnActionText.receive}
            </button>
          ) : null}
          {actions.secondary.map((secondary) => (
            <button key={secondary} className="btn btn--secondary" type="button" onClick={() => openAction(secondary)}>
              {returnActionText[secondary]}
            </button>
          ))}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in a dialog, copied here when the dialog was closed. */}
      <MessageArea problem={dialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="return" />

      {leftoverReturn !== null ? (
        <>
          <ReturnFacts leftoverReturn={leftoverReturn} />
          <History leftoverReturn={leftoverReturn} />
        </>
      ) : null}

      {dialog.isOpen && leftoverReturn !== null ? (
        action === 'receive' ? (
          <Dialog
            // AC-48.3, design 16.16, 18.6: "Receive return #5 of 20 kg of Cheese?", the green "Receive return".
            title={
              <>
                Receive return #{leftoverReturn.number} of <QuantityOfMaterial leftoverReturn={leftoverReturn} />?
              </>
            }
            description={receiveBodyText}
            confirmLabel={returnConfirmText.receive}
            busy={submit.busy}
            problem={dialog.problem}
            onConfirm={submit.run}
            onGoBack={dialog.goBack}
          />
        ) : (
          <Dialog
            // AC-48.3, design 16.16, 18.6: "Cancel return #5 of 20 kg of Cheese?", "The 20 kg becomes free leftover
            // again. This cannot be undone.", the red "Cancel return".
            title={
              <>
                Cancel return #{leftoverReturn.number} of <QuantityOfMaterial leftoverReturn={leftoverReturn} />?
              </>
            }
            description={
              <>
                The <Quantity value={leftoverReturn.quantity} unit={leftoverReturn.unit} /> becomes free leftover again.
                This cannot be undone.
              </>
            }
            confirmLabel={returnConfirmText.cancel}
            destructive
            busy={submit.busy}
            problem={dialog.problem}
            onConfirm={submit.run}
            onGoBack={dialog.goBack}
          />
        )
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The parts of the detail.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Design 16.16, 18.6: "20 kg of Cheese", the sub-line and the dialogs' titles. The quantity and the name are API text,
 * each isolated (design 12.8).
 */
function QuantityOfMaterial({ leftoverReturn }: { readonly leftoverReturn: LeftoverReturn }) {
  return (
    <>
      <Quantity value={leftoverReturn.quantity} unit={leftoverReturn.unit} /> of <SafeText text={leftoverReturn.itemName} />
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
 * AC-48.1, design 16.16: the facts, in the design's order. Material, Quantity, Reason (full width, with its line
 * breaks, design 12.8), Order ("Order #9", a link, plain text for a role that cannot open it, AC-36.5; "-" when the
 * return names none), Created by (email, F-9) and Created (local time, F-8), from the first history entry.
 */
function ReturnFacts({ leftoverReturn }: { readonly leftoverReturn: LeftoverReturn }) {
  const created = createdEntry(leftoverReturn);
  return (
    <section className="panel" aria-labelledby="return-panel-heading">
      <h2 className="h2" id="return-panel-heading">
        {returnPanelTitle}
      </h2>
      <dl className="facts">
        <Fact label="Material">
          <SafeText text={leftoverReturn.itemName} />
        </Fact>
        <Fact label="Quantity">
          <Quantity value={leftoverReturn.quantity} unit={leftoverReturn.unit} />
        </Fact>
        <Fact label="Reason" wide>
          <SafeText text={leftoverReturn.reason} keepLineBreaks />
        </Fact>
        <Fact label="Order">
          <ValueOrNone
            value={leftoverReturn.orderNumber}
            format={(orderNumber) => <RecordLink to={orderPath(orderNumber)}>{orderText(orderNumber)}</RecordLink>}
          />
        </Fact>
        <Fact label="Created by">{created === null ? <NoValue /> : <SafeText text={created.by.email} />}</Fact>
        <Fact label="Created">
          {created === null ? <NoValue /> : <span className="num">{formatLocalTime(created.at)}</span>}
        </Fact>
      </dl>
    </section>
  );
}

/**
 * AC-48.1, design 16.16: the History table (Status, Time, By), oldest first as the API sends it. No Note column: a
 * return's history notes are always null (design 5.9).
 */
function History({ leftoverReturn }: { readonly leftoverReturn: LeftoverReturn }) {
  const columns: readonly DataTableColumn<ReturnHistoryEntry>[] = [
    { key: 'status', header: 'Status', lead: true, cell: (entry) => <StatusBadge kind="return" status={entry.status} /> },
    { key: 'time', header: 'Time', cell: (entry) => <span className="num">{formatLocalTime(entry.at)}</span> },
    { key: 'by', header: 'By', cell: (entry) => <SafeText text={entry.by.email} /> },
  ];
  return (
    <>
      <h2 className="h2">{historyTitle}</h2>
      <DataTable
        caption={`History of return #${leftoverReturn.number}`}
        columns={columns}
        rows={leftoverReturn.history}
        // A return passes through each status once (Pending, then Received or Cancelled; design 3.1), so the status
        // tells the rows apart.
        rowKey={(entry) => entry.status}
      />
    </>
  );
}
