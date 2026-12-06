/**
 * The item form that Add item and Edit item share (US-57: AC-57.2, AC-57.3, AC-57.5; AC-37.3; design 16.27, 12.4,
 * 12.8, 12.9; PRD F-1, F-3, F-4, F-13).
 *
 * Four fields in one column: "Name", "Description (optional)", "Type" (two radio buttons in a fieldset) and "Unit" (a
 * picker over every unit). It makes the design's own checks, sends all four fields (a `PUT` is a full replacement,
 * design 5.4), shows a refusal word for word with the input kept, and after a success opens the item's detail with the
 * banner "Added item Cheese (#3)." or "Saved item Cheese (#3).".
 *
 * Each screen keeps what differs: its title, back link, the item read on Edit, and which request it sends.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ApiResult } from '../../api/http';
import type { Item, ItemRequest } from '../../api/items';
import type { ItemType } from '../../api/stock';
import type { Unit } from '../../api/units';
import { recordKinds } from '../../app/NotFoundScreen';
import { handFlashBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field, FieldError } from '../../components/Field';
import { checkRequired, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { checkPicked, chooseFromListText, Picker, type PickerValue } from '../../components/Picker';
import { NameWithId } from '../../components/SafeText';
import type { ApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { hiddenDirectionCharacters } from '../../format/direction';
import { itemsListPath, itemTypeWords } from './ItemsScreen';

/** Design 16.27: the name field's label. */
export const nameLabel = 'Name';

/** Design 16.27, 18.7: the hint under the name. */
export const nameHint = 'Up to 100 characters.';

/** Design 16.27: the description's label (a text area). */
export const descriptionLabel = 'Description (optional)';

/** Design 16.27, 18.7: the hint under the description. */
export const descriptionHint = 'Up to 500 characters.';

/** Design 16.27: the legend of the two radio buttons. */
export const typeLegend = 'Type';

/** Design 16.27: the unit picker's label. */
export const unitLabel = 'Unit';

/** AC-57.2, design 16.27, 18.4: the picker's sentence when there are no units at all; no button is shown then. */
export const noUnitsYetText = 'No units yet. Add a unit first.';

/**
 * Design 16.27: "with a link to Units" under that sentence. Design 18 gives the link no words, so it follows the
 * "Go to Stock" link of 16.33 and 16.34 (decision #316 c).
 */
export const goToUnitsText = 'Go to Units';

/** Design 12.4, 16.27: a blank name, in the API's own words (design 7.2). Nothing is sent. */
export const nameRequiredText = 'Name is required.';

/** Design 12.4, 16.27: no unit chosen, in the API's own words. Nothing is sent. */
export const unitRequiredText = 'Unit is required.';

/** Design 16.27: no type chosen, in the API's own words ("the API's wording"). Nothing is sent. */
export const typeNotChosenText = 'Type must be RawMaterial or FinishedProduct.';

/** Where Units lives (design 12.1), for the empty picker's link. */
const unitsListPath = recordKinds.unit.listPath;

/** The two types, in the design's order of the radio buttons (design 16.27). */
const itemTypes: readonly ItemType[] = ['RawMaterial', 'FinishedProduct'];

/** The form's fields, by the API's names (design 5.4, 12.4), so a refusal's `errors` key lands under its field. */
type FieldName = 'name' | 'description' | 'type' | 'unitId';
const apiFields: readonly FieldName[] = ['name', 'description', 'type', 'unitId'];

/** What the four fields hold when the form opens: empty on Add, the stored values on Edit (AC-57.3). */
export interface ItemFormStart {
  readonly name: string;
  readonly description: string;
  /** Null until a radio button is chosen (Add). */
  readonly type: ItemType | null;
  readonly unit: PickerValue<Unit>;
}

/** The props of {@link ItemForm}. */
export interface ItemFormProps {
  readonly start: ItemFormStart;
  /**
   * AC-37.3, design 12.8: the item as stored, on Edit, for the hidden-direction lines under the name and description.
   * The lines describe the stored text, never what is being typed. Null on Add.
   */
  readonly stored: Item | null;
  /** F-13, design 12.9: every unit (`GET /units`, all pages), read by the screen when it opens. */
  readonly units: ApiRead<readonly Unit[]>;
  /** Design 16.27, 18.2: "Add item" or "Save item" (primary). */
  readonly buttonText: string;
  /** Design 18.5: the banner's first word after a success, "Added" or "Saved". */
  readonly savedVerb: 'Added' | 'Saved';
  /** Sends the body: `POST /items` or `PUT /items/{id}` (design 16.27). */
  readonly save: (body: ItemRequest) => Promise<ApiResult<Item>>;
}

/** A field's hint, with the AC-37.3 line after it when the stored text holds direction characters. */
function hintWithHiddenLine(hint: string, storedText: string | null | undefined): string {
  const line = storedText === null || storedText === undefined ? null : hiddenDirectionCharacters(storedText);
  // Design 12.8: the line sits under the field. Field (src/components/, closed) has one hint slot, which is tied to the
  // input by aria-describedby, so the line follows the hint in it (decision #316 b).
  return line === null ? hint : `${hint} ${line}`;
}

/**
 * Design 16.27: the item form.
 *
 * - AC-57.2: name (required), description (optional), type (one of two radio buttons) and unit (a unit picker, F-13).
 *   With no units, the picker's place says "No units yet. Add a unit first." with a link to Units, and the button is
 *   not shown, so nothing can be saved.
 * - Design 16.27, 12.4: "Name is required.", "Unit is required." (or "Choose a unit from the list." for typed but
 *   unchosen text) and "Type must be RawMaterial or FinishedProduct." are checked here, and nothing is sent.
 * - AC-57.3, AC-57.5, F-1: a refusal shows "Nothing was changed." and the API's message word for word (a field message
 *   also under its field), and every input stays.
 * - F-4, design 12.1: a success opens the item's detail in place of the form, with the banner.
 */
export function ItemForm({ start, stored, units, buttonText, savedVerb, save }: ItemFormProps) {
  const navigate = useNavigate();
  const [name, setName] = useState(start.name);
  const [description, setDescription] = useState(start.description);
  const [type, setType] = useState<ItemType | null>(start.type);
  const [unit, setUnit] = useState<PickerValue<Unit>>(start.unit);
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  const submit = useSubmit(() => {
    // Design 12.4: the front end's own checks, in the order of the fields, each in the API's wording. Every other rule
    // (lengths, characters that are not allowed, a name already taken, a type or unit locked by use) is the API's.
    const picked = checkPicked('unitId', unit, unitRequiredText, chooseFromListText.unit);
    const failedCheck = checksProblem<FieldName>([
      checkRequired('name', name, nameRequiredText),
      type === null ? { field: 'type', message: typeNotChosenText } : null,
      picked.ok ? null : picked.problem,
    ]);
    if (failedCheck !== null || type === null || !picked.ok) {
      // Nothing was sent, so everything typed stays (design 12.4).
      setProblem(failedCheck);
      return null;
    }
    // Design 5.4: all four fields every time (a full replacement on Edit, AC-57.3). F-13: the unit is the id of the
    // record chosen from the list, never anything built from typed text. The API trims the texts.
    return send({ name, description, type, unitId: picked.record.id });
  });

  async function send(body: ItemRequest) {
    const result = await save(body);
    if (!result.ok) {
      // AC-57.3, AC-57.5, F-1: the API's message word for word, each field's message under it; every input stays,
      // including a type or unit the API refused to change ("Type and unit cannot change once the item is in use.").
      setProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const item = result.data;
    const path = `${itemsListPath}/${item.id}`;
    // F-4, design 18.5: "Added item {name} (#{id})." or "Saved item {name} (#{id}).", from the item as the API
    // returned it, the name as API text in its own SafeText (design 12.8). Handed just before the navigation, to the
    // path it goes to (decision #300); the form's history entry is replaced by the record (design 12.1).
    handFlashBanner(
      path,
      <>
        {savedVerb} item <NameWithId name={item.name} id={item.id} />.
      </>,
    );
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  // AC-57.2: with no units at all, nothing can be saved, so the button is not shown.
  const noUnits = units.state.kind === 'loaded' && units.state.data.length === 0;
  const typeErrors = problem?.fields.type;
  const typeHasErrors = typeErrors !== undefined && typeErrors.length > 0;

  return (
    // noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead.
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
        id="description"
        label={descriptionLabel}
        multiline
        hint={hintWithHiddenLine(descriptionHint, stored?.description)}
        value={description}
        onChange={setDescription}
        errors={problem?.fields.description}
      />
      {/*
        Design 16.27, 19: radio buttons in a fieldset whose legend names the group, so a screen reader says "Type,
        group" and then "Raw material, radio button". Each label wraps its input, which ties the two without ids. The
        browser lets the arrow keys move between radio buttons that share a `name`, and Tab enters the group once.
      */}
      <fieldset className="field">
        <legend className="label">{typeLegend}</legend>
        <div className="checks">
          {itemTypes.map((option) => (
            <label className="check" key={option}>
              <input
                type="radio"
                name="type"
                value={option}
                checked={type === option}
                onChange={() => setType(option)}
                // Design 12.4: each field with a message has aria-invalid and aria-describedby naming it.
                aria-invalid={typeHasErrors ? true : undefined}
                aria-describedby={typeHasErrors ? 'type-error' : undefined}
              />
              {itemTypeWords[option]}
            </label>
          ))}
        </div>
        {typeHasErrors ? <FieldError id="type-error" messages={typeErrors} /> : null}
      </fieldset>
      <Picker
        id="unitId"
        label={unitLabel}
        source={units}
        pluralNoun="units"
        emptyText={noUnitsYetText}
        value={unit}
        onChange={setUnit}
        errors={problem?.fields.unitId}
      />
      {noUnits ? (
        <p>
          <Link to={unitsListPath}>{goToUnitsText}</Link>
        </p>
      ) : (
        <div className="form-actions">
          <BusyButton busy={submit.busy} type="submit" variant="primary">
            {buttonText}
          </BusyButton>
        </div>
      )}
    </form>
  );
}
