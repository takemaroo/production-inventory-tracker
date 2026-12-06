/**
 * New production order (US-41: AC-41.1 to AC-41.3; AC-13.1, AC-13.3; design 16.6, 12.4, 12.7, 12.9; PRD F-1, F-3,
 * F-4, F-7, F-13), at `/production-orders/new`, for Managers.
 *
 * The form pattern of design 16: the back link "Back to production orders", the title, the message area, the two
 * fields in one column, then "Create order". On success the new order's detail (16.7) opens in place of the form, with
 * the banner "Order #13 is now Created.".
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title. The frame has already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx),
 * so the screen only loads and shows its data.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { readAllItems, type Item } from '../../api/items';
import type { ApiResult } from '../../api/http';
import { createProductionOrder, type CreateOrderRequest } from '../../api/productionOrders';
import { handFlashBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field } from '../../components/Field';
import { checkDecimal, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { checkPicked, chooseFromListText, emptyPick, Picker, type PickerValue } from '../../components/Picker';
import { statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { backToProductionOrdersText, orderPath, orderText, productionOrdersListPath } from './ProductionOrdersScreen';

/** Design 16.6: the title, the screen's h1 (the route table gives the same words to the document title). */
export const newProductionOrderTitle = 'New production order';

/** Design 16.6: the picker's label (finished products only). */
export const finishedProductLabel = 'Finished product';

/** Design 16.6: the quantity field's label; the chosen product's unit sits beside it. */
export const orderedQuantityLabel = 'Ordered quantity';

/** Design 16.6, 18.2: the send button (primary). */
export const createOrderButtonText = 'Create order';

/** AC-41.3, design 16.6, 18.4: the picker's sentence when there are no finished products; no button is shown then. */
export const noFinishedProductsText = 'No finished products yet.';

/** Design 12.4, 7.2: no finished product chosen, in the API's own words (decision #90). Nothing is sent. */
export const finishedProductRequiredText = 'Finished product is required.';

/** Design 12.4: an empty ordered quantity, in the API's own words. Nothing is sent. */
export const orderedQuantityRequiredText = 'Ordered quantity is required.';

/** The form's fields, by the API's names (design 5.7, 12.4), so a refusal's `errors` key lands under its field. */
type FieldName = 'finishedProductId' | 'orderedQuantity';
const apiFields: readonly FieldName[] = ['finishedProductId', 'orderedQuantity'];

/**
 * F-13, design 12.9, 16.6: the picker's source, finished products only (`GET /items?type=FinishedProduct`, every
 * page). Defined once here, outside the component, so `useApiRead` sees the same function on every draw and reads the
 * list once.
 */
function readFinishedProducts(): Promise<ApiResult<Item[]>> {
  return readAllItems('FinishedProduct');
}

/**
 * Design 16.6: the New production order screen.
 *
 * - AC-41.1: a finished product picker (finished products only, F-13) and the ordered quantity with the chosen
 *   product's unit beside it (blank until one is chosen). On success the new order's detail opens, Created, with its
 *   estimate, and the banner "Order #13 is now Created." (F-4, design 18.5).
 * - AC-41.2, F-1: a refusal (no recipe, a quantity of 0, more than 3 decimal places) shows "Nothing was changed." and
 *   the API's message word for word, a field message also under its field, and every input stays.
 * - AC-41.3: with no finished products, the picker's sentence replaces it and the button is not shown.
 * - F-3: while the request runs, the button is busy and further clicks or Enter presses send nothing.
 * - F-7, F-13: a quantity that is not digits with at most one dot, and typed but unchosen text in the picker, are
 *   refused on screen and nothing is sent.
 *
 * This screen never shows a banner itself (a success leaves it at once), so it does not call `useBanner` (decision
 * #300's rule is for screens that draw a `BannerArea`).
 */
export function NewProductionOrderScreen() {
  // `useNavigate` is React Router's hook for changing the address from code, here after the order is created.
  const navigate = useNavigate();
  const products = useApiRead(readFinishedProducts);

  const [product, setProduct] = useState<PickerValue<Item>>(emptyPick);
  const [orderedQuantity, setOrderedQuantity] = useState('');
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  const submit = useSubmit(() => {
    // Design 12.4: the front end's own checks, in the order of the fields, each in the API's wording or the design's.
    // Every other rule (zero, decimal places, the maximum, a product that is not finished or has no recipe) is the
    // API's (AC-13.3), shown word for word by F-1.
    // Design 18.3 names four "Choose ... from the list." sentences; a finished product is an item, so it takes the
    // item one (decision #321 a).
    const picked = checkPicked('finishedProductId', product, finishedProductRequiredText, chooseFromListText.item);
    const amount = checkDecimal('orderedQuantity', orderedQuantity, orderedQuantityRequiredText);
    const failedCheck = checksProblem<FieldName>([
      picked.ok ? null : picked.problem,
      amount.ok ? null : amount.problem,
    ]);
    if (failedCheck !== null || !picked.ok || !amount.ok || amount.value === null) {
      // Nothing was sent, so everything typed stays (design 12.4).
      setProblem(failedCheck);
      return null;
    }
    // F-13: the id of the record chosen from the list, never anything built from typed text. Architecture 16: the
    // typed digits as an `ExactDecimal`, written into the JSON as they are, never a JavaScript number.
    return send({ finishedProductId: picked.record.id, orderedQuantity: amount.value });
  });

  async function send(body: CreateOrderRequest) {
    const result = await createProductionOrder(body);
    if (!result.ok) {
      // AC-41.2, F-1: the API's message word for word, each field's message under it; every input stays.
      setProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const order = result.data;
    const path = orderPath(order.number);
    // F-4, design 18.5: "Order #13 is now Created.", naming the status the API answered with in the design's words
    // (as the detail's cancel banner does). Handed just before the navigation, to the path it goes to (decision #300).
    handFlashBanner(path, `${orderText(order.number)} is now ${statusWords('production-order', order.status)}.`);
    // Design 12.1, architecture 17: the order's detail replaces the form's history entry, so Back from the order goes
    // to the list, not to a form that would create a second order.
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // AC-41.3: with no finished products at all, nothing can be saved, so the button is not shown.
  const noProducts = products.state.kind === 'loaded' && products.state.data.length === 0;

  return (
    <>
      {/* Design 16.6: the back link goes to the list this form adds to. */}
      <Link className="back" to={productionOrdersListPath}>
        {backToProductionOrdersText}
      </Link>
      <div className="page-head">
        <h1 className="title">{newProductionOrderTitle}</h1>
      </div>

      <MessageArea problem={problem} />

      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. */}
      <form className="form" noValidate onSubmit={submit.onSubmit}>
        <Picker
          id="finishedProductId"
          label={finishedProductLabel}
          source={products}
          pluralNoun="finished products"
          emptyText={noFinishedProductsText}
          value={product}
          onChange={setProduct}
          errors={problem?.fields.finishedProductId}
        />
        <Field
          id="orderedQuantity"
          label={orderedQuantityLabel}
          inputMode="decimal"
          unit={product.chosen?.unit ?? ''}
          value={orderedQuantity}
          onChange={setOrderedQuantity}
          errors={problem?.fields.orderedQuantity}
        />
        {noProducts ? null : (
          <div className="form-actions">
            <BusyButton busy={submit.busy} type="submit" variant="primary">
              {createOrderButtonText}
            </BusyButton>
          </div>
        )}
      </form>
    </>
  );
}
