/**
 * New sales order (US-52: AC-52.1 to AC-52.4; AC-24.1 to AC-24.4, AC-24.8; design 16.22, 12.4, 12.7, 12.9, 20.3; PRD
 * F-1, F-3, F-4, F-7, F-10, F-11, F-13), at `/sales-orders/new`, for Seller and Manager users.
 *
 * The form pattern with lines (design 16.22, mockup new-sales-order.html): the back link "Back to sales orders", the
 * title, the message area, then the form: the customer (a picker over active customers only), the optional customer
 * reference, the lines table (one row to start: an item picker over every item, the quantity with the item's unit
 * beside it, and Remove), "Add line", the line saying that no stock is checked (AC-52.4), and "Create sales order". No
 * dialog. On success the new sales order's detail (16.23) opens in place of the form, Created, with the banner "Sales
 * order #3 is now Created.".
 *
 * **The lines are a line table** (design 20.3, decisions #318, #323, #325 b), the shared `LineTable`, as Edit recipe
 * draws its lines (src/screens/items/RecipeForm.tsx, the closest model): a table on desktop and tablet, one block per
 * line on a phone. Each input is named by its column heading plus a hidden "Line 1" (design 19): "Item Line 1",
 * "Quantity Line 1". Each line keeps a key that never changes while the form is open, so a refusal's message stays
 * with its line when an earlier line is removed (decision #317 b).
 *
 * **No stock check** (AC-52.4, AC-24.2): the form reads no stock and compares nothing. A sales order for 600 Bag with
 * 0 Bag in the Warehouse is created; the Warehouse ships it when the goods are there (US-53).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title. The frame has already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx):
 * F-11's "Seller and Manager only" is the route's `roles: [M, S]`, so any other user sees "Not allowed" and this
 * screen is never drawn for them, and sends no request.
 */
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { readAllCustomers, type Customer } from '../../api/customers';
import type { ApiFailure, ApiResult } from '../../api/http';
import { readAllItems, type Item } from '../../api/items';
import { createSalesOrder, type NewSalesOrderLine, type NewSalesOrderRequest } from '../../api/salesOrders';
import { handFlashBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field, FieldError } from '../../components/Field';
import {
  checkDecimal,
  checksProblem,
  failureProblem,
  type FieldMessage,
  type FormProblem,
} from '../../components/formChecks';
import { LineInputCell } from '../../components/LineInputCell';
import { LineTable, type LineTableColumn } from '../../components/LineTable';
import { MessageArea } from '../../components/MessageArea';
import { checkPicked, chooseFromListText, emptyPick, Picker, type PickerValue } from '../../components/Picker';
import { statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { customersListPath } from '../customers/CustomersScreen';
import { itemsEmpty } from '../items/ItemsScreen';
// The same button words as Edit recipe's line form (design 18.2), so the two line forms cannot drift apart.
import { addLineButtonText, removeButtonText } from '../items/RecipeForm';
import { backToSalesOrdersText, salesOrderPath, salesOrdersListPath, salesOrderText } from './SalesOrdersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The design's words (design 16.22, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** Design 16.22: the title, the screen's h1 (the route table gives the same words to the document title). */
export const newSalesOrderTitle = 'New sales order';

/** Design 16.22: the customer picker's label and hint (active customers only, AC-52.1). */
export const customerLabel = 'Customer';
export const customerHint = 'Active customers only. Type part of the name or the id.';

/** Design 16.22, 18.7: the optional reference's label and hint. */
export const customerReferenceLabel = 'Customer reference (optional)';
export const customerReferenceHint = "Up to 100 characters, for example the customer's order number.";

/** Design 16.22 (mockup): the legend of the lines, and the table's visually hidden caption. */
export const linesLegend = 'Lines';
export const salesOrderLinesCaption = 'Lines of the new sales order';

/** Design 16.22: the line table's column headings. */
export const itemColumnHeader = 'Item';
export const quantityColumnHeader = 'Quantity';

/** Design 16.22, 18.2: the send button (primary). "Add line" and "Remove" are Edit recipe's, imported above. */
export const createSalesOrderButtonText = 'Create sales order';

/** AC-52.4, design 16.22: the line under the lines. */
export const noStockCheckText =
  'Stock is not checked or reserved when a sales order is created. The Warehouse ships it when the goods are there.';

/** Design 12.4, 7.2: no customer chosen, in the API's own words. Nothing is sent. */
export const customerRequiredText = 'Customer is required.';

/** AC-52.2, design 18.3: a line with no item or no quantity. Nothing is sent. */
export const lineIncompleteText = 'Choose an item and enter a quantity, or remove the line.';

/** Design 16.22, 18.3: every line removed, in the API's own words (decision #211). Nothing is sent. */
export const noLinesText = 'At least one line is required.';

/** Design 16.22, 18.4 ("Picker: active customers"): no active customer at all; no send button then. */
export const noActiveCustomersText = 'No active customers. Add or reactivate one on the Customers screen.';

/**
 * Design 16.22: "with a link to Customers" under that sentence. Design 18 gives the link no words, so it follows Add
 * item's "Go to Units" (decision #316 c), which follows the "Go to Stock" link of 16.33 and 16.34.
 */
export const goToCustomersText = 'Go to Customers';

/**
 * Design 7.2: the code of the `409` for a deactivated customer (AC-24.4). That refusal has no `errors` key (it is not a
 * field check, it comes after them), so the form files its `detail` under the customer itself (AC-52.3, design 16.22).
 */
const customerInactiveCode = 'customer-inactive';

// ---------------------------------------------------------------------------------------------------------------------
// Lines, their keys and their field names.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * One line of the form. `key` tells the lines apart for as long as the form is open: React keeps each line's elements
 * by it, and a refusal's field messages are filed under it (decision #317 b).
 */
interface Line {
  readonly key: number;
  readonly item: PickerValue<Item>;
  /** What is typed in the quantity field, unchanged (F-7 is checked when the form is sent). */
  readonly quantity: string;
}

/** An empty line: no item and no quantity. */
function emptyLine(key: number): Line {
  return { key, item: emptyPick, quantity: '' };
}

/** The field names of one line: the API's keys, with the line's `key` in place of its body position (design 12.4). */
function itemField(key: number): string {
  return `lines[${key}].itemId`;
}
function quantityField(key: number): string {
  return `lines[${key}].quantity`;
}

/** The fields outside the lines, by the API's names (design 5.12, 12.4), so a refusal lands under its field. */
const customerField = 'customerId';
const customerReferenceField = 'customerReference';
/** Messages about the lines as a whole: "At least one line is required.", "At most 500 lines are allowed.". */
const linesField = 'lines';

/** The mockup's words for a line, "Line 1", in its inputs' names and in "Remove line 1". */
function lineName(position: number): string {
  return `Line ${position + 1}`;
}

/**
 * Design 19, 20.3: the ids of the column headings and of each line's hidden name, which name the inputs together:
 * "Item Line 1", "Quantity Line 1". One table per screen, so fixed ids are unique.
 */
const itemColumnId = 'sales-col-item';
const quantityColumnId = 'sales-col-quantity';
function lineNameId(key: number): string {
  return `line-${key}-name`;
}

/**
 * Design 16.22, 20.3: the three columns of the shared line table: "Item", the picker column, which takes the spare
 * width; "Quantity"; and Remove, whose heading is read but not shown, because its buttons name themselves.
 */
const salesOrderColumns: readonly LineTableColumn[] = [
  { key: 'item', header: itemColumnHeader, id: itemColumnId, picker: true },
  { key: 'quantity', header: quantityColumnHeader, id: quantityColumnId },
  { key: 'remove', header: removeButtonText, hiddenHeader: true },
];

// ---------------------------------------------------------------------------------------------------------------------
// The customer picker's source (design 12.9). Defined once here, outside the component, so `useApiRead` sees the same
// function on every draw and reads the list once for the life of the screen. The item list needs no wrapper (see the
// `useApiRead(readAllItems)` call in the component).
// ---------------------------------------------------------------------------------------------------------------------

/** AC-52.1, F-13: active customers only (`GET /customers?isActive=true`, every page). */
function readActiveCustomers(): Promise<ApiResult<Customer[]>> {
  return readAllCustomers(true);
}

/**
 * F-1, AC-52.3, design 12.4: what the form shows for a failed create. Each `errors` key the form knows goes under its
 * field; a line's key names its position in the body sent, moved to that line's `key` through `sentKeys`, so "Shredded
 * cheese 1 kg bag appears on more than one line." sits under the second line even if lines were added or removed
 * while the request ran. A deactivated customer is a `409` with no `errors`, so its `detail` is put under the customer
 * here, word for word (design 16.22: "under the customer").
 */
function refusalProblem(failure: ApiFailure, sentKeys: readonly number[]): FormProblem | null {
  const fields = [
    customerField,
    customerReferenceField,
    linesField,
    ...sentKeys.flatMap((key) => [itemField(key), quantityField(key)]),
  ];
  const problem = failureProblem(failure, fields, { rowForPosition: sentKeys });
  if (problem !== null && failure.kind === 'refused' && failure.code === customerInactiveCode) {
    return { ...problem, fields: { ...problem.fields, [customerField]: [failure.detail] } };
  }
  return problem;
}

/**
 * Design 16.22: the New sales order screen.
 *
 * - AC-52.1: a customer picker offering active customers only, an optional customer reference, and lines, one to
 *   start. Each line has an item picker (any item, AC-24.8) and a quantity with the item's unit beside it. "Add line"
 *   adds an empty line at the end and moves focus to its item picker; Remove takes focus to the next line's item
 *   picker, or to "Add line" when no line follows. On success the new sales order's detail opens, Created, with the
 *   banner, in place of the form (F-4, design 12.1).
 * - AC-52.2: a line with no item or no quantity shows "Choose an item and enter a quantity, or remove the line." and
 *   nothing is sent. Also checked on screen: "Customer is required.", "At least one line is required.", F-7's number
 *   format and F-13's "Choose ... from the list.".
 * - AC-52.3, F-1: a refusal shows "Nothing was changed." and the API's message word for word, the same item twice
 *   under the later line, a deactivated customer under the customer, and every input stays.
 * - AC-52.4: no stock is read or checked; the line under the lines says so.
 * - Design 16.22: with no active customers, or no items, the picker's sentence and no send button.
 * - F-3: while the request runs, the button is busy and further clicks or Enter presses send nothing.
 */
export function NewSalesOrderScreen() {
  // `useNavigate` is React Router's hook for changing the address from code, here after the sales order is created.
  const navigate = useNavigate();
  const customers = useApiRead(readActiveCustomers);
  // AC-52.1, AC-24.8: every item, raw material or finished product (`GET /items`, every page), read once and shared
  // by every line's picker (design 12.9). `useApiRead` calls `readAllItems` with no argument, which means no type
  // filter; it is a module function, so it is the same on every draw and the list is read once (as on Sales orders).
  const items = useApiRead(readAllItems);

  const [customer, setCustomer] = useState<PickerValue<Customer>>(emptyPick);
  const [customerReference, setCustomerReference] = useState('');
  // AC-52.1: "the form starts with one line".
  const [lines, setLines] = useState<Line[]>(() => [emptyLine(0)]);
  const [problem, setProblem] = useState<FormProblem | null>(null);

  // The next line's key. A ref, because it only counts and is never drawn.
  const nextKey = useRef(1);
  // Design 16.22's focus rules. `focusLineKey` is the line whose picker takes focus once it is drawn (a line just
  // added). `pickerInputs` holds each line's item picker input by key, so Remove can move focus to the next line's.
  const focusLineKey = useRef<number | null>(null);
  const pickerInputs = useRef(new Map<number, HTMLInputElement>());
  const addLineButton = useRef<HTMLButtonElement>(null);

  function changeLine(key: number, change: Partial<Omit<Line, 'key'>>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));
  }

  function addLine() {
    // Design 16.22: "Add line adds an empty row at the end and moves focus to its item picker". The row is not on the
    // page yet, so its picker's ref callback (below) focuses it once React has drawn it.
    const key = nextKey.current;
    nextKey.current += 1;
    focusLineKey.current = key;
    setLines((current) => [...current, emptyLine(key)]);
  }

  function removeLine(key: number) {
    // Design 16.22: "Remove takes focus to the next row's picker, or to Add line when none is left." The pressed button
    // goes with its line, so focus must move somewhere on purpose, or the browser drops it to the page's start. The
    // next line is already on the page, so its picker can be focused now.
    const position = lines.findIndex((line) => line.key === key);
    const next = lines[position + 1];
    setLines((current) => current.filter((line) => line.key !== key));
    const nextPicker = next === undefined ? undefined : pickerInputs.current.get(next.key);
    (nextPicker ?? addLineButton.current)?.focus();
  }

  const submit = useSubmit(() => {
    // Design 12.4, 16.22: the front end's own checks, in the order of the fields, each message under its field. Every
    // other rule (the same item twice, zero, decimal places, the maximum, the 500-line limit, a deactivated customer)
    // is the API's (AC-24.3 to AC-24.5), shown word for word by F-1.
    const checks: (FieldMessage | null)[] = [];
    const picked = checkPicked(customerField, customer, customerRequiredText, chooseFromListText.customer);
    checks.push(picked.ok ? null : picked.problem);
    if (lines.length === 0) {
      checks.push({ field: linesField, message: noLinesText });
    }
    const body: NewSalesOrderLine[] = [];
    for (const line of lines) {
      const chosen = line.item.chosen;
      const noItem = chosen === null && line.item.text.trim() === '';
      const noQuantity = line.quantity.trim() === '';
      // AC-52.2: one message for the line, under the first field it is missing (decision #317 c). An empty line is
      // refused, not skipped, so every line is sent and a body position is always the line's screen position.
      if (noItem || noQuantity) {
        checks.push({ field: noItem ? itemField(line.key) : quantityField(line.key), message: lineIncompleteText });
      }
      // F-13, design 12.9: typed but not chosen from the list. Only a chosen item's id is ever sent.
      if (!noItem && chosen === null) {
        checks.push({ field: itemField(line.key), message: chooseFromListText.item });
      }
      // F-7: digits with at most one dot, kept as the typed text (an ExactDecimal, architecture 16).
      const quantity = noQuantity ? null : checkDecimal(quantityField(line.key), line.quantity);
      if (quantity !== null && !quantity.ok) {
        checks.push(quantity.problem);
      }
      if (chosen !== null && quantity !== null && quantity.ok && quantity.value !== null) {
        body.push({ itemId: chosen.id, quantity: quantity.value });
      }
    }
    const failedCheck = checksProblem(checks);
    if (failedCheck !== null || !picked.ok) {
      // Nothing was sent, so everything typed stays (design 12.4). The message area lists each different message
      // once: ten empty lines say the sentence under each line, not ten times at the top (decision #317 c).
      setProblem(failedCheck === null ? null : { ...failedCheck, messages: [...new Set(failedCheck.messages)] });
      return null;
    }
    // Design 16.22: `customerReference` is left out when empty (spaces only counts as empty, as the API trims it and
    // stores blank as none); otherwise sent as typed. Every line passed, so `body` holds them all, in screen order.
    const reference = customerReference.trim() === '' ? undefined : customerReference;
    const request: NewSalesOrderRequest = { customerId: picked.record.id, customerReference: reference, lines: body };
    return send(request, lines.map((line) => line.key));
  });

  async function send(request: NewSalesOrderRequest, sentKeys: readonly number[]) {
    const result = await createSalesOrder(request);
    if (!result.ok) {
      // AC-52.3, F-1: the API's message word for word, each field's message under it; every input stays.
      setProblem(refusalProblem(result.failure, sentKeys));
      return 'done' as const;
    }
    const order = result.data;
    const path = salesOrderPath(order.number);
    // F-4, design 18.5: "Sales order #3 is now Created.", naming the status the API answered with in design 17.6's
    // words. Handed just before the navigation, to the path it goes to (decision #300).
    handFlashBanner(path, `${salesOrderText(order.number)} is now ${statusWords('sales-order', order.status)}.`);
    // Design 12.1: the sales order's detail replaces the form's history entry, so Back from it goes to the list, not
    // to a form that would create a second sales order.
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // Design 16.22: with no active customers, or no items at all, nothing can be saved, so the button is not shown.
  const noCustomers = customers.state.kind === 'loaded' && customers.state.data.length === 0;
  const noItems = items.state.kind === 'loaded' && items.state.data.length === 0;
  const linesErrors = problem?.fields[linesField];

  return (
    <>
      {/* Design 16.22: the back link goes to the list this form adds to. */}
      <Link className="back" to={salesOrdersListPath}>
        {backToSalesOrdersText}
      </Link>
      <div className="page-head">
        <h1 className="title">{newSalesOrderTitle}</h1>
      </div>

      {/* Design 12.4: the message area under the title, outside the form, as on New production order (#321 b). */}
      <MessageArea problem={problem} />

      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead.
          `form--lines`: the form with a line table, up to 880 px wide, so the picker column has room (design 12.9). */}
      <form className="form form--lines" noValidate onSubmit={submit.onSubmit}>
        <Picker
          id={customerField}
          label={customerLabel}
          hint={customerHint}
          source={customers}
          pluralNoun="customers"
          emptyText={noActiveCustomersText}
          value={customer}
          onChange={setCustomer}
          errors={problem?.fields[customerField]}
        />
        {noCustomers ? (
          <p className="field">
            <Link to={customersListPath}>{goToCustomersText}</Link>
          </p>
        ) : null}
        <Field
          id={customerReferenceField}
          label={customerReferenceLabel}
          hint={customerReferenceHint}
          value={customerReference}
          onChange={setCustomerReference}
          errors={problem?.fields[customerReferenceField]}
        />

        {/* The mockup's group: the legend "Lines", the table, then Add line. `lines` keeps it out of the 640 px
            limit on the form's other fields (src/styles/app.css). */}
        <fieldset className="field lines">
          <legend className="label">{linesLegend}</legend>
          {noItems ? (
            // Design 16.22, 18.4 ("Picker: any item"): the sentence replaces the lines and Add line.
            <p>{itemsEmpty.noRecords}</p>
          ) : (
            <>
              {/* Design 17.5: no empty table; with every line removed only Add line shows (and the check says why). */}
              {lines.length > 0 ? (
                <LineTable caption={salesOrderLinesCaption} columns={salesOrderColumns}>
                  {lines.map((line, position) => (
                    // Design 20.3: one row per line on desktop and tablet, one block per line on a phone. The roles
                    // and `data-label` follow LineTable's row pattern (src/components/LineTable.tsx).
                    <tr role="row" key={line.key}>
                      <td role="cell" className="wide" data-label={itemColumnHeader}>
                        <Picker<Item>
                          id={`item-${line.key}`}
                          // Design 19: "Item Line 1", the column heading plus the line (decision #323).
                          labelledBy={`${itemColumnId} ${lineNameId(line.key)}`}
                          source={items}
                          pluralNoun="items"
                          emptyText={itemsEmpty.noRecords}
                          value={line.item}
                          onChange={(item) => changeLine(line.key, { item })}
                          errors={problem?.fields[itemField(line.key)]}
                          // React calls a ref function with the input once it is on the page, and (React 19) calls
                          // the function it returns when the input leaves. The map then always holds the pickers
                          // on the page; a line just added takes focus here (design 16.22).
                          ref={(input) => {
                            if (input === null) {
                              return;
                            }
                            pickerInputs.current.set(line.key, input);
                            if (focusLineKey.current === line.key) {
                              focusLineKey.current = null;
                              input.focus();
                            }
                            return () => {
                              pickerInputs.current.delete(line.key);
                            };
                          }}
                        />
                        {/* The mockup's hidden line name, read as part of each input's name. */}
                        <span className="vh" id={lineNameId(line.key)}>
                          {lineName(position)}
                        </span>
                      </td>
                      {/* AC-52.1: the quantity with the item's unit beside it, blank until an item is chosen. */}
                      <LineInputCell
                        id={`quantity-${line.key}`}
                        header={quantityColumnHeader}
                        headingId={quantityColumnId}
                        rowNameId={lineNameId(line.key)}
                        unit={line.item.chosen?.unit ?? ''}
                        value={line.quantity}
                        onChange={(quantity) => changeLine(line.key, { quantity })}
                        errors={problem?.fields[quantityField(line.key)]}
                      />
                      {/* The mockup's Remove cell: no label of its own on a phone, where it ends the block. */}
                      <td role="cell" className="n" data-label="">
                        <button
                          className="btn btn--secondary"
                          type="button"
                          // The mockup's name for it, "Remove line 2", so each Remove says which line it removes.
                          aria-label={`${removeButtonText} ${lineName(position).toLowerCase()}`}
                          onClick={() => removeLine(line.key)}
                        >
                          {removeButtonText}
                        </button>
                      </td>
                    </tr>
                  ))}
                </LineTable>
              ) : null}
              <div className="form-actions">
                <button className="btn btn--secondary" type="button" ref={addLineButton} onClick={addLine}>
                  {addLineButtonText}
                </button>
              </div>
              {/* "At least one line is required." or the API's "At most 500 lines are allowed." under the lines. */}
              {linesErrors !== undefined && linesErrors.length > 0 ? (
                <FieldError id="lines-error" messages={linesErrors} />
              ) : null}
            </>
          )}
        </fieldset>

        {/* AC-52.4: no stock is checked or reserved here. */}
        <p className="note">{noStockCheckText}</p>
        {noCustomers || noItems ? null : (
          <div className="form-actions">
            <BusyButton busy={submit.busy} type="submit" variant="primary">
              {createSalesOrderButtonText}
            </BusyButton>
          </div>
        )}
      </form>
    </>
  );
}
