/**
 * Edit customer (US-50: AC-50.3, AC-50.6; AC-37.3; SEC-28; design 16.20, 12.8, 12.11), at `/customers/:id/edit`, for
 * Seller and Manager users.
 *
 * The form pattern: the back link "Back to Deli Norte (#4)", the title "Edit Deli Norte (#4)", then the customer form
 * (./CustomerForm.tsx) with the stored name and notes and "Save customer". Saving sends both (a full replacement,
 * design 5.11); on success the customer's detail opens with "Saved customer Deli Norte SA (#4).".
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. Its title there is
 * "Edit customer (#4)", shown until the customer has loaded; this screen then sets the real one (decision #264). The
 * frame has already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx). It reads
 * the checked value of its address with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's
 * `useParams()`, which gives the address as typed ("012" instead of "12").
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import { readCustomer, saveCustomer, type CustomerRequest } from '../../api/customers';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useDefaultPageTitle, usePageTitle } from '../../app/pageTitle';
import { useRecordNumber } from '../../app/screenParams';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { useApiRead } from '../../components/useApiRead';
import { customerLabel } from '../../format/names';
import { CustomerForm } from './CustomerForm';
import { CustomerName, customersListPath } from './CustomersScreen';

/** Design 16.20, 18.2: the send button (primary). */
export const saveCustomerButtonText = 'Save customer';

/**
 * The Edit customer screen (design 16.20). The form's rules are in ./CustomerForm.tsx.
 *
 * - AC-50.3: the stored name and notes filled in, exactly as stored (AC-37.3: direction characters included, with the
 *   hidden-direction line under a field that holds any); saving sends both.
 * - Design 12.11: while the customer loads, the loading line; a failed read, its message and Try again, and no form.
 * - F-12: a `404` shows 16.34, "Customer not found", the API's "Customer 3 not found." and "See all customers".
 */
export function EditCustomerScreen() {
  const id = useRecordNumber('id');
  const defaultTitle = useDefaultPageTitle();

  // Design 16.20: `GET /customers/{id}`, read once when the screen opens. A form has no Refresh (design 12.6 gives
  // Refresh to lists and records), so the form is never refilled under the user's typing.
  const load = useCallback(() => readCustomer(id), [id]);
  const read = useApiRead(load);
  const { state } = read;
  const customer = state.kind === 'loaded' ? state.data : null;

  // F-12, design 16.34: the read answered 404 (no such customer, or deleted meanwhile).
  const notFound = state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404;
  // Design 12.2, 16.20: "Edit Deli Norte (#4)" once the customer is known, as plain text with direction characters as
  // markers.
  usePageTitle(
    customer !== null ? `Edit ${customerLabel(customer)}` : notFound ? `${recordKinds.customer.kind} not found` : null,
  );

  // useCallback keeps one function per customer id, so the form is given the same `save` on every draw.
  const save = useCallback((body: CustomerRequest) => saveCustomer(id, body), [id]);

  if (notFound) {
    return <RecordNotFoundScreen record="customer" message={state.failure.detail} />;
  }

  return (
    <>
      {customer !== null ? (
        // Design 16.20: "Back to Deli Norte (#4)", shown once the customer is known, because its name is in it.
        <Link className="back" to={`${customersListPath}/${customer.id}`}>
          {/* One span: `.back` is a flex box, which drops the spaces between its children (decision #316 d). */}
          <span>
            Back to <CustomerName customer={customer} />
          </span>
        </Link>
      ) : null}
      <div className="page-head">
        <h1 className="title">
          {customer !== null ? (
            // One span: the title is a flex box, which would make "Edit", the name and the id separate items, each on
            // its own line when the name is long (T-060 browser check).
            <span>
              Edit <CustomerName customer={customer} />
            </span>
          ) : (
            defaultTitle
          )}
        </h1>
      </div>
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="customer" />
      {customer !== null ? (
        <CustomerForm
          // AC-50.3: the stored text exactly; no notes (`null`) is an empty field.
          start={{ name: customer.name, notes: customer.notes ?? '' }}
          stored={customer}
          buttonText={saveCustomerButtonText}
          savedVerb="Saved"
          save={save}
        />
      ) : null}
    </>
  );
}
