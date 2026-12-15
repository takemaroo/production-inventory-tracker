/**
 * Add customer (US-50: AC-50.2, AC-50.6; SEC-28; design 16.20), at `/customers/new`, for Seller and Manager users.
 *
 * The form pattern: the back link "Back to customers", the title "Add a customer", then the customer form
 * (./CustomerForm.tsx) with both fields empty and "Add customer". On success the new customer's detail opens with
 * "Added customer Deli Norte (#4). It is Active." (AC-50.2).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Add a customer". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so a Warehouse user gets "Not allowed" and this screen is never drawn for them.
 */
import { Link } from 'react-router';
import { addCustomer } from '../../api/customers';
import { CustomerForm, type CustomerFormStart } from './CustomerForm';
import { addCustomerButtonText, backToCustomersText, customersListPath } from './CustomersScreen';

/** Design 16.20: the title, the screen's h1 (the route table gives the same words to the document title). */
export const addCustomerTitle = 'Add a customer';

/** AC-50.2: both fields empty. */
const emptyCustomer: CustomerFormStart = { name: '', notes: '' };

/** The Add customer screen (design 16.20). The form's rules are in ./CustomerForm.tsx. */
export function AddCustomerScreen() {
  return (
    <>
      {/* Design 16.20: "Back to customers", the list the new customer joins. */}
      <Link className="back" to={customersListPath}>
        {backToCustomersText}
      </Link>
      <div className="page-head">
        <h1 className="title">{addCustomerTitle}</h1>
      </div>
      {/* Design 16.20, 18.2: the send button is "Add customer", the same words as the list's create action. */}
      <CustomerForm
        start={emptyCustomer}
        stored={null}
        buttonText={addCustomerButtonText}
        savedVerb="Added"
        save={addCustomer}
      />
    </>
  );
}
