/**
 * `FilterBar` and `SelectFilter`: a list's filters (design 12.6 item 2, 17.5, 20.2; F-6; decision #201).
 *
 * The bar holds the API's filters for that list as labelled fields, then "Apply filters". Nothing is requested until
 * Apply filters is pressed, or Enter in a field, so moving through a drop-down with the arrow keys does not reload the
 * list on every step (decision #201). The screen keeps the values being chosen (`useFilterDraft` in
 * ./useListAddress.ts) and applies them into the address (`applyFilters`), which shows page 1.
 *
 * On a phone the stylesheet stacks the fields and makes Apply filters full width (design 20.2).
 */
import { useId, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

/** Design 18.2: the filter bar's button. */
export const applyFiltersText = 'Apply filters';

/** The props of {@link FilterBar}. */
export interface FilterBarProps {
  /** Called when Apply filters or Enter in a field is pressed. */
  readonly onApply: () => void;
  /** The fields, for example a {@link SelectFilter}. */
  readonly children: ReactNode;
}

/**
 * The filter bar: a `<form>`, so Enter in a text field submits it as browsers do, and Apply filters is its submit
 * button. Submitting never loads a new page: `preventDefault()` stops the browser's own form sending, and the screen
 * changes the address instead.
 */
export function FilterBar({ onApply, children }: FilterBarProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onApply();
  }

  // Design 12.6: "or Enter in a field". Browsers submit a form on Enter in a text field, but not on Enter in a closed
  // drop-down, so that case is added here. (While a drop-down's list is open, Enter chooses an option and the page
  // never sees the key.)
  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Enter' && event.target instanceof HTMLSelectElement) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }

  return (
    // noValidate: the browser's own check bubbles are off; any check uses the design's texts (design 12.4).
    <form className="filters" noValidate onSubmit={handleSubmit} onKeyDown={handleKeyDown}>
      {children}
      <button className="btn btn--secondary" type="submit">
        {applyFiltersText}
      </button>
    </form>
  );
}

/** One choice of a {@link SelectFilter}: the API's value ("" for "not set") and the words shown for it. */
export interface FilterOption {
  readonly value: string;
  readonly label: string;
}

/** The props of {@link SelectFilter}. */
export interface SelectFilterProps {
  /** The field's label, design 16's words ("Type"). */
  readonly label: string;
  /** The API's parameter name ("itemType"), also the field's name. */
  readonly name: string;
  /** The choices in order; the first is usually "All ..." with the value "". */
  readonly options: readonly FilterOption[];
  /** The value chosen, "" for not set. */
  readonly value: string;
  readonly onChange: (value: string) => void;
}

/**
 * Design 17.5: a filter as a native `<select>` (the one place selects are used), with its visible label tied to it by
 * `htmlFor` and `id` (design 19: every field has a label), so clicking the label focuses the field and a screen reader
 * names it.
 */
export function SelectFilter({ label, name, options, value, onChange }: SelectFilterProps) {
  const id = useId();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <select className="input" id={id} name={name} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
