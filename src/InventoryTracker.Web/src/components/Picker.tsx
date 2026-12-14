/**
 * The picker: choose one item, customer or unit from a list of every such record (PRD F-13; design 12.9, 12.8, 17.5,
 * 19, 20.3; decision #220; architecture 18).
 *
 * It is a text field with a list under it. Typing narrows the list; choosing an option fills the field with the
 * record's name and shows its id (and unit) in a fixed suffix inside the field box. The screen holds what the field
 * shows ({@link PickerValue}) and loads the records with `useApiRead` (src/components/useApiRead.ts), so it knows when
 * the source is empty and can hide its send button (AC-39.4).
 *
 * **Only a chosen record is sent** (F-13: "The user cannot send an id that was not chosen from the list"). The text a
 * person types is never turned into an id. Two look-alike names ("Deli Norte" and the same name with a Cyrillic "o")
 * would otherwise be a guess, and the id is what tells them apart (SEC-25, AC-37.4). So the value has two parts: the
 * typed `text`, and the `chosen` record, set only by picking an option and cleared by any typing. The screen sends
 * `chosen.id`, and {@link checkPicked} refuses typed but unchosen text with "Choose a material from the list." before
 * anything is sent.
 */
import { memo, useEffect, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react';
import { showDirectionCharacters } from '../format/direction';
import { idText, inactiveText } from '../format/names';
import { countText } from './CountLine';
import { FieldError } from './Field';
import type { FieldMessage } from './formChecks';
import { LoadFailure, loadingText } from './LoadState';
import { SafeText } from './SafeText';
import type { ApiRead } from './useApiRead';

/**
 * What a picker can offer: any record with an id and a name. Items also have a `unit` (shown after the id, design
 * 12.9) and customers an `isActive` flag (" (inactive)" after the id when false, F-10). The API's `Item`, `Customer`
 * and `Unit` types (src/api/) fit this shape as they are, so the chosen record is the API's own, with every field.
 */
export interface PickerRecord {
  readonly id: number;
  readonly name: string;
  readonly unit?: string;
  readonly isActive?: boolean;
}

/** What the picker's field holds: the text shown, and the record chosen from the list (null until one is chosen). */
export interface PickerValue<R extends PickerRecord> {
  readonly text: string;
  readonly chosen: R | null;
}

/** An empty picker: no text and nothing chosen. It fits every record type. */
export const emptyPick: PickerValue<never> = { text: '', chosen: null };

/** Design 12.9, 18.3: typed but unchosen text, by picker. Nothing is sent. */
export const chooseFromListText = {
  item: 'Choose an item from the list.',
  material: 'Choose a material from the list.',
  customer: 'Choose a customer from the list.',
  unit: 'Choose a unit from the list.',
} as const;

/** Design 12.9, 18.4: the line above the options when nothing matches the typed text. */
export const noMatchesText = 'No matches. Check the spelling or type an id.';

// The middle dot (U+00B7) between the id and the unit, "(#3) . kg", built from its code point so no editor or tool can
// change it.
const middleDot = String.fromCodePoint(0x00b7);

/**
 * F-13, design 12.9: the records the typed text matches, in the API's order. A record matches when its name contains
 * the text, ignoring letter case, or when its id equals the typed number (a leading "#" is ignored, so "#7" and "7"
 * both find record 7). The record whose id matches comes first, so typing an id and pressing Enter chooses it. Spaces
 * around the text are ignored, and no text matches every record.
 *
 * Work for 500 records is one pass of 500 short comparisons per key press: well under a millisecond, far inside the
 * 1 second F-13 allows, so nothing is cached or delayed.
 */
export function narrowRecords<R extends PickerRecord>(records: readonly R[], typed: string): readonly R[] {
  const text = typed.trim();
  if (text === '') {
    return records;
  }
  const digits = text.startsWith('#') ? text.slice(1) : text;
  const byId = /^\d+$/.test(digits) ? records.find((record) => record.id === Number(digits)) : undefined;
  const lowerText = text.toLowerCase();
  const byName = records.filter((record) => record !== byId && record.name.toLowerCase().includes(lowerText));
  return byId === undefined ? byName : [byId, ...byName];
}

/**
 * The result of {@link checkPicked}: the chosen record, or the message to show. A "discriminated union", as
 * `DecimalCheck` in ./formChecks.ts.
 */
export type PickCheck<R extends PickerRecord, F extends string = string> =
  | { readonly ok: true; readonly record: R }
  | { readonly ok: false; readonly problem: FieldMessage<F> };

/**
 * F-13, design 12.9 and 12.4: the picker's check when the form is sent. A chosen record passes. An empty field gives
 * `requiredMessage`, the API's own wording ("Item is required."). Text that was typed but not chosen gives
 * `unchosenMessage` (one of {@link chooseFromListText}), and nothing is sent: only a chosen record's id ever is.
 */
export function checkPicked<R extends PickerRecord, F extends string>(
  field: F,
  value: PickerValue<R>,
  requiredMessage: string,
  unchosenMessage: string,
): PickCheck<R, F> {
  if (value.chosen !== null) {
    return { ok: true, record: value.chosen };
  }
  return { ok: false, problem: { field, message: value.text.trim() === '' ? requiredMessage : unchosenMessage } };
}

/**
 * How a picker is named: by its own visible label (a form field, design 16, 18.7), or, in a line table, by elements
 * already on the page (design 19, 20.3; decision #323). Exactly one of the two is given. A "union" type says so:
 * TypeScript accepts props that match either side, and `?: undefined` on the other name makes giving both an error.
 */
export type PickerNaming =
  | {
      /** The visible label (design 16, 18.7), for example "Raw material". */
      readonly label: string;
      readonly labelledBy?: undefined;
    }
  | {
      /**
       * Design 19, 20.3: in a line table, the ids (separated by spaces) of the elements that name the input, for
       * example its column heading and a hidden "Line 1" in its row, so a screen reader hears "Raw material Line 1".
       * The picker then draws no label of its own: the column heading is the visible label (and the phone layout
       * shows it above the cell). The option list is named the same way.
       */
      readonly labelledBy: string;
      readonly label?: undefined;
    };

/** The props of {@link Picker}: what it shows and holds ({@link PickerFieldProps}) and how it is named. */
export type PickerProps<R extends PickerRecord> = PickerFieldProps<R> & PickerNaming;

/** The props of {@link Picker} other than its name ({@link PickerNaming}). */
export interface PickerFieldProps<R extends PickerRecord> {
  /**
   * The input's `id` and `name`: the API's field name (`itemId`, `customerId`, `unitId`), so a refusal's `errors` key
   * and the field match (design 12.4). Unique on the page; the picker's other ids are built from it.
   */
  readonly id: string;
  /** The line under the field, for example "Active customers only. Type part of the name or the id." (design 18.7). */
  readonly hint?: string;
  /**
   * Design 16.14, 16.21 (decision #335): the empty text of an optional filter picker, for example "Any material", shown
   * greyed inside the field while nothing is chosen and nothing is typed. It says what an empty filter means; it is
   * never the field's name (design 19: "A placeholder is never a label"), so the visible label stays.
   */
  readonly placeholder?: string;
  /** The records, read with `useApiRead` and every page of the list (design 12.9); kept for the life of the screen. */
  readonly source: ApiRead<readonly R[]>;
  /** The records' plural noun for "Loading raw materials..." (design 12.9, 18.1). */
  readonly pluralNoun: string;
  /**
   * Design 12.9, 18.4: the screen's sentence when the source has no records at all, for example "No raw materials yet.
   * A Manager adds them." It replaces the picker; the screen then hides its send button.
   */
  readonly emptyText: string;
  /** What the field holds (a "controlled" component, like `Field`): the screen keeps it in its state. */
  readonly value: PickerValue<R>;
  /** Called with the new value when the user types or chooses. */
  readonly onChange: (value: PickerValue<R>) => void;
  /** The messages for this field from a failed check or a refusal (F-1). */
  readonly errors?: readonly string[] | undefined;
  /** The text input's element, so the screen can move focus into the picker (AC-39.2). */
  readonly ref?: Ref<HTMLInputElement>;
}

/**
 * F-13, design 12.9: the picker, built on the ARIA 1.2 **combobox** pattern.
 *
 * **ARIA** ("Accessible Rich Internet Applications") is a set of attributes that tell assistive technology, such as a
 * screen reader, what an element is and what state it is in, where HTML has no element of its own. HTML has no
 * "text field with a list of choices it narrows", so the picker says it with ARIA (architecture 18: ARIA only where
 * HTML has no element):
 *
 * - `role="combobox"` on the text input: "a field that controls a pop-up list". A screen reader then says
 *   "Raw material, combobox" and knows the arrow keys are for the list.
 * - `aria-expanded` on the input: whether the list is open now ("expanded" or "collapsed" is read out).
 * - `aria-controls` on the input names the list's id, so the two are tied together. It is set only while the list is
 *   on the page: it must name an element that exists.
 * - `role="listbox"` on the list, and `role="option"` on each record in it: "a list of choices".
 * - `aria-activedescendant` on the input names the option highlighted by the arrow keys. **Focus never leaves the
 *   input** (so typing keeps working); the screen reader reads the option this attribute points at as if it had
 *   focus. The highlighted option also has `aria-selected="true"` and the green tint (design 17.5).
 * - The match count ("12 matches") has `role="status"`, a polite live region read when the user pauses (design 19).
 * - The chosen record's id and unit, in the suffix, are read after the label through `aria-describedby`, because they
 *   are not part of the input's text (design 12.9).
 *
 * **Keyboard** (design 12.9, 19): Down or Up opens the list, then moves the highlight; Enter chooses; Escape closes the
 * list and puts back the record chosen before the typing. Tab leaves as usual and closes the list. Typing narrows the
 * list, highlights its first match, and clears the choice. A mouse or a touch chooses with a click on an option.
 *
 * **States** (design 12.9, 17.5): while the records load, the field is read-only and, after 300 ms, the list place says
 * "Loading raw materials..."; if loading fails, the message and Try again are under the field; with no records at all,
 * the screen's sentence replaces the picker. An optional filter picker may show its empty text ("Any material") while
 * nothing is chosen or typed (design 16.14, decision #335).
 */
export function Picker<R extends PickerRecord>({
  id,
  label,
  labelledBy,
  hint,
  placeholder,
  source,
  pluralNoun,
  emptyText,
  value,
  onChange,
  errors,
  ref,
}: PickerProps<R>) {
  const [open, setOpen] = useState(false);
  // The highlighted option's place in the narrowed list. Kept within the list when drawn.
  const [active, setActive] = useState(0);
  // Design 12.9: the record chosen before the user started typing over it, put back by Escape.
  const [beforeTyping, setBeforeTyping] = useState<R | null>(null);

  const { state } = source;
  const records = state.kind === 'loaded' ? state.data : null;
  // With a record chosen, the field shows its name: the list then offers every record, the chosen one highlighted, so
  // the user can change it. While typing, the list is narrowed by the text.
  const matches = records === null ? [] : narrowRecords(records, value.chosen === null ? value.text : '');
  const activeIndex = Math.min(active, matches.length - 1);
  const activeRecord = open ? matches[activeIndex] : undefined;
  const listShown = open && matches.length > 0;

  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const suffixId = `${id}-suffix`;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const optionId = (record: R) => `${id}-option-${record.id}`;

  // Keep the highlighted option in view when the arrow keys move it past the list's 280 px (design 17.5). An effect
  // runs after React has drawn the change, so the option is on the page by then.
  useEffect(() => {
    if (activeRecord === undefined) {
      return;
    }
    const option = document.getElementById(`${id}-option-${activeRecord.id}`);
    // jsdom, the tests' simulated page, has no layout and no scrollIntoView; real browsers all do.
    option?.scrollIntoView?.({ block: 'nearest' });
  }, [activeRecord, id]);

  if (records !== null && records.length === 0) {
    // AC-39.4, design 12.9: no records of this kind at all. The sentence replaces the picker, so nothing can be chosen.
    return (
      <div className="field">
        <p>{emptyText}</p>
      </div>
    );
  }

  function openList() {
    setOpen(true);
    // The chosen record highlighted (the list then offers every record), or the first one.
    const chosen = value.chosen;
    const chosenIndex =
      chosen === null || records === null ? -1 : records.findIndex((record) => record.id === chosen.id);
    setActive(Math.max(chosenIndex, 0));
  }

  function choose(record: R) {
    // F-13: the only place a record becomes the value. The field shows its name; the suffix shows its id and unit.
    // AC-37.3, design 12.8: the name's direction characters are shown as markers ("Milk[U+202E]gnp.exe"), not obeyed.
    // The field only shows the chosen record (its id is what is sent), so the edit-field rule of holding the stored
    // text exactly does not apply; raw, "Milk" + U+202E + "gnp.exe" would be drawn reordered as "Milkexe.png". Escape
    // puts a record back through here too.
    onChange({ text: showDirectionCharacters(record.name), chosen: record });
    setOpen(false);
    setBeforeTyping(null);
  }

  function typeText(text: string) {
    // Design 12.9: typing after choosing clears the choice (the old record is kept for Escape only).
    if (value.chosen !== null) {
      setBeforeTyping(value.chosen);
    }
    onChange({ text, chosen: null });
    setOpen(true);
    setActive(0);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (records === null) {
      // Still loading, or failed: there is nothing to choose from.
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        // preventDefault keeps the browser from moving the text cursor to the start or end of the field.
        event.preventDefault();
        if (!open) {
          openList();
        } else {
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive(Math.min(Math.max(activeIndex + step, 0), matches.length - 1));
        }
        break;
      }
      case 'Enter':
        // Enter chooses the highlighted option instead of sending the form. With the list closed, or no option to
        // choose, Enter sends the form as usual (and an unchosen text is then refused, F-13).
        if (activeRecord !== undefined) {
          event.preventDefault();
          choose(activeRecord);
        }
        break;
      case 'Escape':
        if (open) {
          // preventDefault tells an enclosing dialog (src/components/Dialog.tsx) that this Escape was handled here,
          // so it closes the list only, not the dialog.
          event.preventDefault();
          setOpen(false);
          if (beforeTyping !== null) {
            choose(beforeTyping);
          }
        }
        break;
    }
  }

  // A press on the list must not take focus from the input: the input would lose focus (and close the list) before
  // the option's click arrived. preventDefault on the press keeps focus where it is; the click still happens.
  function keepFocus(event: MouseEvent) {
    event.preventDefault();
  }

  // A click (or tap) on an option chooses it. One handler on the list, which finds the option clicked, rather than one
  // per option: the options can then be memoised (see PickerOption) without holding a handler from an older draw.
  function chooseClicked(event: MouseEvent<HTMLUListElement>) {
    const option = event.target instanceof Element ? event.target.closest('[role="option"]') : null;
    const record = matches.find((candidate) => optionId(candidate) === option?.id);
    if (record !== undefined) {
      choose(record);
    }
  }

  const invalid = errors !== undefined && errors.length > 0;
  const describedBy = [
    value.chosen !== null ? suffixId : null,
    invalid ? errorId : null,
    hint !== undefined ? hintId : null,
  ].filter((part) => part !== null);

  return (
    <div className="field">
      {/* Decision #323: with `labelledBy` (a line table) the elements it names are the label, so none is drawn here. */}
      {labelledBy === undefined ? (
        <label className="label" id={labelId} htmlFor={id}>
          {label}
        </label>
      ) : null}
      <div className="picker">
        {/* Design 17.5: the field box draws the focus ring and the error border around the input and the suffix. */}
        <div className={invalid ? 'picker__field is-invalid' : 'picker__field'}>
          <input
            id={id}
            name={id}
            type="text"
            role="combobox"
            // Decision #323: in a line table, named by the given elements (a column heading and the row); otherwise by
            // the <label> above, through its `htmlFor`.
            aria-labelledby={labelledBy}
            aria-expanded={listShown}
            aria-controls={listShown ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={activeRecord !== undefined ? optionId(activeRecord) : undefined}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedBy.length > 0 ? describedBy.join(' ') : undefined}
            // The browser's own suggestions would cover the list.
            autoComplete="off"
            // Design 12.9, 17.5: read-only while the records load (or after a failed load): nothing to choose yet.
            readOnly={records === null}
            // Decision #335: the empty text only while the field is empty and nothing is chosen. A browser already
            // stops drawing a placeholder once the field has text, but it still hands the attribute to assistive
            // technology; leaving it out once the user types or chooses keeps "Any material" from being announced
            // beside a chosen "Cheese". The <label> above (or `labelledBy`) stays the name.
            placeholder={value.text === '' && value.chosen === null ? placeholder : undefined}
            value={value.text}
            ref={ref}
            onChange={(event) => typeText(event.target.value)}
            onKeyDown={handleKeyDown}
            onClick={() => {
              if (records !== null && !open) {
                openList();
              }
            }}
            onBlur={() => setOpen(false)}
          />
          {/* Design 12.9, decision #220: the chosen record's id and unit in a suffix that never shrinks; only the name
              in the input may end in an ellipsis. Hidden while typing, because nothing is chosen then. */}
          {value.chosen !== null ? (
            <span className="picker__id" id={suffixId}>
              <RecordSuffix record={value.chosen} />
            </span>
          ) : null}
        </div>
        {open && records !== null ? (
          <div className="picker__list" onMouseDown={keepFocus}>
            <p className="picker__count" role="status">
              {matches.length === 0
                ? noMatchesText
                : countText(matches.length, { singular: 'match', plural: 'matches' })}
            </p>
            {listShown ? (
              <ul id={listId} role="listbox" aria-labelledby={labelledBy ?? labelId} onClick={chooseClicked}>
                {matches.map((record, index) => (
                  // The record's id is a stable key: React keeps each option's element while the list narrows.
                  <PickerOption
                    key={record.id}
                    record={record}
                    optionId={optionId(record)}
                    selected={index === activeIndex}
                  />
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {state.kind === 'loading' && state.slow ? (
          // Design 12.9, 12.11: "Loading raw materials..." in the list's place, once 300 ms have passed.
          <div className="picker__list">
            <p className="picker__count" role="status">
              {loadingText(pluralNoun)}
            </p>
          </div>
        ) : null}
      </div>
      {invalid ? <FieldError id={errorId} messages={errors} /> : null}
      {/* Design 12.9: a failed load shows the F-1 or F-2 message under the field, with Try again. */}
      <LoadFailure read={source} />
      {hint !== undefined ? (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** The props of {@link PickerOption}. */
interface PickerOptionProps {
  readonly record: PickerRecord;
  /** The option's id, which the combobox's `aria-activedescendant` names when it is highlighted. */
  readonly optionId: string;
  /** True for the highlighted option: `aria-selected="true"` and the green tint (design 17.5). */
  readonly selected: boolean;
}

/**
 * Design 12.9: one option, the name (which wraps inside the option) and then the id and unit (which stay whole on the
 * right).
 *
 * **`memo`.** React draws a component again whenever its parent draws again, and the picker draws again at every key
 * press. With 500 options that is 500 options redrawn per key, most of them unchanged. `memo` makes React skip an
 * option whose props are the same as last time (the same record object, id and highlight), so a key press redraws only
 * what changed. Measured with src/components/Picker.test.tsx, key presses over 500 records became about four times
 * faster in the test page (F-13 allows 1 second).
 */
const PickerOption = memo(function PickerOption({ record, optionId, selected }: PickerOptionProps) {
  return (
    <li id={optionId} className="option" role="option" aria-selected={selected}>
      <SafeText text={record.name} />
      <span className="num">
        <RecordSuffix record={record} />
      </span>
    </li>
  );
});

/** The props of {@link RecordSuffix}. */
interface RecordSuffixProps {
  readonly record: PickerRecord;
}

/**
 * Design 12.9, F-10: what follows a record's name, "(#3) . kg" for an item, "(#4)" for a customer (with " (inactive)"
 * when it is deactivated), "(#1)" for a unit. The unit is API text, so it is a `SafeText`.
 */
function RecordSuffix({ record }: RecordSuffixProps) {
  return (
    <>
      {idText(record.id)}
      {record.unit !== undefined ? (
        <>
          {` ${middleDot} `}
          <SafeText text={record.unit} />
        </>
      ) : null}
      {record.isActive === false ? inactiveText : null}
    </>
  );
}

