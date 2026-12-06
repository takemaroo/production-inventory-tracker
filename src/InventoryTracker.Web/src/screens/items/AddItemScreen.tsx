/**
 * Add item (US-57: AC-57.2, AC-57.5; design 16.27), at `/items/new`, for Managers.
 *
 * The form pattern: the back link "Back to items", the title "Add an item", then the item form (./ItemForm.tsx) with
 * every field empty and "Add item". On success the new item's detail opens with "Added item Cheese (#3)." (US-07).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Add an item". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { Link } from 'react-router';
import { addItem } from '../../api/items';
import { readAllUnits } from '../../api/units';
import { emptyPick } from '../../components/Picker';
import { useApiRead } from '../../components/useApiRead';
import { ItemForm, type ItemFormStart } from './ItemForm';
import { backToItemsText, itemsListPath } from './ItemsScreen';

/** Design 16.27: the title, the screen's h1 (the route table gives the same words to the document title). */
export const addItemTitle = 'Add an item';

/** Design 16.27, 18.2: the send button (primary). */
export const addItemSendText = 'Add item';

/** AC-57.2: every field empty, no type chosen, no unit chosen. */
const emptyItem: ItemFormStart = { name: '', description: '', type: null, unit: emptyPick };

/** The Add item screen (design 16.27). The form's rules are in ./ItemForm.tsx. */
export function AddItemScreen() {
  // F-13, design 12.9, 16.27: the unit picker's source, every unit (`GET /units`, all pages), read once when the screen
  // opens. readAllUnits is a module function, the same on every draw, so useApiRead reads it once.
  const units = useApiRead(readAllUnits);

  return (
    <>
      {/* Design 12.2: form screens have a back link; this one goes back to the list it adds to (decision #316 d). */}
      <Link className="back" to={itemsListPath}>
        {backToItemsText}
      </Link>
      <div className="page-head">
        <h1 className="title">{addItemTitle}</h1>
      </div>
      <ItemForm
        start={emptyItem}
        stored={null}
        units={units}
        buttonText={addItemSendText}
        savedVerb="Added"
        save={addItem}
      />
    </>
  );
}
