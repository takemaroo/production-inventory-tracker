/**
 * Customer, the detail (US-50: AC-50.1, AC-50.3 entry, AC-50.4, AC-50.5, AC-50.6; AC-37.3, AC-37.4; F-5, F-11, F-12;
 * design 16.19, 12.5, 12.10, 12.11), at `/customers/:id` for Warehouse, Manager and Seller users.
 *
 * The detail pattern: the back link "Back to customers", the title "Deli Norte (#4)" with its Active or Inactive badge,
 * the actions (Edit customer, Deactivate or Reactivate customer, Delete customer, for Seller and Manager users), then
 * Refresh; the banner and the message area; the Customer panel with the notes (line breaks kept), who created it and
 * when. Deactivate, Reactivate and Delete each open an F-5 dialog.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. Its title there is
 * "Customer (#4)", shown until the customer has loaded; this screen then sets the real one (decision #264). The frame
 * has already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx). It reads the
 * checked value of its address with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's
 * `useParams()`, which gives the address as typed ("012" instead of "12").
 */
import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  deactivateCustomer,
  deleteCustomer,
  reactivateCustomer,
  readCustomer,
  type Customer,
} from '../../api/customers';
import { canOpen } from '../../app/access';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useDefaultPageTitle, usePageTitle } from '../../app/pageTitle';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, handFlashBanner, useBanner } from '../../components/Banner';
import { Dialog, useDialog } from '../../components/Dialog';
import { failureProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { NameWithId, SafeText } from '../../components/SafeText';
import { statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { customerLabel } from '../../format/names';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { useSession } from '../../session/SessionContext';
import { backToCustomersText, CustomerName, CustomerStatus, customersListPath } from './CustomersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// F-11: which actions a customer offers, by its state and the user's roles.
// ---------------------------------------------------------------------------------------------------------------------

/** The three actions that open a dialog on this screen (design 16.19). None has an address of its own. */
export type CustomerAction = 'deactivate' | 'reactivate' | 'delete';

/**
 * Design 16.19, 18.2 and 18.6: each action's button text. The dialog's confirm button has the same words, so one
 * table serves both.
 */
export const customerActionText: Readonly<Record<CustomerAction, string>> = {
  deactivate: 'Deactivate customer',
  reactivate: 'Reactivate customer',
  delete: 'Delete customer',
};

/** Design 16.19, 18.2: the action that opens Edit customer (16.20). */
export const editCustomerButtonText = 'Edit customer';

/**
 * PRD 4.2, AC-50.4, AC-50.5: Seller and Manager users deactivate, reactivate and delete customers. These open dialogs,
 * not screens, so the route table has no address to ask about them; their roles are written out here, as on the
 * return and complementary order details (decision #320 b). Edit customer has an address, so it asks the route table.
 */
const changeRoles: readonly Role[] = ['Seller', 'Manager'];

/** What {@link offeredCustomerActions} gives the title row, in the design's order. */
export interface OfferedCustomerActions {
  /** Edit customer (a link to 16.20). */
  readonly edit: boolean;
  /** Deactivate customer (active) or Reactivate customer (inactive), then Delete customer; empty for none. */
  readonly dialogs: readonly CustomerAction[];
}

/**
 * F-11, design 12.10 and 16.19: the actions to show to a user with `roles` for a customer. Seller and Manager users get
 * all of them, every one secondary: Edit customer, then Deactivate customer on an active customer or Reactivate
 * customer on an inactive one, then Delete customer. Warehouse users get none (AC-50.6). A user with several roles
 * gets every action any of them allows. The API still checks every request; a refusal is shown by F-1.
 */
export function offeredCustomerActions(customer: Customer, roles: readonly Role[]): OfferedCustomerActions {
  const mayChange = changeRoles.some((role) => roles.includes(role));
  return {
    edit: canOpen(roles, `${customersListPath}/${customer.id}/edit`),
    dialogs: mayChange ? [customer.isActive ? 'deactivate' : 'reactivate', 'delete'] : [],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.19, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** The facts panel's heading (design 16.19 lists the facts without one; the item and return details name theirs). */
export const customerPanelTitle = 'Customer';

/** Design 16.19, 18.4: the Notes fact when the customer has none (`notes` is `null`). */
export const noNotesText = 'No notes.';

/** Design 16.19, 18.6: each dialog's body. */
export const customerActionBody: Readonly<Record<CustomerAction, string>> = {
  deactivate:
    'New sales orders cannot name it. Its Created sales orders can still be shipped or cancelled. ' +
    'You can reactivate it later.',
  reactivate: 'It can be chosen for new sales orders again. You can deactivate it later.',
  delete: 'This cannot be undone. A customer with sales orders cannot be deleted; deactivate it instead.',
};

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What the screen shows: the customer, and `source`, the read's answer it came from. When the read answers again
 * (Refresh), the newer answer replaces it; after Deactivate or Reactivate it is the customer as the API returned it
 * (F-4).
 */
interface Shown {
  readonly source: Customer | null;
  readonly data: Customer | null;
}

/**
 * The Customer screen (design 16.19).
 *
 * - AC-50.1: the customer's name with its id (F-10, AC-37.4), "Active" or "Inactive", its notes as text with their line
 *   breaks kept ("No notes." when there are none), who created it and when.
 * - AC-50.3: Seller and Manager users see "Edit customer", which opens the form with the stored name and notes.
 * - AC-50.4: Seller and Manager users see "Deactivate customer" on an active customer and "Reactivate customer" on an
 *   inactive one, each with the F-5 dialog. On success the detail shows the new state, with "Customer Deli Norte (#4)
 *   is now Inactive." (or Active.).
 * - AC-50.5: Seller and Manager users see "Delete customer", with the F-5 dialog. On success Customers opens, without
 *   it, with "Deleted customer Deli Norte (#4)."; a customer with sales orders is refused in the dialog with the API's
 *   "Deli Norte has sales orders and cannot be deleted. Deactivate it instead."
 * - AC-50.6, F-11: Warehouse users see the detail only, with none of those four controls.
 * - F-12: a `404` shows 16.34, "Customer not found", the API's "Customer 3 not found." and "See all customers".
 */
export function CustomerScreen() {
  // Decision #300: called first, unconditionally, before any early return, so the "Added customer ..." or "Saved
  // customer ..." flash that the form hands to this screen is taken on its first draw.
  const banner = useBanner();
  const navigate = useNavigate();
  const id = useRecordNumber('id');
  const defaultTitle = useDefaultPageTitle();
  const roles = useSession()?.roles ?? [];

  // Design 16.19: `GET /customers/{id}`, read when the screen opens and again only on Refresh (F-14).
  const load = useCallback(() => readCustomer(id), [id]);
  const read = useApiRead(load);
  const { state } = read;
  const loaded = state.kind === 'loaded' ? state.data : null;

  // A newer answer of the read replaces what is shown (adjusting state while drawing, as the return detail does: React
  // draws again at once, before anything reaches the screen).
  const [shown, setShown] = useState<Shown>({ source: loaded, data: loaded });
  let current = shown;
  if (loaded !== null && shown.source !== loaded) {
    current = { source: loaded, data: loaded };
    setShown(current);
  }
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale customer is shown.
  const customer = loaded !== null ? current.data : null;

  // One dialog at a time, so one dialog state serves all three actions; `action` says which one is open. A refusal
  // copied to the screen on closing is then always the latest one (design 12.5).
  const dialog = useDialog();
  const [action, setAction] = useState<CustomerAction>('deactivate');

  // F-12, design 16.34: the read answered 404 (no such customer, or deleted meanwhile).
  const notFound = state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404;
  // Design 12.2, 16.19: "Deli Norte (#4)" once the customer is known, as plain text with direction characters as
  // markers (and " (inactive)" for a deactivated one, F-10). When it is not found, 16.34's title "Customer not found".
  usePageTitle(
    customer !== null ? customerLabel(customer) : notFound ? `${recordKinds.customer.kind} not found` : null,
  );

  const submit = useSubmit(() => (customer === null ? null : sendAction(customer, action)));

  async function sendAction(target: Customer, chosen: CustomerAction) {
    if (chosen === 'delete') {
      return sendDelete(target);
    }
    // AC-50.4, design 5.11: neither request has a body.
    const result = chosen === 'deactivate' ? await deactivateCustomer(target.id) : await reactivateCustomer(target.id);
    if (!result.ok) {
      // F-1, design 12.5: "Nothing was changed." and the API's words, in the dialog, which stays open; copied to the
      // screen when the dialog closes. The dialog has no field for a message to go under.
      dialog.showFailure(failureProblem(result.failure, []));
      return 'done' as const;
    }
    const saved = result.data;
    // AC-50.4, F-4: the detail now shows the customer as the API returned it, with its new badge and actions.
    setShown((previous) => ({ source: previous.source, data: saved }));
    dialog.close();
    // Design 16.19, 18.5: "Customer Deli Norte (#4) is now Inactive." (or Active.), naming the state the API answered
    // with, in the design's words. The sentence states the new state itself, so the name is not followed by
    // " (inactive)" here (decision #337).
    banner.show(
      <>
        Customer <NameWithId name={saved.name} id={saved.id} /> is now{' '}
        {statusWords('active-state', saved.isActive ? 'Active' : 'Inactive')}.
      </>,
    );
    return 'done' as const;
  }

  async function sendDelete(target: Customer) {
    const result = await deleteCustomer(target.id);
    if (!result.ok) {
      // AC-50.5, design 16.19: "Deli Norte has sales orders and cannot be deleted. Deactivate it instead." stays in the
      // dialog, which stays open; it is copied to this screen's message area when the user closes the dialog.
      dialog.showFailure(failureProblem(result.failure, []));
      return 'done' as const;
    }
    // AC-50.5, design 16.19: Customers opens, without the customer, with "Deleted customer {name} (#{id}).". The
    // detail's history entry is replaced (architecture 17), so Back never returns to a customer that no longer exists.
    // The flash is handed just before the navigation, to the path it goes to (decision #300).
    handFlashBanner(
      customersListPath,
      <>
        Deleted customer <CustomerName customer={target} />.
      </>,
    );
    navigate(customersListPath, { replace: true });
    return 'leaving' as const;
  }

  function openAction(chosen: CustomerAction) {
    setAction(chosen);
    dialog.open();
  }

  if (notFound) {
    return <RecordNotFoundScreen record="customer" message={state.failure.detail} />;
  }

  const actions = customer !== null ? offeredCustomerActions(customer, roles) : { edit: false, dialogs: [] };

  return (
    <>
      <Link className="back" to={customersListPath}>
        {backToCustomersText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.19: "Deli Norte (#4)" and its badge; until the customer is known, the route table's
              "Customer (#4)". The title is a flex box, so the name and its id sit in one span: as separate flex items,
              a long name took the whole line and pushed "(#4)" onto a line of its own (T-060 browser check). The space
              keeps the title's plain text "Deli Norte (#4) Active"; on screen the flex gap spaces it. */}
          <h1 className="title">
            {customer !== null ? (
              <>
                <span>
                  <CustomerName customer={customer} />
                </span>{' '}
                <CustomerStatus customer={customer} />
              </>
            ) : (
              defaultTitle
            )}
          </h1>
        </div>
        <div className="actions">
          {/* Design 16.19, 19: every action secondary, in the design's order, Refresh last. F-11: only those allowed.
              Each button has its own key, so Deactivate and Reactivate are different elements: after a change the
              pressed one is gone and the dialog moves focus to the main area (decision #307 e). */}
          {actions.edit && customer !== null ? (
            <Link className="btn btn--secondary" to={`${customersListPath}/${customer.id}/edit`}>
              {editCustomerButtonText}
            </Link>
          ) : null}
          {actions.dialogs.map((dialogAction) => (
            <button
              key={dialogAction}
              className="btn btn--secondary"
              type="button"
              onClick={() => openAction(dialogAction)}
            >
              {customerActionText[dialogAction]}
            </button>
          ))}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in a dialog, copied here when the dialog was closed. */}
      <MessageArea problem={dialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="customer" />

      {customer !== null ? <CustomerFacts customer={customer} /> : null}

      {dialog.isOpen && customer !== null ? (
        <Dialog
          // Design 16.19, 18.6: "Deactivate customer Deli Norte (#4)?" (Reactivate, Delete), the name as API text.
          title={
            <>
              {customerActionText[action]} <CustomerName customer={customer} />?
            </>
          }
          description={customerActionBody[action]}
          confirmLabel={customerActionText[action]}
          // Design 12.5: red for actions that delete or deactivate, green otherwise (Reactivate).
          destructive={action !== 'reactivate'}
          busy={submit.busy}
          problem={dialog.problem}
          onConfirm={submit.run}
          onGoBack={dialog.goBack}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The parts of the detail.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * AC-50.1, design 16.19: the facts, in the design's order. Notes first, full width, as text with their line breaks
 * kept (design 12.8), or "No notes."; then Created by (email, F-9, also full width) and Created (local time, F-8).
 */
function CustomerFacts({ customer }: { readonly customer: Customer }) {
  return (
    <section className="panel" aria-labelledby="customer-panel-heading">
      <h2 className="h2" id="customer-panel-heading">
        {customerPanelTitle}
      </h2>
      {/* Design 17.5: the facts as a description list, each term above its value. */}
      <dl className="facts">
        <div className="wide">
          <dt>Notes</dt>
          <dd>{customer.notes === null ? noNotesText : <SafeText text={customer.notes} keepLineBreaks />}</dd>
        </div>
        {/* Full width: in the phone's two half-width columns an email broke mid-word (T-060 browser check). */}
        <div className="wide">
          <dt>Created by</dt>
          <dd>
            <SafeText text={customer.createdBy.email} />
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd className="num">{formatLocalTime(customer.createdAt)}</dd>
        </div>
      </dl>
    </section>
  );
}
