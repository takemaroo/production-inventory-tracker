/**
 * New return (US-48: AC-48.2, AC-48.4; AC-22.1, AC-22.2; design 16.15, 12.4, 12.7, 12.9; PRD F-1, F-3, F-4, F-7,
 * F-13; decisions #207, #214), at `/returns/new`, for Managers.
 *
 * The form pattern of design 16: the back link "Back to returns", the title, the message area, the fields in one
 * column (the raw material with "Free leftover now: 20 kg" under it once chosen, the quantity with the unit, the reason,
 * the optional order number), then "Create return". No dialog: creating a record has none (F-5). On success the new
 * return (16.16) opens in place of the form, with the banner "Return #5 of 20 kg of Cheese is waiting for the
 * warehouse.".
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title. The frame has already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx),
 * so the screen only loads and shows its data.
 */
import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ApiResult } from '../../api/http';
import type { Item } from '../../api/items';
import { createReturn, type NewReturnRequest } from '../../api/returns';
import type { StockRow } from '../../api/stock';
import { readStockFor } from '../../api/stockLookup';
import { parseRecordNumber } from '../../app/routeParams';
import { handFlashBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field } from '../../components/Field';
import { checkDecimal, checkRequired, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { checkPicked, chooseFromListText, emptyPick, Picker, type PickerValue } from '../../components/Picker';
import { Quantity, SafeText } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { noValueText } from '../../format/NoValue';
import { formatQuantity } from '../../format/numbers';
import {
  itemRequiredText,
  noRawMaterialsText,
  quantityLabel,
  quantityRequiredText,
  rawMaterialLabel,
} from '../receipts/RecordReceiptScreen';
import { backToReturnsText, readRawMaterials, returnPath, returnsListPath } from './ReturnsScreen';

/** Design 16.15: the title, the screen's h1 (the route table gives the same words to the document title). */
export const newReturnTitle = 'New return';

/** Design 16.15: the reason's label; the field is required. */
export const reasonLabel = 'Reason';

/** Design 16.15, 18.7: the hint under the reason. */
export const reasonHint = 'Up to 500 characters.';

/** Design 16.15: the order number's label. */
export const orderNumberLabel = 'Order number (optional)';

/** Design 16.15, 18.7: the hint under the order number. */
export const orderNumberHint = 'The production order this leftover came from.';

/** Design 16.15, 18.2: the send button (primary). */
export const createReturnButtonText = 'Create return';

/** Design 12.4, 16.15: an empty reason, in the API's own words. Nothing is sent. */
export const reasonRequiredText = 'Reason is required.';

/** Decision #207, design 16.15, 18.3: an order number that is not a whole number. Nothing is sent. */
export const orderNumberFormatText = 'Enter an order number such as 12, or leave it empty.';

/**
 * AC-48.2, design 16.15: the line under the picker once a material is chosen, "Free leftover now: 20 kg", or
 * "Free leftover now: -" when the stock could not be read (decision #214: the form still works; the API checks the
 * free leftover when the return is created, AC-22.2).
 */
export function freeLeftoverText(row: StockRow | null): string {
  const free = row?.freeLeftover ?? null;
  // F-7: as the API writes it, "1,015 kg"; the unit is API text, so formatQuantity shows its direction characters as
  // markers (design 12.8). The hint is plain text, which React always puts on the page as text, never as HTML.
  return `Free leftover now: ${row === null || free === null ? noValueText : formatQuantity(free, row.unit)}`;
}

/** The form's fields, by the API's names (design 5.9, 12.4), so a refusal's `errors` key lands under its field. */
type FieldName = 'itemId' | 'quantity' | 'reason' | 'orderNumber';
const apiFields: readonly FieldName[] = ['itemId', 'quantity', 'reason', 'orderNumber'];

/**
 * AC-48.2, design 16.15: the chosen material's stock row (`GET /stock/{itemId}`, through the shared per-line reader,
 * architecture 16), or null when nothing is chosen or the read failed. `readStockFor` never fails: an item it could not
 * read is simply missing from its answer, which shows as "-" (decision #214). The answer is always `ok` for that reason.
 */
async function readChosenStock(itemId: number | null): Promise<ApiResult<StockRow | null>> {
  if (itemId === null) {
    return { ok: true, status: 200, data: null };
  }
  const found = await readStockFor([itemId], 'RawMaterial');
  return { ok: true, status: 200, data: found.get(itemId) ?? null };
}

/**
 * Design 16.15: the New return screen.
 *
 * - AC-48.2: a raw material picker (raw materials only, F-13) with "Free leftover now: 20 kg" under it once one is
 *   chosen, the quantity with the material's unit beside it, a required reason and an optional order number. On
 *   success the new return's detail opens, Pending, with "Return #5 of 20 kg of Cheese is waiting for the warehouse."
 *   (F-4, design 18.5).
 * - AC-48.4, F-1: a refusal (more than the free leftover, the material on the InProduction order, an unknown order)
 *   shows "Nothing was changed." and the API's message word for word, a field message also under its field, and every
 *   input stays.
 * - Design 12.4, decision #207: "Item is required.", "Quantity is required.", "Reason is required.", F-7 and "Enter an
 *   order number such as 12, or leave it empty." are checked on screen, and nothing is sent.
 * - Design 12.9: with no raw materials, the picker's sentence replaces it and the button is not shown.
 * - F-3: while the request runs, the button is busy and further clicks or Enter presses send nothing.
 *
 * This screen never shows a banner itself (a success leaves it at once), so it does not call `useBanner` (decision
 * #300's rule is for screens that draw a `BannerArea`).
 */
export function NewReturnScreen() {
  // `useNavigate` is React Router's hook for changing the address from code, here after the return is created.
  const navigate = useNavigate();
  const materials = useApiRead(readRawMaterials);

  const [material, setMaterial] = useState<PickerValue<Item>>(emptyPick);
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  // AC-48.2: the chosen material's free leftover, read once each time a material is chosen (F-14: not refreshed by
  // itself). Typing in the picker clears the choice, so the line goes with it. useApiRead drops the answer of a
  // material chosen earlier if it arrives after the newer one's.
  const chosenId = material.chosen?.id ?? null;
  const loadStock = useCallback(() => readChosenStock(chosenId), [chosenId]);
  const stock = useApiRead(loadStock);
  // The line shows once the read has answered; while it runs there is nothing yet to say.
  const freeLeftoverLine =
    chosenId !== null && stock.state.kind === 'loaded' ? freeLeftoverText(stock.state.data) : undefined;

  const submit = useSubmit(() => {
    // Design 12.4: the front end's own checks, in the order of the fields, each in the API's wording or the design's.
    // Every other rule (zero, decimal places, the maximum, the free leftover, a reason over 500 characters, an order
    // that does not exist) is the API's (AC-48.4), shown word for word by F-1.
    const picked = checkPicked('itemId', material, itemRequiredText, chooseFromListText.material);
    const amount = checkDecimal('quantity', quantity, quantityRequiredText);
    // Decision #207: optional, but when filled it must be a whole order number (1 to 2,147,483,647, the rule of every
    // record number); spaces around it are ignored.
    const typedOrder = orderNumber.trim();
    const order = typedOrder === '' ? undefined : parseRecordNumber(typedOrder);
    const failedCheck = checksProblem<FieldName>([
      picked.ok ? null : picked.problem,
      amount.ok ? null : amount.problem,
      checkRequired('reason', reason, reasonRequiredText),
      order === null ? { field: 'orderNumber', message: orderNumberFormatText } : null,
    ]);
    if (failedCheck !== null || !picked.ok || !amount.ok || amount.value === null || order === null) {
      // Nothing was sent, so everything typed stays (design 12.4).
      setProblem(failedCheck);
      return null;
    }
    // F-13: the id of the record chosen from the list, never anything built from typed text. Architecture 16: the
    // typed digits as an `ExactDecimal`. The reason is sent as typed (the API trims it). The order number is left out
    // of the body when the field is empty (design 16.15): `JSON.stringify` skips a property whose value is undefined.
    return send({ itemId: picked.record.id, quantity: amount.value, reason, orderNumber: order });
  });

  async function send(body: NewReturnRequest) {
    const result = await createReturn(body);
    if (!result.ok) {
      // AC-48.4, F-1: the API's message word for word, each field's message under it; every input stays.
      setProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const created = result.data;
    const path = returnPath(created.number);
    // AC-48.2, F-4, design 18.5: "Return #5 of 20 kg of Cheese is waiting for the warehouse.", from the return the API
    // answered with (its number, quantity, unit and material). The name and unit are API text, each in its own
    // SafeText (design 12.8). Handed just before the navigation, to the path it goes to (decision #300).
    handFlashBanner(
      path,
      <>
        Return #{created.number} of <Quantity value={created.quantity} unit={created.unit} /> of{' '}
        <SafeText text={created.itemName} /> is waiting for the warehouse.
      </>,
    );
    // Design 12.1, architecture 17: the return's detail replaces the form's history entry, so Back from the return
    // goes to the list, not to a form that would create a second return.
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // Design 12.9: with no raw materials at all, nothing can be saved, so the button is not shown.
  const noMaterials = materials.state.kind === 'loaded' && materials.state.data.length === 0;

  return (
    <>
      {/* Design 16.15: the back link goes to the list this form adds to. */}
      <Link className="back" to={returnsListPath}>
        {backToReturnsText}
      </Link>
      <div className="page-head">
        <h1 className="title">{newReturnTitle}</h1>
      </div>

      <MessageArea problem={problem} />

      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. */}
      <form className="form" noValidate onSubmit={submit.onSubmit}>
        {/* AC-48.2: the free leftover is the picker's hint, so it sits under the field and a screen reader reads it
            with the field (aria-describedby), as design 12.9 does for the chosen record's id and unit. */}
        <Picker
          id="itemId"
          label={rawMaterialLabel}
          hint={freeLeftoverLine}
          source={materials}
          pluralNoun="raw materials"
          emptyText={noRawMaterialsText}
          value={material}
          onChange={setMaterial}
          errors={problem?.fields.itemId}
        />
        <Field
          id="quantity"
          label={quantityLabel}
          inputMode="decimal"
          unit={material.chosen?.unit ?? ''}
          value={quantity}
          onChange={setQuantity}
          errors={problem?.fields.quantity}
        />
        <Field
          id="reason"
          label={reasonLabel}
          hint={reasonHint}
          multiline
          value={reason}
          onChange={setReason}
          errors={problem?.fields.reason}
        />
        {/* Decision #207: a text field, whole numbers only; `numeric` gives phones a digit pad (design 12.7). */}
        <Field
          id="orderNumber"
          label={orderNumberLabel}
          hint={orderNumberHint}
          inputMode="numeric"
          value={orderNumber}
          onChange={setOrderNumber}
          errors={problem?.fields.orderNumber}
        />
        {noMaterials ? null : (
          <div className="form-actions">
            <BusyButton busy={submit.busy} type="submit" variant="primary">
              {createReturnButtonText}
            </BusyButton>
          </div>
        )}
      </form>
    </>
  );
}
