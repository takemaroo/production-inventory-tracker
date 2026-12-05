/**
 * Record a receipt (US-39; design 16.4, 12.4, 12.9; PRD F-1, F-3, F-4, F-7, F-13), at `/receipts/new`, for Warehouse
 * and Manager users.
 *
 * The form pattern of design 16, without a back link (it is a menu screen): the title, the banner and message area,
 * the fields in one column, the send button. The user stays on the form after a success, ready for the next delivery.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title. The frame has already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx).
 */
import { useRef, useState } from 'react';
import { apiRequest, type ApiResult } from '../../api/http';
import { readAllItems, type Item } from '../../api/items';
import type { ApiNumber, ExactDecimal } from '../../api/json';
import { BannerArea, useBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field } from '../../components/Field';
import {
  checkDecimal,
  checkRequired,
  checksProblem,
  failureProblem,
  type FormProblem,
} from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { checkPicked, chooseFromListText, emptyPick, Picker, type PickerValue } from '../../components/Picker';
import { Quantity, SafeText } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { todayLocalDate } from '../../format/times';

/** Design 16.4: the title, the screen's h1 (the route table gives the same words to the document title). */
export const recordReceiptTitle = 'Record a receipt';

/** Design 16.4: the picker's label (raw materials only). */
export const rawMaterialLabel = 'Raw material';

/** Design 16.4: the quantity field's label; the chosen material's unit sits beside it. */
export const quantityLabel = 'Quantity';

/** Design 16.4: the date field's label. */
export const receiptDateLabel = 'Receipt date';

/** Design 16.4, 18.7: the hint under the date field. */
export const receiptDateHint = 'The day the delivery arrived.';

/** Design 16.4: the note's label. */
export const noteLabel = 'Note (optional)';

/** Design 16.4, 18.7: the hint under the note. */
export const noteHint = 'Up to 500 characters, for example the delivery note number.';

/** Design 16.4, 18.2: the send button (primary). */
export const recordReceiptButtonText = 'Record receipt';

/** AC-39.4, design 16.4, 18.4: the picker's sentence when there are no raw materials. */
export const noRawMaterialsText = 'No raw materials yet. A Manager adds them.';

/** Design 12.4: an empty picker, in the API's own words (the receipt's `itemId`, design 7.2). Nothing is sent. */
export const itemRequiredText = 'Item is required.';

/** Design 12.4: an empty quantity, in the API's own words. Nothing is sent. */
export const quantityRequiredText = 'Quantity is required.';

/** Design 12.4: an empty receipt date, in the API's own words. Nothing is sent. */
export const receiptDateRequiredText = 'Receipt date is required.';

/** The form's fields, by the API's names (design 5.6), so a refusal's `errors` key lands under the right field. */
type FieldName = 'itemId' | 'quantity' | 'receiptDate' | 'note';

/** The fields a refusal's `errors` may name: all four. */
const apiFields: readonly FieldName[] = ['itemId', 'quantity', 'receiptDate', 'note'];

/** Design 5.6: the `POST /receipts` body. `note` is left out when empty (design 16.4). */
interface ReceiptRequest {
  readonly itemId: number;
  /** Architecture 16: the typed digits, written into the JSON as they are; never a JavaScript number. */
  readonly quantity: ExactDecimal;
  /** The date field's value ("2026-11-28"), sent as entered (F-8, row 85). */
  readonly receiptDate: string;
  readonly note?: string;
}

/**
 * Design 5.6: the parts of the `Received` movement (the `201` answer) this screen shows in its banner. The movement has
 * more fields; only these are read.
 */
interface ReceivedMovement {
  readonly itemName: string;
  readonly unit: string;
  /** The quantity added to the Warehouse, as the API stored it (exact text unless a safe whole number). */
  readonly warehouseChange: ApiNumber;
}

/**
 * `POST /receipts` (design 5.6). A private function of this screen rather than a new `src/api/receipts.ts`, because
 * T-047 touches only the screen's folder and the pickers' API files (decision #298 f did the same for Change password).
 */
function recordReceipt(body: ReceiptRequest): Promise<ApiResult<ReceivedMovement>> {
  return apiRequest<ReceivedMovement>('POST', '/receipts', { body });
}

/**
 * F-13, design 12.9: the picker's source, raw materials only (`GET /items?type=RawMaterial`, every page). Defined once
 * here, outside the component, so `useApiRead` sees the same function on every draw and reads the list once.
 */
function readRawMaterials(): Promise<ApiResult<Item[]>> {
  return readAllItems('RawMaterial');
}

/**
 * Design 16.4: the Record a receipt screen.
 *
 * - AC-39.1: a raw material picker (raw materials only, F-13), a quantity with the chosen material's unit beside it
 *   (blank until chosen), the receipt date (today's local date to start) and an optional note.
 * - AC-39.2, F-4: on success the banner says "Received 1,000 kg of Cheese.", built from the movement the API returned;
 *   the material, quantity and note are emptied, the date is kept, and focus returns to the picker.
 * - AC-39.3, F-1: a refusal shows "Nothing was changed." and the API's message word for word, the field's message under
 *   it, and keeps every input.
 * - AC-39.4: with no raw materials, the picker's sentence replaces it and the button is not shown.
 * - F-3: while the request runs, the button is busy and further clicks or Enter presses send nothing.
 * - F-7, F-13: a quantity that is not digits with at most one dot, and typed but unchosen text in the picker, are
 *   refused on screen and nothing is sent.
 */
export function RecordReceiptScreen() {
  // Decision #300: called first, unconditionally, so a flash handed to this screen would be taken on its first draw.
  // This screen shows its own confirmations with `banner.show` (the user stays on the form).
  const banner = useBanner();
  const materials = useApiRead(readRawMaterials);

  const [material, setMaterial] = useState<PickerValue<Item>>(emptyPick);
  const [quantity, setQuantity] = useState('');
  // AC-39.1, design 12.7: today's local date to start with. useState calls the function once, on the first draw.
  const [receiptDate, setReceiptDate] = useState(todayLocalDate);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);
  // The picker's text input, for AC-39.2's "focus returns to the picker".
  const materialInput = useRef<HTMLInputElement>(null);

  const submit = useSubmit(() => {
    // Design 12.4: the front end's own checks, in the order of the fields, each with the API's wording or the design's.
    const picked = checkPicked('itemId', material, itemRequiredText, chooseFromListText.material);
    const amount = checkDecimal('quantity', quantity, quantityRequiredText);
    const failedCheck = checksProblem<FieldName>([
      picked.ok ? null : picked.problem,
      amount.ok ? null : amount.problem,
      checkRequired('receiptDate', receiptDate, receiptDateRequiredText),
    ]);
    if (failedCheck !== null || !picked.ok || !amount.ok || amount.value === null) {
      // Nothing was sent, so everything typed stays (design 12.4).
      setProblem(failedCheck);
      return null;
    }
    return send({
      // F-13: the id of the record chosen from the list, never anything built from typed text.
      itemId: picked.record.id,
      quantity: amount.value,
      receiptDate,
      // Design 16.4: the note is left out when empty (JSON.stringify drops a key whose value is undefined).
      note: note.trim() === '' ? undefined : note,
    });
  });

  async function send(body: ReceiptRequest) {
    const result = await recordReceipt(body);
    if (!result.ok) {
      // AC-39.3, F-1: the API's message word for word, each field's message under it; every input stays.
      setProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const movement = result.data;
    // AC-39.2, F-4, design 18.5: "Received {quantity} {unit} of {item}.", from the movement as the API returned it. The
    // unit and the name are API text, each in its own SafeText (design 12.8).
    banner.show(
      <>
        Received <Quantity value={movement.warehouseChange} unit={movement.unit} /> of{' '}
        <SafeText text={movement.itemName} />.
      </>,
    );
    // AC-39.2: material, quantity and note emptied; the date kept for the next delivery of the same day.
    setMaterial(emptyPick);
    setQuantity('');
    setNote('');
    setProblem(null);
    materialInput.current?.focus();
    return 'done' as const;
  }

  // AC-39.4: with no raw materials at all, nothing can be saved, so the button is not shown.
  const noMaterials = materials.state.kind === 'loaded' && materials.state.data.length === 0;

  return (
    <>
      <div className="page-head">
        <h1 className="title">{recordReceiptTitle}</h1>
      </div>

      <BannerArea slot={banner} />
      <MessageArea problem={problem} />

      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. */}
      <form className="form" noValidate onSubmit={submit.onSubmit}>
        <Picker
          id="itemId"
          label={rawMaterialLabel}
          source={materials}
          pluralNoun="raw materials"
          emptyText={noRawMaterialsText}
          value={material}
          onChange={setMaterial}
          errors={problem?.fields.itemId}
          ref={materialInput}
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
          id="receiptDate"
          label={receiptDateLabel}
          type="date"
          hint={receiptDateHint}
          value={receiptDate}
          onChange={setReceiptDate}
          errors={problem?.fields.receiptDate}
        />
        <Field
          id="note"
          label={noteLabel}
          multiline
          hint={noteHint}
          value={note}
          onChange={setNote}
          errors={problem?.fields.note}
        />
        {noMaterials ? null : (
          <div className="form-actions">
            <BusyButton busy={submit.busy} type="submit" variant="primary">
              {recordReceiptButtonText}
            </BusyButton>
          </div>
        )}
      </form>
    </>
  );
}
