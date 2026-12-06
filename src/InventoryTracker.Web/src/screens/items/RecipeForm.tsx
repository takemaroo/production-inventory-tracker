/**
 * The recipe form of Edit recipe (US-58: AC-58.3 to AC-58.5; design 16.29, 12.4, 12.7, 12.9, 20.3; PRD F-1, F-3, F-4,
 * F-7, F-13), drawn by ./EditRecipeScreen.tsx for a finished product.
 *
 * A list of lines, each a raw material (a picker over raw materials only) and an amount per unit of the finished
 * product with the material's unit beside it, then "Add line" and "Save recipe". Saving sends every line in screen
 * order (`PUT /items/{id}/recipe`, which replaces the whole recipe); on success the item's detail opens with "Saved the
 * recipe of Shredded cheese 1 kg bag (#7).".
 *
 * **Each line is a block, at every width** (decision #317). Design 20.3 asks for a table on desktop and tablet and a
 * block per line on a phone. The table cannot be built well from the shared parts as they are: the picker always draws
 * its own visible label, where the table wants the column heading to label it, and the table's scrolling frame
 * (`.table-wrap`, `overflow-x: auto`) would clip the picker's open list. Both are in closed shared code
 * (src/components/, src/styles/), so the design's phone layout is used at every width; it needs no change there.
 */
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { readAllItems, type Item } from '../../api/items';
import type { ApiNumber } from '../../api/json';
import { saveRecipe, type Recipe, type RecipeLineRequest } from '../../api/recipes';
import { handFlashBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field, FieldError } from '../../components/Field';
import {
  checkDecimal,
  checksProblem,
  failureProblem,
  type FieldMessage,
  type FormProblem,
} from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { chooseFromListText, emptyPick, Picker, type PickerRecord, type PickerValue } from '../../components/Picker';
import { NameWithId } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { showDirectionCharacters } from '../../format/direction';
import { itemsListPath } from './ItemsScreen';
import { amountPerHeader, rawMaterialColumnHeader } from './RecipePanel';

/** AC-58.3, design 16.29: the line above the lines (AC-08.1, AC-08.4). */
export const replacesWholeRecipeText =
  'Saving replaces the whole recipe. Orders already created keep the recipe they were created with.';

/** Design 16.29, 18.2: adds an empty line at the end. */
export const addLineButtonText = 'Add line';

/** Design 16.29, 18.2: removes its line (every line has it, the last one included, decision #211). */
export const removeButtonText = 'Remove';

/** Design 16.29, 18.2: the send button (primary). */
export const saveRecipeButtonText = 'Save recipe';

/** AC-58.4, design 18.3: a line with no material or no amount. Nothing is sent. */
export const lineIncompleteText = 'Choose a material and enter an amount, or remove the line.';

/** AC-58.4, design 18.3: a form with no lines. Nothing is sent. */
export const noLinesText = 'A recipe needs at least one line.';

/** Design 16.29, 18.4: the sentence when there are no raw materials at all; no button is shown then. */
export const noRawMaterialsText = 'No raw materials yet. Add one on the Items screen.';

/** The mockups' words for a line, "Line 1", in its group heading and in "Remove line 1" (new-sales-order.html). */
function lineName(position: number): string {
  return `Line ${position + 1}`;
}

/**
 * One line of the form. `key` tells the lines apart for as long as the form is open: React keeps each line's elements
 * by it, and a refusal's field messages are filed under it, so a message stays with its line when an earlier line is
 * removed (design 12.4).
 */
interface Line {
  readonly key: number;
  readonly material: PickerValue<PickerRecord>;
  /** What is typed in the amount field, unchanged (F-7 is checked when the form is sent). */
  readonly amount: string;
}

/** The field names of one line, by the API's keys with the line's `key` in place of its body position (design 12.4). */
function materialField(key: number): string {
  return `lines[${key}].itemId`;
}
function amountField(key: number): string {
  return `lines[${key}].amountPerUnit`;
}

/** The field name for messages about the lines as a whole ("A recipe needs at least one line."). */
const linesField = 'lines';

/**
 * AC-58.3: the current lines, in the stored order, each with its material chosen (its id, name and unit come with the
 * recipe) and its amount as the API sent it, or one empty line when there is no recipe. Like a record chosen in the
 * picker, the field shows the name with its direction characters as markers (src/components/Picker.tsx explains why).
 */
function startLines(recipe: Recipe | null): Line[] {
  if (recipe === null || recipe.lines.length === 0) {
    return [{ key: 0, material: emptyPick, amount: '' }];
  }
  return recipe.lines.map((line, index) => ({
    key: index,
    material: {
      text: showDirectionCharacters(line.itemName),
      chosen: { id: line.itemId, name: line.itemName, unit: line.unit },
    },
    amount: amountText(line.amountPerUnit),
  }));
}

/**
 * The stored amount as the field shows it: the API's own digits (architecture 16), without trailing zeros after the
 * dot, so a stored 1 that the API writes as "1.0" reads "1", as the item's detail shows it ("1 kg"). Only the text is
 * shortened; no figure is calculated (PRD row 70). Not `formatDecimal` (src/format/numbers.ts): its thousands commas
 * ("1,000") would fail F-7 when the line is sent back unchanged.
 */
function amountText(amount: ApiNumber): string {
  const digits = String(amount);
  return digits.includes('.') ? digits.replace(/\.?0+$/, '') : digits;
}

/** The props of {@link RecipeForm}. */
export interface RecipeFormProps {
  /** The finished product whose recipe this is. */
  readonly item: Item;
  /** Its recipe as stored, or null when it has none. */
  readonly recipe: Recipe | null;
}

/**
 * Design 16.29: the recipe form.
 *
 * - AC-58.3: the current lines or one empty line, each with a raw material picker (raw materials only, F-13) and an
 *   amount per unit with the material's unit beside it; "Add line" and "Remove"; the line saying that saving replaces
 *   the whole recipe. No dialog (PRD row 96).
 * - AC-58.4: a line with no material or no amount shows "Choose a material and enter an amount, or remove the line.";
 *   no lines shows "A recipe needs at least one line."; F-7 and F-13's own checks apply too. Nothing is sent then.
 * - AC-58.5, F-1: a refusal shows "Nothing was changed." and the API's message word for word, each line's message also
 *   under that line, and every input stays.
 * - F-4: a success opens the item's detail in place of the form, with the banner.
 * - Design 16.29: with no raw materials at all, "No raw materials yet. Add one on the Items screen." and no button.
 */
export function RecipeForm({ item, recipe }: RecipeFormProps) {
  const navigate = useNavigate();
  // Design 16.29, 12.9: `GET /items?type=RawMaterial` (all pages), read once and shared by every line's picker.
  const rawMaterials = useApiRead(readRawMaterials);
  const [lines, setLines] = useState<Line[]>(() => startLines(recipe));
  const [problem, setProblem] = useState<FormProblem | null>(null);
  // The next line's key. A ref, because it only counts and is never drawn.
  const nextKey = useRef(lines.length);
  // The line whose picker takes focus once drawn (a line just added), and the Add line button, which takes focus after
  // a Remove, because the button that was pressed has gone with its line.
  const focusLineKey = useRef<number | null>(null);
  const addLineButton = useRef<HTMLButtonElement>(null);

  // Design 16.29: each amount's label, "Amount per Bag", from the finished product's unit.
  const amountLabel = amountPerHeader(item.unit);

  function changeLine(key: number, change: Partial<Omit<Line, 'key'>>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));
  }

  function addLine() {
    const key = nextKey.current;
    nextKey.current += 1;
    focusLineKey.current = key;
    setLines((current) => [...current, { key, material: emptyPick, amount: '' }]);
  }

  function removeLine(key: number) {
    setLines((current) => current.filter((line) => line.key !== key));
    addLineButton.current?.focus();
  }

  const submit = useSubmit(() => {
    // AC-58.4, design 12.4: the front end's own checks, line by line in screen order, each message under its field.
    // Every other rule (a finished product, the same material twice, zero, decimal places, the maximum) is the API's.
    const checks: (FieldMessage | null)[] = [];
    const body: RecipeLineRequest[] = [];
    if (lines.length === 0) {
      checks.push({ field: linesField, message: noLinesText });
    }
    for (const line of lines) {
      const chosen = line.material.chosen;
      const noMaterial = chosen === null && line.material.text.trim() === '';
      const noAmount = line.amount.trim() === '';
      // AC-58.4: one message for the line, under the first field it is missing.
      if (noMaterial || noAmount) {
        const field = noMaterial ? materialField(line.key) : amountField(line.key);
        checks.push({ field, message: lineIncompleteText });
      }
      // F-13, design 12.9: typed but not chosen from the list.
      if (!noMaterial && chosen === null) {
        checks.push({ field: materialField(line.key), message: chooseFromListText.material });
      }
      // F-7: digits with at most one dot, sent as typed (an ExactDecimal, architecture 16).
      const amount = noAmount ? null : checkDecimal(amountField(line.key), line.amount);
      if (amount !== null && !amount.ok) {
        checks.push(amount.problem);
      }
      if (chosen !== null && amount !== null && amount.ok && amount.value !== null) {
        body.push({ itemId: chosen.id, amountPerUnit: amount.value });
      }
    }
    const failedCheck = checksProblem(checks);
    if (failedCheck !== null) {
      // Nothing was sent, so everything typed stays (design 12.4). The message area lists each different message
      // once: ten empty lines say the same sentence under each line, not ten times at the top (decision #317).
      setProblem({ ...failedCheck, messages: [...new Set(failedCheck.messages)] });
      return null;
    }
    // Every line passed, so `body` holds them all, in screen order (design 16.29).
    return send(body, lines.map((line) => line.key));
  });

  async function send(body: readonly RecipeLineRequest[], sentKeys: readonly number[]) {
    const result = await saveRecipe(item.id, body);
    if (!result.ok) {
      // AC-58.5, F-1, design 12.4: the API names a line by its position in the body sent ("lines[1].itemId"). The map
      // from body position to line key (`rowForPosition`) files each message under the line that was sent there, even
      // if lines were added or removed while the request ran. Every input stays.
      const fields = [linesField, ...sentKeys.flatMap((key) => [materialField(key), amountField(key)])];
      setProblem(failureProblem(result.failure, fields, { rowForPosition: sentKeys }));
      return 'done' as const;
    }
    const saved = result.data;
    const path = `${itemsListPath}/${saved.finishedProductId}`;
    // F-4, design 18.5: "Saved the recipe of {item} (#{id}).", from the recipe as the API returned it, the name as API
    // text in its own SafeText (design 12.8). Handed just before the navigation, to the path it goes to (decision
    // #300); the form's history entry is replaced by the record (design 12.1).
    handFlashBanner(
      path,
      <>
        Saved the recipe of <NameWithId name={saved.finishedProductName} id={saved.finishedProductId} />.
      </>,
    );
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // Design 16.29: with no raw materials at all, nothing can be saved, so the lines and buttons are not shown.
  const noRawMaterials = rawMaterials.state.kind === 'loaded' && rawMaterials.state.data.length === 0;
  const linesErrors = problem?.fields[linesField];

  return (
    // noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead.
    <form className="form" noValidate onSubmit={submit.onSubmit}>
      {/* Design 12.4: the message area at the top of the form that sent the request. */}
      <MessageArea problem={problem} />
      <p className="note lead-text">{replacesWholeRecipeText}</p>
      {noRawMaterials ? (
        <p>{noRawMaterialsText}</p>
      ) : (
        <>
          {lines.map((line, position) => (
            /*
              Design 20.3, 19: one block per line. A fieldset groups the line's fields under its legend, so a screen
              reader says "Line 1, group" and then "Raw material, combobox": each input is labelled by its own label
              plus the line number, as design 19 asks of line inputs. The divider between lines (`line`, the order
              line blocks' rule) is on a wrapper, not on the fieldset: a fieldset draws its legend inside its own top
              border, so line 1 and the others would be spaced differently.
            */
            <div className="line" key={line.key}>
              <fieldset>
                <legend className="line__head label">{lineName(position)}</legend>
                {/* <PickerRecord>: the chosen record is a raw material from the list or a line of the stored recipe
                    (id, name and unit), so the picker works on that common shape rather than the full Item. */}
                <Picker<PickerRecord>
                  id={`material-${line.key}`}
                  label={rawMaterialColumnHeader}
                  source={rawMaterials}
                  pluralNoun="raw materials"
                  emptyText={noRawMaterialsText}
                  value={line.material}
                  onChange={(material) => changeLine(line.key, { material })}
                  errors={problem?.fields[materialField(line.key)]}
                  // A line just added takes focus in its picker, so the keyboard user carries on there. React calls a
                  // ref function with the element once it is on the page.
                  ref={(input) => {
                    if (input !== null && focusLineKey.current === line.key) {
                      focusLineKey.current = null;
                      input.focus();
                    }
                  }}
                />
                <Field
                  id={`amount-${line.key}`}
                  label={amountLabel}
                  // AC-58.3: the material's unit beside the amount; blank until a material is chosen.
                  unit={line.material.chosen?.unit ?? ''}
                  inputMode="decimal"
                  value={line.amount}
                  onChange={(amount) => changeLine(line.key, { amount })}
                  errors={problem?.fields[amountField(line.key)]}
                />
                <div>
                  <button
                    className="btn btn--secondary"
                    type="button"
                    // The mockup's name for it (new-sales-order.html), so each Remove says which line it removes.
                    aria-label={`${removeButtonText} ${lineName(position).toLowerCase()}`}
                    onClick={() => removeLine(line.key)}
                  >
                    {removeButtonText}
                  </button>
                </div>
              </fieldset>
            </div>
          ))}
          <div className="form-actions">
            <button className="btn btn--secondary" type="button" ref={addLineButton} onClick={addLine}>
              {addLineButtonText}
            </button>
          </div>
          {/* AC-58.4: "A recipe needs at least one line." (or the API's message under `lines`) under the lines. */}
          {linesErrors !== undefined && linesErrors.length > 0 ? (
            <FieldError id="lines-error" messages={linesErrors} />
          ) : null}
          <div className="form-actions">
            <BusyButton busy={submit.busy} type="submit" variant="primary">
              {saveRecipeButtonText}
            </BusyButton>
          </div>
        </>
      )}
    </form>
  );
}

/** Design 16.29, 12.9: every raw material (all pages), the only items a recipe line may name (AC-08.2). */
function readRawMaterials() {
  return readAllItems('RawMaterial');
}
