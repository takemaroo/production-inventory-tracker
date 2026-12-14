import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { noAnswerText, type ApiResult } from '../api/http';
import {
  checkPicked,
  chooseFromListText,
  emptyPick,
  narrowRecords,
  noMatchesText,
  Picker,
  type PickerRecord,
  type PickerValue,
} from './Picker';
import { useApiRead } from './useApiRead';

// Tests of the shared picker (F-13; design 12.9, 12.8, 17.5, 19; decision #220). The picker is drawn alone, in a small
// form, with its records from a stand-in read function: the API itself is not involved here. Record a receipt's tests
// (src/screens/receipts/RecordReceiptScreen.test.tsx) cover it on a real screen, with the stubbed request function.

afterEach(() => {
  cleanup();
});

// The ellipsis and the middle dot, built from their code points (U+2026, U+00B7), as the component builds them.
const ellipsis = String.fromCodePoint(0x2026);
const dot = String.fromCodePoint(0x00b7);

/** Design 12.9 examples: items with their unit. */
const cheese = { id: 3, name: 'Cheese', unit: 'kg' };
const potatoStarch = { id: 4, name: 'Potato starch', unit: 'kg' };
const shreddedCheese = { id: 7, name: 'Shredded cheese 1 kg bag', unit: 'Bag' };
const items: readonly PickerRecord[] = [cheese, potatoStarch, shreddedCheese];

/** A read that answers at once with these records. */
function loaded(records: readonly PickerRecord[]): () => Promise<ApiResult<readonly PickerRecord[]>> {
  return () => Promise.resolve({ ok: true, status: 200, data: records });
}

/** The props the harness passes on to the picker. */
interface HarnessProps {
  readonly load: () => Promise<ApiResult<readonly PickerRecord[]>>;
  readonly onSubmit?: () => void;
  /** The picker's empty text, when the test gives one (decision #335). */
  readonly placeholder?: string;
}

/**
 * A form holding one picker, as a screen holds it: the screen reads the records with useApiRead and keeps the value in
 * its state. The chosen id is printed under the form, so a test can see what the screen would send.
 */
function Harness({ load, onSubmit, placeholder }: HarnessProps) {
  const source = useApiRead(load);
  const [value, setValue] = useState<PickerValue<PickerRecord>>(emptyPick);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
    >
      <Picker
        id="itemId"
        label="Raw material"
        hint="Type part of the name or the id."
        placeholder={placeholder}
        source={source}
        pluralNoun="raw materials"
        emptyText="No raw materials yet. A Manager adds them."
        value={value}
        onChange={setValue}
      />
      <p data-testid="chosen">{value.chosen === null ? 'none' : String(value.chosen.id)}</p>
    </form>
  );
}

/** Draws the harness and waits until the records are in (the field is no longer read-only). */
async function drawPicker(records: readonly PickerRecord[] = items, onSubmit?: () => void): Promise<HTMLInputElement> {
  render(<Harness load={loaded(records)} onSubmit={onSubmit} />);
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
  await waitFor(() => expect(input.readOnly).toBe(false));
  return input;
}

/** The options' text, in order, as shown. */
function optionTexts(): (string | null)[] {
  return screen.queryAllByRole('option').map((option) => option.textContent);
}

/** The record the screen would send, or "none". */
function chosenId(): string | null {
  return screen.getByTestId('chosen').textContent;
}

/** The text of the elements the input's aria-describedby names, in order. */
function description(input: HTMLElement): (string | null)[] {
  return (input.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((id) => id !== '')
    .map((id) => document.getElementById(id)?.textContent ?? null);
}

describe('narrowRecords (F-13, design 12.9)', () => {
  // F-13: "Typing narrows the list to the records whose name contains the typed text, ignoring letter case".
  it('keeps the names that contain the text, ignoring letter case, in the API order', () => {
    expect(narrowRecords(items, 'CHEESE')).toEqual([cheese, shreddedCheese]);
    expect(narrowRecords(items, 'starch')).toEqual([potatoStarch]);
    expect(narrowRecords(items, '  cheese  ')).toEqual([cheese, shreddedCheese]);
    expect(narrowRecords(items, 'milk')).toEqual([]);
  });

  // F-13: "... or whose id equals the typed number"; design 12.9: a leading "#" is ignored.
  it('finds the record whose id equals the typed number, with or without "#", first', () => {
    expect(narrowRecords(items, '7')).toEqual([shreddedCheese]);
    expect(narrowRecords(items, '#7')).toEqual([shreddedCheese]);
    expect(narrowRecords(items, '#99')).toEqual([]);
    // A name holding the digits still matches; the id's record comes first.
    const bag1 = { id: 1, name: 'Bag 7 kg', unit: 'Bag' };
    expect(narrowRecords([bag1, shreddedCheese], '7')).toEqual([shreddedCheese, bag1]);
  });

  // Design 12.9: with nothing typed the list offers every record.
  it('offers every record when nothing is typed', () => {
    expect(narrowRecords(items, '')).toEqual(items);
  });
});

describe('checkPicked (F-13, design 12.9, 12.4)', () => {
  // F-13: "The user cannot send an id that was not chosen from the list"; design 12.9 and 18.3 give the texts.
  it('passes a chosen record, gives the required wording when empty, and refuses typed but unchosen text', () => {
    const check = (value: PickerValue<PickerRecord>) =>
      checkPicked('itemId', value, 'Item is required.', chooseFromListText.material);
    expect(check({ text: 'Cheese', chosen: cheese })).toEqual({ ok: true, record: cheese });
    expect(check(emptyPick)).toEqual({
      ok: false,
      problem: { field: 'itemId', message: 'Item is required.' },
    });
    expect(check({ text: 'Cheese', chosen: null })).toEqual({
      ok: false,
      problem: { field: 'itemId', message: 'Choose a material from the list.' },
    });
  });
});

describe('Picker (F-13, design 12.9)', () => {
  // Design 12.9, architecture 18: the ARIA 1.2 combobox pattern; the options show name, id and unit (F-10).
  it('opens a listbox of every record with its id and unit, tied to the combobox', async () => {
    const user = userEvent.setup();
    const input = await drawPicker();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-controls')).toBeNull();
    expect(input.getAttribute('aria-autocomplete')).toBe('list');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(description(input)).toEqual(['Type part of the name or the id.']);

    await user.click(input);

    const listbox = screen.getByRole('listbox', { name: 'Raw material' });
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-controls')).toBe(listbox.id);
    expect(optionTexts()).toEqual([
      `Cheese(#3) ${dot} kg`,
      `Potato starch(#4) ${dot} kg`,
      `Shredded cheese 1 kg bag(#7) ${dot} Bag`,
    ]);
    // Design 12.9, 19: the match count is a polite live region.
    expect(screen.getByRole('status').textContent).toBe('3 matches');
    // The first option is highlighted, and the combobox points at it.
    expect(input.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]?.id);
    expect(screen.getAllByRole('option').map((option) => option.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    // Clicking the field does not take focus from it.
    expect(document.activeElement).toBe(input);
  });

  // Design 12.9, F-10: a customer is "Deli Norte (#4)", a deactivated one carries " (inactive)", a unit is "kg (#1)".
  it('shows customers and units without a unit, and " (inactive)" after a deactivated customer', async () => {
    const user = userEvent.setup();
    const input = await drawPicker([
      { id: 4, name: 'Deli Norte', isActive: true },
      { id: 7, name: 'Cafe Sur', isActive: false },
      { id: 1, name: 'kg' },
    ]);
    await user.click(input);
    expect(optionTexts()).toEqual(['Deli Norte(#4)', 'Cafe Sur(#7) (inactive)', 'kg(#1)']);
  });

  // F-13: typing narrows the list (by name ignoring case, or by id); design 12.9: the count line, singular and plural,
  // and the sentence when nothing matches.
  it('narrows the list while typing and says how many match', async () => {
    const user = userEvent.setup();
    const input = await drawPicker();

    await user.type(input, 'CHEE');
    expect(optionTexts()).toEqual([`Cheese(#3) ${dot} kg`, `Shredded cheese 1 kg bag(#7) ${dot} Bag`]);
    expect(screen.getByRole('status').textContent).toBe('2 matches');

    await user.clear(input);
    await user.type(input, '#4');
    expect(optionTexts()).toEqual([`Potato starch(#4) ${dot} kg`]);
    expect(screen.getByRole('status').textContent).toBe('1 match');

    await user.type(input, 'x');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(noMatchesText);
    expect(screen.getByRole('status').textContent).toBe('No matches. Check the spelling or type an id.');
    // No listbox to point at: the combobox says it is collapsed.
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-controls')).toBeNull();
  });

  // Design 12.9, 19: Down opens, Up and Down move, Enter chooses; choosing fills the name and shows the id and unit in
  // the suffix, read through aria-describedby (decision #220). Enter on an option does not send the form.
  it('is used by keyboard alone: Down, Up, Enter', async () => {
    const user = userEvent.setup();
    let sent = 0;
    const input = await drawPicker(items, () => {
      sent += 1;
    });
    input.focus();

    await user.keyboard('{ArrowDown}');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    const options = screen.getAllByRole('option');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0]?.id);
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    // The highlight stops at the last option.
    expect(input.getAttribute('aria-activedescendant')).toBe(options[2]?.id);
    await user.keyboard('{ArrowUp}');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1]?.id);
    await user.keyboard('{Enter}');

    expect(sent).toBe(0);
    expect(input.value).toBe('Potato starch');
    expect(chosenId()).toBe('4');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-activedescendant')).toBeNull();
    const suffix = document.getElementById('itemId-suffix');
    expect(suffix?.className).toBe('picker__id');
    expect(suffix?.textContent).toBe(`(#4) ${dot} kg`);
    expect(description(input)).toEqual([`(#4) ${dot} kg`, 'Type part of the name or the id.']);
    expect(document.activeElement).toBe(input);

    // With the list closed, Enter sends the form as usual.
    await user.keyboard('{Enter}');
    expect(sent).toBe(1);
  });

  // Design 12.9: "Typing after choosing clears the choice"; the suffix is hidden while typing; "Escape closes the list
  // and puts back the chosen record's text". Escape is marked handled, so an enclosing dialog stays open (#307 b).
  it('clears the choice when typing over it, and Escape puts the chosen record back', async () => {
    const user = userEvent.setup();
    const input = await drawPicker();
    await user.type(input, 'chee{Enter}');
    expect(chosenId()).toBe('3');

    await user.type(input, 'x');
    expect(input.value).toBe('Cheesex');
    expect(chosenId()).toBe('none');
    expect(document.getElementById('itemId-suffix')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(noMatchesText);

    const notPrevented = fireEvent.keyDown(input, { key: 'Escape' });
    expect(notPrevented).toBe(false);
    expect(input.value).toBe('Cheese');
    expect(chosenId()).toBe('3');
    expect(document.getElementById('itemId-suffix')?.textContent).toBe(`(#3) ${dot} kg`);
    expect(screen.queryByRole('status')).toBeNull();

    // With the list closed, Escape is left to whatever encloses the picker.
    expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(true);
  });

  // AC-37.3, design 12.8: direction characters are shown, not obeyed. The field only shows the chosen record (its id is
  // what is sent), so it holds the name with each direction character as its marker, "Milk[U+202E]gnp.exe", never the
  // raw text that the browser would draw reordered as "Milkexe.png". The same holds when Escape puts the record back.
  it('shows direction characters in a chosen name as markers, also after Escape', async () => {
    const user = userEvent.setup();
    const rlo = String.fromCodePoint(0x202e);
    const input = await drawPicker([{ id: 9, name: `Milk${rlo}gnp.exe`, unit: 'kg' }]);
    await user.type(input, 'milk{Enter}');
    expect(chosenId()).toBe('9');
    expect(input.value).toBe('Milk[U+202E]gnp.exe');

    await user.type(input, 'x');
    expect(chosenId()).toBe('none');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(chosenId()).toBe('9');
    expect(input.value).toBe('Milk[U+202E]gnp.exe');
  });

  // Design 12.9: reopening a chosen picker offers every record, the chosen one highlighted, so it can be changed.
  it('offers every record again when a chosen picker is reopened', async () => {
    const user = userEvent.setup();
    const input = await drawPicker();
    await user.type(input, 'starch{Enter}');
    await user.keyboard('{ArrowDown}');
    expect(optionTexts()).toHaveLength(3);
    expect(input.getAttribute('aria-activedescendant')).toBe('itemId-option-4');
  });

  // Design 12.9, 17.5: a mouse or a touch chooses with a click on an option; focus stays in the field.
  it('chooses an option with a click', async () => {
    const user = userEvent.setup();
    const input = await drawPicker();
    await user.click(input);
    await user.click(screen.getByRole('option', { name: /Shredded cheese/ }));
    expect(input.value).toBe('Shredded cheese 1 kg bag');
    expect(chosenId()).toBe('7');
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  // Design 12.9: leaving the field (Tab) closes the list and chooses nothing: typed text stays unchosen.
  it('closes the list on Tab without choosing', async () => {
    const user = userEvent.setup();
    const input = await drawPicker();
    await user.type(input, 'Cheese');
    await user.tab();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input.value).toBe('Cheese');
    expect(chosenId()).toBe('none');
  });

  // F-13, PRD section 18: "With 500 records, the narrowed list appears within 1 second of typing." Measured here from
  // each key press to the narrowed list on the page, and printed in the test output with the times of widening (by
  // Backspace) and of opening the full list.
  it('narrows 500 records within 1 second of each key press, and times widening and opening', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 500 }, (_, index) => ({
      id: index + 1,
      name: `Material ${String(index + 1).padStart(3, '0')}`,
      unit: 'kg',
    }));
    const input = await drawPicker(many);

    // Opening the list draws all 500 options at once, the heaviest draw the picker makes.
    let started = performance.now();
    await user.click(input);
    const opening = performance.now() - started;
    expect(screen.getAllByRole('option')).toHaveLength(500);

    // Typed as a person types it, one key at a time. F-13's second is per key press: from the key to the narrowed list
    // on the page. user-event runs each key inside React's act(), so when it returns React has drawn the new list.
    let slowestNarrowing = 0;
    for (const key of 'MATERIAL 25') {
      started = performance.now();
      await user.keyboard(key);
      slowestNarrowing = Math.max(slowestNarrowing, performance.now() - started);
    }
    expect(screen.getByRole('status').textContent).toBe('10 matches');
    // "Material 250" to "Material 259", ignoring letter case.
    expect(optionTexts()[0]).toBe(`Material 250(#250) ${dot} kg`);
    expect(optionTexts()[9]).toBe(`Material 259(#259) ${dot} kg`);

    // Backspace widens the list again, one key at a time, back to all 500: the options come back onto the page.
    let slowestWidening = 0;
    for (let count = 'MATERIAL 25'.length; count > 0; count -= 1) {
      started = performance.now();
      await user.keyboard('{Backspace}');
      slowestWidening = Math.max(slowestWidening, performance.now() - started);
    }
    expect(input.value).toBe('');
    expect(screen.getByRole('status').textContent).toBe('500 matches');

    // Printed straight to the test run's output: Vitest's default reporter hides console output from passing tests,
    // and T-047 asks for the time to be shown. (Only tests write there; the front end writes nothing, AC-34.5.)
    printToTestOutput(
      `F-13: 500 records: slowest narrowing key ${slowestNarrowing.toFixed(0)} ms (limit 1000 ms); ` +
        `slowest widening Backspace ${slowestWidening.toFixed(0)} ms; opening the list ${opening.toFixed(0)} ms.`,
    );
    // T-047's criterion, "500 records narrowed within 1 second", is held to its limit. Opening and widening put
    // hundreds of options back onto the page at once, and in the simulated page (jsdom) that is slow when every test
    // file runs together: alone they take a few hundred ms, in the full run 1 to 2 s. So they are printed for
    // information, and their real figure is measured in Edge on the published build (decision #313 l).
    expect(slowestNarrowing).toBeLessThan(1000);
    // The whole test can take longer than Vitest's 5 s default when every test file runs at once, so it has its own.
  }, 20_000);

  // Design 12.9, 12.11: while loading the field is read-only, and after 300 ms the list place says "Loading raw
  // materials..." (nothing flashes for a fast answer).
  it('is read-only while the records load, with the loading line after 300 ms', async () => {
    render(<Harness load={() => new Promise(() => {})} />);
    const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
    expect(input.readOnly).toBe(true);
    expect(screen.queryByRole('status')).toBeNull();
    expect((await screen.findByRole('status')).textContent).toBe(`Loading raw materials${ellipsis}`);
    // Keys do nothing: there is nothing to choose.
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  // Design 12.9, F-2: a failed load shows the message under the field with Try again, which reads again.
  it('shows a failed load under the field with Try again', async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const load = (): Promise<ApiResult<readonly PickerRecord[]>> => {
      attempt += 1;
      return Promise.resolve(
        attempt === 1 ? { ok: false, failure: { kind: 'no-answer' } } : { ok: true, status: 200, data: items },
      );
    };
    render(<Harness load={load} />);
    const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
    expect(await screen.findByText(noAnswerText)).toBeTruthy();
    expect(input.readOnly).toBe(true);
    // The message box sits in the picker's field, after the field box (under it).
    const message = document.querySelector('.msg--error');
    expect(message?.closest('.field')).toBe(input.closest('.field'));

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(input.readOnly).toBe(false));
    expect(document.querySelector('.msg--error')).toBeNull();
    expect(attempt).toBe(2);
  });

  // AC-39.4, design 12.9: with no records at all, the screen's sentence replaces the picker.
  it('is replaced by the screen sentence when the source is empty', async () => {
    render(<Harness load={loaded([])} />);
    expect(await screen.findByText('No raw materials yet. A Manager adds them.')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  // F-1, design 12.4, 17.5: a message for the field puts the red border on the field box and the "Error:" message
  // under it, tied to the input.
  it('shows a field message under the field box', async () => {
    function WithError() {
      const source = useApiRead(stableLoad);
      return (
        <Picker
          id="itemId"
          label="Raw material"
          source={source}
          pluralNoun="raw materials"
          emptyText="none"
          value={emptyPick}
          onChange={() => {}}
          errors={['Item is required.']}
        />
      );
    }
    render(<WithError />);
    const input = screen.getByRole('combobox', { name: 'Raw material' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.parentElement?.className).toBe('picker__field is-invalid');
    expect(description(input)).toEqual(['Item is required.']);
    expect(document.getElementById('itemId-error')?.className).toBe('error');
  });
});

describe('Picker in a line table (design 19, 20.3; decision #323)', () => {
  // Design 19: "inputs in line tables are labelled by their column heading plus the row's material or line number".
  // With `labelledBy` the picker draws no label of its own; the input and its option list are named by the given
  // elements, here a column heading and a hidden "Line 2", and everything else works as in a form field.
  it('is named by the given elements, draws no label, and still chooses by keyboard', async () => {
    function InTable() {
      const source = useApiRead(stableLoad);
      const [value, setValue] = useState<PickerValue<PickerRecord>>(emptyPick);
      return (
        <table>
          <thead>
            <tr>
              <th id="col-material">Raw material</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <Picker
                  id="material-1"
                  labelledBy="col-material line-1-name"
                  source={source}
                  pluralNoun="raw materials"
                  emptyText="none"
                  value={value}
                  onChange={setValue}
                />
                <span id="line-1-name">Line 2</span>
              </td>
            </tr>
          </tbody>
        </table>
      );
    }
    render(<InTable />);
    const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material Line 2' });
    expect(input.getAttribute('aria-labelledby')).toBe('col-material line-1-name');
    expect(document.querySelector('label')).toBeNull();
    await waitFor(() => expect(input.readOnly).toBe(false));

    const user = userEvent.setup();
    await user.click(input);
    expect(screen.getByRole('listbox', { name: 'Raw material Line 2' })).toBeTruthy();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(input.value).toBe('Potato starch');
    expect(description(input)).toEqual([`(#4) ${dot} kg`]);
  });

  // Existing callers are unchanged: with `label`, the visible label names the input and the list, as before.
  it('keeps the visible label when no labelledBy is given', async () => {
    const input = await drawPicker();
    expect(input.getAttribute('aria-labelledby')).toBeNull();
    expect(screen.getByText('Raw material', { selector: 'label' }).getAttribute('for')).toBe('itemId');
    await userEvent.setup().click(input);
    expect(screen.getByRole('listbox').getAttribute('aria-labelledby')).toBe('itemId-label');
  });
});

describe('Picker empty text (design 16.14, 16.21; decision #335)', () => {
  // Design 16.14: a filter picker shows "Any material" as its empty text. Decision #335: only while nothing is typed
  // and nothing is chosen; design 19: "A placeholder is never a label", so the visible label stays the name.
  it('shows the empty text only while the field is empty, never as the name', async () => {
    const user = userEvent.setup();
    render(<Harness load={stableLoad} placeholder="Any material" />);
    const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Raw material' });
    await waitFor(() => expect(input.readOnly).toBe(false));

    // Empty: shown. The name is still the label's text alone, and the label is still drawn.
    expect(input.getAttribute('placeholder')).toBe('Any material');
    expect(screen.getByText('Raw material', { selector: 'label' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /Any material/ })).toBeNull();

    // Typed: gone.
    await user.type(input, 'chee');
    expect(input.getAttribute('placeholder')).toBeNull();

    // Chosen: gone.
    await user.keyboard('{Enter}');
    expect(chosenId()).toBe('3');
    expect(input.getAttribute('placeholder')).toBeNull();

    // Emptied again: back.
    await user.clear(input);
    expect(chosenId()).toBe('none');
    expect(input.getAttribute('placeholder')).toBe('Any material');
  });

  // Every picker built before decision #335 gives no empty text, and draws none.
  it('draws no empty text when none is given', async () => {
    const input = await drawPicker();
    expect(input.getAttribute('placeholder')).toBeNull();
  });
});

/**
 * Writes a line to the output of the test run itself. Vitest runs tests in Node.js, where `process.stdout` is that
 * output; the front end's TypeScript settings know only the browser, so `process` is reached through `globalThis`.
 */
function printToTestOutput(line: string): void {
  const node = globalThis as { process?: { stdout?: { write: (text: string) => void } } };
  node.process?.stdout?.write(`${line}
`);
}

// One read function for the error test, defined once so useApiRead reads it once.
const stableLoad = loaded(items);
