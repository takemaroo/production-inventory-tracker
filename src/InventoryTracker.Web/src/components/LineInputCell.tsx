/**
 * `LineInputCell`: the cell of a line table that holds a row's number input (design 12.4, 12.7, 16.8 to 16.10, 16.13,
 * 17.5, 19, 20.3; decisions #325 b, #328 b). Send materials, Complete order and Request extra material use it; Send a
 * complementary order (T-057) is meant to.
 *
 * It draws, inside one `<td role="cell">` of a `LineTable` (./LineTable.tsx) row:
 *
 * - the input, a text field with `inputmode="decimal"` (design 12.7: a phone shows a number pad and the browser does
 *   not reformat what is typed), right-aligned and 140 px wide, full width on a phone (the stylesheet's `input--qty`);
 * - the unit beside it, when the screen gives one (design 16.8, 16.9: "the unit beside it"; Request extra material has
 *   a Unit column instead, design 16.10);
 * - the row's message under it, through `FieldError` ("Error: " first, design 17.5).
 *
 * **Its name.** A line table has no `<label>` per input: design 19 names each input by its column heading plus its row,
 * "Quantity to send Cheese". `aria-labelledby` lists two ids, the heading's (`LineTableColumn.id`) and the row's name
 * cell's, and a screen reader reads their texts in that order as the input's name.
 *
 * **Its description** (design 12.4, 19): `aria-describedby` names the message first, then the unit, as `Field` does
 * (./Field.tsx), so a screen reader reads the name, then "Error: ...", then "kg". With a message the input also has
 * `aria-invalid="true"`, which the stylesheet draws as the red border.
 *
 * The cell holds no state of its own: what is typed is the screen's (a controlled input, see ./Field.tsx).
 */
import { FieldError } from './Field';
import { SafeText } from './SafeText';

/** The props of {@link LineInputCell}. */
export interface LineInputCellProps {
  /**
   * The input's `id` and `name`, unique on the page, for example `quantity-3`. The message and the unit take
   * `{id}-error` and `{id}-unit`, which tests and end-to-end specs look up.
   */
  readonly id: string;
  /** The column heading's words, the cell's `data-label` (shown above the input on a phone, design 20.3). */
  readonly header: string;
  /** The id of the column heading (`LineTableColumn.id`), the first half of the input's name. */
  readonly headingId: string;
  /** The id of the row's name cell (the material), the second half of the input's name. */
  readonly rowNameId: string;
  /** The unit drawn beside the input, API text; left out when the table shows the unit in a column of its own. */
  readonly unit?: string;
  /** What is typed, unchanged (design 12.7: checked when the form is sent, never while typing). */
  readonly value: string;
  /** Called with the new text at each change. */
  readonly onChange: (text: string) => void;
  /** The row's messages from a failed check or a refusal; none, or an empty list, for no error. */
  readonly errors: readonly string[] | undefined;
}

/** Draws a line table's input cell: the input named by its heading and row, the unit beside it, the message under it. */
export function LineInputCell({ id, header, headingId, rowNameId, unit, value, onChange, errors }: LineInputCellProps) {
  const errorId = `${id}-error`;
  const unitId = `${id}-unit`;
  const invalid = errors !== undefined && errors.length > 0;
  const describedBy = [invalid ? errorId : null, unit !== undefined ? unitId : null].filter((part) => part !== null);
  const input = (
    <input
      // Design 17.5: the number-as-text field, right-aligned, 140 px wide (full width on a phone).
      className="input input--qty"
      id={id}
      name={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-labelledby={`${headingId} ${rowNameId}`}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy.length > 0 ? describedBy.join(' ') : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
  return (
    <td role="cell" className="wide" data-label={header}>
      {unit !== undefined ? (
        <div className="with-unit">
          {input}
          <span className="unit" id={unitId}>
            <SafeText text={unit} />
          </span>
        </div>
      ) : (
        input
      )}
      {invalid ? <FieldError id={errorId} messages={errors} /> : null}
    </td>
  );
}
