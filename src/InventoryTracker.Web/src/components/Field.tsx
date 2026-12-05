/**
 * A labelled text field with its hint and its error message (design 12.4, 17.5, 18.7 and 19; PRD F-1, section 18).
 */
import type { Ref } from 'react';
import { SafeText } from './SafeText';

/** The props of {@link Field}. */
export interface FieldProps {
  /**
   * The input's `id` and `name`. Use the API's field name where there is one (`currentPassword`, `quantity`), so the
   * refusal's `errors` key and the field match (design 12.4). Each id must be unique on the page.
   */
  readonly id: string;
  /** The visible label above the field (design 18.7). Never replaced by a placeholder (design 19). */
  readonly label: string;
  /** What the field holds now: React's state, not the page's (a "controlled" input; see below). */
  readonly value: string;
  /** Called with the new text at each change. */
  readonly onChange: (value: string) => void;
  /** `text` unless given. `date` draws the browser's date field, whose value is "2026-11-28" (design 16.4). */
  readonly type?: 'text' | 'email' | 'password' | 'date';
  /**
   * True for a text area of several lines (design 17.5: 88 px tall to start, the user can make it taller), for notes.
   * `type`, `autoComplete`, `inputMode` and `ref` are for a one-line input and are not used then.
   */
  readonly multiline?: boolean;
  /**
   * For a quantity field (design 16.4, 17.5): the unit's name beside the field, in the muted style, read after the
   * label. An empty text keeps the place blank (no record chosen yet). Leave it out for a field with no unit.
   * The unit comes from the API, so it is drawn with `SafeText`.
   */
  readonly unit?: string;
  /** The browser's autofill hint, for example `current-password` or `new-password` (design 16.1, 16.2). */
  readonly autoComplete?: string;
  /** `decimal` for quantity and amount fields, so a phone shows a number pad (design 12.7). */
  readonly inputMode?: 'decimal' | 'numeric';
  /** False to switch the browser's spell check off (emails, design 16.1). */
  readonly spellCheck?: boolean;
  /** The line under the field that says what goes in (design 18.7), for example the password rule. */
  readonly hint?: string;
  /** The messages for this field from a failed check or a refusal (F-1); none, or an empty list, for no error. */
  readonly errors?: readonly string[] | undefined;
  /** React 19 passes `ref` to a component like any other prop; the screen uses it to move focus into the field. */
  readonly ref?: Ref<HTMLInputElement>;
}

/**
 * Design 12.4 and 17.5: one field of the form pattern, top to bottom: the label (tied to the input by `for`, so a click
 * on it moves into the field and a screen reader reads it as the field's name), the input, the error message under it
 * when there is one, then the hint.
 *
 * **A controlled input.** React holds what is typed (`value`, from the screen's state) and the input shows exactly
 * that; each key press calls `onChange`, the screen stores the new text, and React draws it. So the screen always
 * knows the input, and can keep it after a refusal or empty a password field (F-1, row 84) by changing its state.
 *
 * **When the field has a message** (F-1, design 12.4, 19):
 *
 * - `aria-invalid="true"` tells assistive technology the value was not accepted; the stylesheet draws the 2 px red
 *   border on the same attribute (design 17.5), so what is seen and what is heard never disagree.
 * - `aria-describedby` names the ids of the elements that describe the field, the error first, then the unit of a
 *   quantity field, then the hint, so a screen reader reads the label, then "Error: ...", then "kg" and the hint, when
 *   focus enters the field.
 * - The message starts with "Error:" (design 17.5, 19: errors are not shown by colour alone). The stylesheet writes
 *   it before every `.error` paragraph (`.error::before { content: "Error: "; }`), and browsers include generated
 *   text like this in what a screen reader reads, so the API's message itself is shown as it came.
 *
 * Messages from the API are text from people's input (a name inside "Cheese: send must be..."), so they go through
 * `SafeText` (design 12.8).
 */
export function Field({
  id,
  label,
  value,
  onChange,
  type = 'text',
  multiline = false,
  unit,
  autoComplete,
  inputMode,
  spellCheck,
  hint,
  errors,
  ref,
}: FieldProps) {
  const hasErrors = errors !== undefined && errors.length > 0;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const unitId = `${id}-unit`;
  const hasUnit = unit !== undefined && unit !== '';
  const describedBy = [hasErrors ? errorId : null, hasUnit ? unitId : null, hint !== undefined ? hintId : null].filter(
    (part) => part !== null,
  );
  // The attributes a one-line input and a text area share.
  const shared = {
    id,
    name: id,
    value,
    'aria-invalid': hasErrors ? true : undefined,
    'aria-describedby': describedBy.length > 0 ? describedBy.join(' ') : undefined,
  } as const;
  const control = multiline ? (
    <textarea
      className="input"
      {...shared}
      spellCheck={spellCheck}
      onChange={(event) => onChange(event.target.value)}
    />
  ) : (
    <input
      // Design 17.5: a quantity is the number-as-text field, right-aligned and 140 px wide (full width on a phone).
      className={unit !== undefined ? 'input input--qty' : 'input'}
      {...shared}
      type={type}
      autoComplete={autoComplete}
      inputMode={inputMode}
      spellCheck={spellCheck}
      onChange={(event) => onChange(event.target.value)}
      ref={ref}
    />
  );

  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {unit !== undefined ? (
        // Design 16.4, 17.5: the unit sits beside the field, and is read after it through aria-describedby.
        <div className="with-unit">
          {control}
          <span className="unit" id={unitId}>
            {hasUnit ? <SafeText text={unit} /> : null}
          </span>
        </div>
      ) : (
        control
      )}
      {hasErrors ? <FieldError id={errorId} messages={errors} /> : null}
      {hint !== undefined ? (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** The props of {@link FieldError}. */
export interface FieldErrorProps {
  /** The id the field's `aria-describedby` names. */
  readonly id: string;
  /** The field's messages, each as it came; several are joined with a space, as the API joins them in `detail`. */
  readonly messages: readonly string[];
}

/**
 * Design 12.4 and 17.5: a field's error message under it, in the stylesheet's `error` style ("Error: " written before
 * it, red, bold). Exported for fields that are not a plain text input (a picker, a line in a table, T-047 on).
 */
export function FieldError({ id, messages }: FieldErrorProps) {
  return (
    <p className="error" id={id}>
      <SafeText text={messages.join(' ')} />
    </p>
  );
}
