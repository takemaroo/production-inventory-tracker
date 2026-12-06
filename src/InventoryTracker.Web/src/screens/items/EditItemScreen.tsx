/**
 * Edit item (US-57: AC-57.3, AC-57.5; AC-37.3; design 16.27, 12.8, 12.11), at `/items/:id/edit`, for Managers.
 *
 * The form pattern: the back link to the item, the title "Edit Cheese (#3)", then the item form (./ItemForm.tsx) with
 * the four stored values and "Save item". Saving sends all four (a full replacement, design 5.4); on success the
 * item's detail opens with "Saved item Cheese (#3).".
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. Its title there is
 * "Edit item (#3)", shown until the item has loaded; this screen then sets the real one (decision #264). The frame has
 * already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx). It reads the checked
 * value of its address with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's `useParams()`,
 * which gives the address as typed ("012" instead of "12").
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import { readItem, saveItem, type Item, type ItemRequest } from '../../api/items';
import { readAllUnits } from '../../api/units';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useDefaultPageTitle, usePageTitle } from '../../app/pageTitle';
import { useRecordNumber } from '../../app/screenParams';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { NameWithId } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { showDirectionCharacters } from '../../format/direction';
import { itemLabel } from '../../format/names';
import { ItemForm, type ItemFormStart } from './ItemForm';
import { itemsListPath } from './ItemsScreen';

/** Design 16.27, 18.2: the send button (primary). */
export const saveItemButtonText = 'Save item';

/**
 * AC-57.3: the form starts with the stored name, description, type and unit. The unit is the item's own (its id and
 * name come with the item, design 5.4), so it is chosen before the unit list has loaded. Like a record chosen in the
 * picker, the field shows the name with its direction characters as markers (src/components/Picker.tsx explains why).
 */
function storedValues(item: Item): ItemFormStart {
  return {
    name: item.name,
    description: item.description ?? '',
    type: item.type,
    unit: { text: showDirectionCharacters(item.unit), chosen: { id: item.unitId, name: item.unit } },
  };
}

/**
 * The Edit item screen (design 16.27). The form's rules are in ./ItemForm.tsx.
 *
 * - AC-57.3: the stored values filled in; a change of name or description is saved, and a refused change of type or
 *   unit ("Type and unit cannot change once the item is in use.") keeps the input.
 * - AC-37.3: the name and description hold the stored text exactly, with the hidden-direction line under each field
 *   whose stored text holds direction characters.
 * - Design 12.11: while the item loads, the loading line; a failed read, its message and Try again, and no form.
 * - F-12: a `404` shows 16.34, "Item not found", the API's "Item 9 not found." and "See all items".
 */
export function EditItemScreen() {
  const id = useRecordNumber('id');
  const defaultTitle = useDefaultPageTitle();

  // Design 16.27: `GET /items/{id}` and `GET /units` (all pages), both read once when the screen opens. A form has no
  // Refresh (design 12.6 gives Refresh to lists and records), so the form is never refilled under the user's typing.
  const load = useCallback(() => readItem(id), [id]);
  const read = useApiRead(load);
  const units = useApiRead(readAllUnits);
  const { state } = read;
  const item = state.kind === 'loaded' ? state.data : null;

  // F-12, design 16.34: the read answered 404 (no such item, or deleted meanwhile).
  const notFound = state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404;
  // Design 12.2, 16.27: "Edit Cheese (#3)" once the item is known, as plain text with direction characters as markers.
  usePageTitle(
    item !== null ? `Edit ${itemLabel(item.name, item.id)}` : notFound ? `${recordKinds.item.kind} not found` : null,
  );

  // useCallback keeps one function per item id, so the form is given the same `save` on every draw.
  const save = useCallback((body: ItemRequest) => saveItem(id, body), [id]);

  if (notFound) {
    return <RecordNotFoundScreen record="item" message={state.failure.detail} />;
  }

  return (
    <>
      {item !== null ? (
        // Design 16.29's pattern for a form about one item: "Back to Shredded cheese 1 kg bag (#7)" (decision #316 d).
        <Link className="back" to={`${itemsListPath}/${item.id}`}>
          {/* One span: `.back` is a flex box, which drops the spaces between its children ("Back toCheese(#3)", seen
              in Edge); inside one child they stay. */}
          <span>
            Back to <NameWithId name={item.name} id={item.id} />
          </span>
        </Link>
      ) : null}
      <div className="page-head">
        <h1 className="title">
          {item !== null ? (
            <>
              Edit <NameWithId name={item.name} id={item.id} />
            </>
          ) : (
            defaultTitle
          )}
        </h1>
      </div>
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="item" />
      {item !== null ? (
        <ItemForm
          start={storedValues(item)}
          stored={item}
          units={units}
          buttonText={saveItemButtonText}
          savedVerb="Saved"
          save={save}
        />
      ) : null}
    </>
  );
}
