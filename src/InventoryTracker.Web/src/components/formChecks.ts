/**
 * What a form shows when it cannot save, and the checks the front end makes itself before sending (design 12.4,
 * 12.7, 18.3; PRD F-1, F-7, row 70; architecture 16).
 *
 * A form has two kinds of "no":
 *
 * - **Its own checks** (row 70): a required field left empty, a number typed in a form the API cannot read (F-7), two
 *   new passwords that differ. Nothing is sent. The message area lists each message, and the same message sits under
 *   its field, without the "Nothing was changed." line (design 12.4).
 * - **The API's refusal** (F-1): the `detail` word for word in the message area, after the bold line "Nothing was
 *   changed." when the request was a change, and each `errors` entry the form knows under its field. The front end
 *   never rewrites or rebuilds an API message.
 *
 * Both become one {@link FormProblem}, which the shared `MessageArea` and `Field` components draw. Every other rule
 * (decimal places, zero, maximums, ranges, the password policy) is the API's, shown by F-1.
 */
import { failureText, fieldErrors, type ApiFailure } from '../api/http';
import { parseTypedDecimal, type ExactDecimal } from '../api/json';

/** F-7, design 12.7 and 18.3: a quantity or amount that is not one or more digits with at most one dot. */
export const numberFormatText = 'Enter a number such as 995 or 995.5.';

/**
 * What a form shows after a failed check or a refusal. `F` is the form's own field names (a "generic" type
 * parameter, as in src/api/http.ts), so a message can only be put under a field the form has.
 */
export interface FormProblem<F extends string = string> {
  /**
   * Design 12.4: true for a refused change, which shows the bold line "Nothing was changed." first. False for the
   * front end's own checks (nothing was sent), for a refused read, and when the API's answer had no message or never
   * came (then it is not known whether anything changed).
   */
  readonly nothingChanged: boolean;
  /** The message area's lines, in order: the API's `detail` word for word, or each check's message. */
  readonly messages: readonly string[];
  /** The messages under each field, by the form's field name. A field without messages has no entry. */
  readonly fields: Readonly<Partial<Record<F, readonly string[]>>>;
}

/** One failed check: the field it belongs to and the design's (or the API's) sentence for it. */
export interface FieldMessage<F extends string = string> {
  readonly field: F;
  readonly message: string;
}

/**
 * Design 12.4: a required text field left blank, with the API's own sentence, for example "Name is required.", so the
 * user sees the same words whether the front end or the API finds it. Blank means empty or only spaces, as the API
 * judges names, emails and reasons. Returns null when the field is filled.
 */
export function checkRequired<F extends string>(field: F, value: string, message: string): FieldMessage<F> | null {
  return value.trim() === '' ? { field, message } : null;
}

/**
 * Design 12.4, 7.1: a required password field left empty, for example "Current password is required.". Only an empty
 * field counts: a password made of spaces is still a password, as the API judges it (decision #262 b), so the API's
 * policy decides about it. Returns null when the field holds anything.
 */
export function checkRequiredPassword<F extends string>(
  field: F,
  value: string,
  message: string,
): FieldMessage<F> | null {
  return value === '' ? { field, message } : null;
}

/**
 * The result of {@link checkDecimal}: the value ready to send (null for an optional field left empty), or the message
 * to show. A "discriminated union", as `ApiResult` in src/api/http.ts: `ok` says which case it is.
 */
export type DecimalCheck<F extends string = string> =
  | { readonly ok: true; readonly value: ExactDecimal | null }
  | { readonly ok: false; readonly problem: FieldMessage<F> };

/**
 * F-7, design 12.7: checks a quantity or amount field when the form is sent (never while typing). Spaces before and
 * after are removed; then the value must be one or more digits with at most one dot. "1,5", "1 000", "-5" and "1e3"
 * give "Enter a number such as 995 or 995.5." and nothing is sent. A good value comes back as an `ExactDecimal`, the
 * typed digits, which the request writes as a JSON number with no rounding (architecture 16).
 *
 * An empty field gives `requiredMessage` (the API's wording, for example "Quantity is required.") when one is given,
 * and otherwise counts as "not filled in" (`value` null), for the forms that send only the rows that were filled.
 */
export function checkDecimal<F extends string>(field: F, typed: string, requiredMessage?: string): DecimalCheck<F> {
  if (typed.trim() === '') {
    return requiredMessage === undefined
      ? { ok: true, value: null }
      : { ok: false, problem: { field, message: requiredMessage } };
  }
  const value = parseTypedDecimal(typed);
  return value === null ? { ok: false, problem: { field, message: numberFormatText } } : { ok: true, value };
}

/**
 * Design 12.4: gathers a form's checks into the problem to show, or null when every check passed (a passed check is
 * null). The messages keep the order given, which is the order of the fields on the form, so the message area reads
 * top to bottom like the form. A field with two failed checks shows both under it.
 */
export function checksProblem<F extends string>(checks: readonly (FieldMessage<F> | null)[]): FormProblem<F> | null {
  const messages: string[] = [];
  const fields: Partial<Record<F, string[]>> = {};
  for (const check of checks) {
    if (check === null) {
      continue;
    }
    messages.push(check.message);
    (fields[check.field] ??= []).push(check.message);
  }
  return messages.length === 0 ? null : { nothingChanged: false, messages, fields };
}

/** Options for {@link failureProblem}. */
export interface FailureProblemOptions {
  /**
   * Design 12.4: whether the request was a change. A refused change shows "Nothing was changed." first; a refused
   * read or sign-in does not (decision #262 c). True unless given, because forms send changes.
   */
  readonly change?: boolean;
  /**
   * The map from body position to form row, for the one form that sends only some of its rows (design 12.4, 16.10);
   * see `fieldErrors` in src/api/http.ts.
   */
  readonly rowForPosition?: readonly number[];
}

/**
 * F-1, F-2, design 12.4: what a form shows when its request failed. The message area holds the API's `detail` word for
 * word (or the fixed sentence for no answer or no message). Each `errors` key that names one of `formFields` is also
 * put under that field, its message unchanged; any other key is in the message area only, which already holds the
 * whole `detail`.
 *
 * Returns null when the session ended (`401` `not-authenticated`): the session module is already loading the sign-in
 * screen, so the form shows nothing (architecture 15).
 */
export function failureProblem<F extends string>(
  failure: ApiFailure,
  formFields: readonly F[],
  options: FailureProblemOptions = {},
): FormProblem<F> | null {
  const text = failureText(failure);
  if (text === null) {
    return null;
  }
  const errors = fieldErrors(failure, options.rowForPosition);
  const fields: Partial<Record<F, readonly string[]>> = {};
  for (const field of formFields) {
    const messages = errors[field];
    if (messages !== undefined && messages.length > 0) {
      fields[field] = messages;
    }
  }
  return {
    // Design 12.4: only a refusal with the API's message says nothing was changed. With no answer the change may have
    // been made (F-2: it is never sent again by itself), and an answer with no message says nothing either way.
    nothingChanged: (options.change ?? true) && failure.kind === 'refused',
    messages: [text],
    fields,
  };
}
