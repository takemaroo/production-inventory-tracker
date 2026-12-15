/**
 * The customer form that Add customer and Edit customer share (US-50: AC-50.2, AC-50.3, AC-50.6; AC-37.3; SEC-28;
 * design 16.20, 12.4, 12.8; PRD F-1, F-3, F-4).
 *
 * Two fields in one column: "Name" (required) and "Notes (optional)", a text area with the SEC-28 sentence under it.
 * The form checks only a blank name, sends both fields (a `PUT` is a full replacement, design 5.11), shows a refusal
 * word for word with the input kept, and after a success opens the customer's detail with the banner "Added customer
 * Deli Norte (#4). It is Active." or "Saved customer Deli Norte SA (#4).". No dialog (design 16.20).
 *
 * Each screen keeps what differs: its title, back link, the customer read on Edit, and which request it sends.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Customer, CustomerRequest } from '../../api/customers';
import type { ApiResult } from '../../api/http';
import { handFlashBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field } from '../../components/Field';
import { checkRequired, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { useSubmit } from '../../components/useSubmit';
import { hiddenDirectionCharacters } from '../../format/direction';
import { CustomerName, customersListPath } from './CustomersScreen';

/** Design 16.20: the name field's label. */
export const nameLabel = 'Name';

/** Design 16.20, 18.7: the hint under the name. */
export const nameHint = 'Up to 100 characters.';

/** Design 16.20: the notes' label (a text area). */
export const notesLabel = 'Notes (optional)';

/**
 * AC-50.2, SEC-28, design 16.20 and 18.7: the line under the notes. Customer notes are other people's data (security
 * review SEC-28), so the form tells whoever types them what belongs there and who can read it.
 */
export const notesHint =
  'Only the business contact details needed to deliver. Warehouse, Manager and Seller users can read these notes.';

/** Design 12.4: a blank name, in the API's own words (design 7.2). Nothing is sent. */
export const nameRequiredText = 'Name is required.';

/** The form's fields, by the API's names (design 5.11, 12.4), so a refusal's `errors` key lands under its field. */
type FieldName = 'name' | 'notes';
const apiFields: readonly FieldName[] = ['name', 'notes'];

/** What the two fields hold when the form opens: empty on Add, the stored text on Edit (AC-50.3). */
export interface CustomerFormStart {
  readonly name: string;
  readonly notes: string;
}

/** The props of {@link CustomerForm}. */
export interface CustomerFormProps {
  readonly start: CustomerFormStart;
  /**
   * AC-37.3, design 12.8: the customer as stored, on Edit, for the hidden-direction lines under the name and notes. The
   * lines describe the stored text, never what is being typed. Null on Add.
   */
  readonly stored: Customer | null;
  /** Design 16.20, 18.2: "Add customer" or "Save customer" (primary). */
  readonly buttonText: string;
  /** Design 18.5: which banner a success hands to the detail. */
  readonly savedVerb: 'Added' | 'Saved';
  /** Sends the body: `POST /customers` or `PUT /customers/{id}` (design 16.20). */
  readonly save: (body: CustomerRequest) => Promise<ApiResult<Customer>>;
}

/** A field's hint, with the AC-37.3 line after it when the stored text holds direction characters. */
function hintWithHiddenLine(hint: string, storedText: string | null | undefined): string {
  const line = storedText === null || storedText === undefined ? null : hiddenDirectionCharacters(storedText);
  // Design 12.8: the line sits under the field. Field (src/components/, closed) has one hint slot, which is tied to the
  // input by aria-describedby, so the line follows the hint in it, as on the item form (decision #316 b).
  return line === null ? hint : `${hint} ${line}`;
}

/**
 * Design 16.20: the customer form.
 *
 * - AC-50.2: a required name and optional notes, with the SEC-28 sentence under the notes.
 * - AC-50.3: on Edit both fields hold the stored text exactly (direction characters included, AC-37.3, with the
 *   hidden-direction line under a field whose stored text holds any); saving sends both.
 * - Design 12.4: "Name is required." is checked here, and nothing is sent. Every other rule is the API's.
 * - AC-50.6, F-1: a refusal ("A customer named 'Deli Norte' already exists.") shows "Nothing was changed." and the
 *   API's message word for word (a field message also under its field), and every input stays.
 * - F-4, design 12.1: a success opens the customer's detail in place of the form, with the banner.
 */
export function CustomerForm({ start, stored, buttonText, savedVerb, save }: CustomerFormProps) {
  const navigate = useNavigate();
  const [name, setName] = useState(start.name);
  const [notes, setNotes] = useState(start.notes);
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  const submit = useSubmit(() => {
    // Design 12.4: the front end's one check, in the API's wording (lengths, characters that are not allowed and a
    // name already taken are the API's to judge).
    const failedCheck = checksProblem<FieldName>([checkRequired('name', name, nameRequiredText)]);
    if (failedCheck !== null) {
      // Nothing was sent, so everything typed stays (design 12.4).
      setProblem(failedCheck);
      return null;
    }
    // Design 16.20, 5.11: both fields every time. The notes are `null` when the field is empty or only spaces (design
    // 2.6: trimmed, blank counts as not given), so emptying them on Edit clears them. Otherwise the texts go as typed,
    // line breaks included; the API trims them.
    return send({ name, notes: notes.trim() === '' ? null : notes });
  });

  async function send(body: CustomerRequest) {
    const result = await save(body);
    if (!result.ok) {
      // AC-50.6, F-1: the API's message word for word, each field's message under it; every input stays.
      setProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const customer = result.data;
    const path = `${customersListPath}/${customer.id}`;
    // F-4, design 16.20 and 18.5: "Added customer Deli Norte (#4). It is Active." or "Saved customer Deli Norte SA
    // (#4).", from the customer as the API returned it, the name as API text (design 12.8). Handed just before the
    // navigation, to the path it goes to (decision #300); the form's history entry is replaced by the record (12.1).
    handFlashBanner(
      path,
      savedVerb === 'Added' ? (
        <>
          Added customer <CustomerName customer={customer} />. It is Active.
        </>
      ) : (
        <>
          Saved customer <CustomerName customer={customer} />.
        </>
      ),
    );
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  return (
    // noValidate: the browser's own check bubbles are off; the design's check and text are used instead.
    <form className="form" noValidate onSubmit={submit.onSubmit}>
      {/* Design 12.4: the message area at the top of the form that sent the request. */}
      <MessageArea problem={problem} />
      {/* Design 12.8: on Edit the fields hold the stored text exactly (direction characters included, unmarked). */}
      <Field
        id="name"
        label={nameLabel}
        hint={hintWithHiddenLine(nameHint, stored?.name)}
        value={name}
        onChange={setName}
        errors={problem?.fields.name}
      />
      <Field
        id="notes"
        label={notesLabel}
        multiline
        hint={hintWithHiddenLine(notesHint, stored?.notes)}
        value={notes}
        onChange={setNotes}
        errors={problem?.fields.notes}
      />
      <div className="form-actions">
        <BusyButton busy={submit.busy} type="submit" variant="primary">
          {buttonText}
        </BusyButton>
      </div>
    </form>
  );
}
