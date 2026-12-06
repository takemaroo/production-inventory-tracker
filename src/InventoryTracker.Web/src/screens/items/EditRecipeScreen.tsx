/**
 * Edit recipe (US-58: AC-58.3 to AC-58.5; design 16.29, 12.4, 12.11), at `/items/:id/recipe`, for Managers.
 *
 * The line form pattern: the back link "Back to Shredded cheese 1 kg bag (#7)", the title "Recipe of Shredded cheese 1
 * kg bag (#7)", then the recipe form (./RecipeForm.tsx), which starts with the current lines, or one empty line when
 * there is no recipe. A raw material has no recipe: it shows "Recipes are for finished products only." instead.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. Its title there is
 * "Recipe of item (#7)", shown until the item has loaded; this screen then sets the real one (decision #264). The
 * frame has already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx). It reads
 * the checked value of its address with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's
 * `useParams()`, which gives the address as typed ("012" instead of "12").
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import type { ApiResult } from '../../api/http';
import { readItem, type Item } from '../../api/items';
import { readRecipe, type Recipe } from '../../api/recipes';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useDefaultPageTitle, usePageTitle } from '../../app/pageTitle';
import { useRecordNumber } from '../../app/screenParams';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { NameWithId } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { itemLabel } from '../../format/names';
import { itemsListPath } from './ItemsScreen';
import { RecipeForm } from './RecipeForm';

/** Design 16.29: what a raw material's address shows instead of the form (with the back link above it). */
export const finishedProductsOnlyText = 'Recipes are for finished products only.';

/** What the screen needs before it can draw the form: the item, and its recipe (null when it has none). */
interface RecipeStart {
  readonly item: Item;
  readonly recipe: Recipe | null;
}

/**
 * Design 16.29: `GET /items/{id}`, then, for a finished product, `GET /items/{id}/recipe`, as one read, so the screen
 * has one loading line and one failure. A `404` for the recipe means "no recipe": the form then starts with one empty
 * line. A raw material's recipe is not read: it cannot have one, and the screen says so. A `404` for the item is the
 * item's (F-12).
 */
async function readItemAndRecipe(id: number): Promise<ApiResult<RecipeStart>> {
  const itemRead = await readItem(id);
  if (!itemRead.ok) {
    return itemRead;
  }
  const item = itemRead.data;
  if (item.type !== 'FinishedProduct') {
    return { ok: true, status: itemRead.status, data: { item, recipe: null } };
  }
  const recipeRead = await readRecipe(id);
  if (!recipeRead.ok) {
    return recipeRead;
  }
  const answer = recipeRead.data;
  const recipe = answer.kind === 'recipe' ? answer.recipe : null;
  return { ok: true, status: recipeRead.status, data: { item, recipe } };
}

/**
 * The Edit recipe screen (design 16.29). The form's rules are in ./RecipeForm.tsx.
 *
 * - AC-58.3: on a finished product, the current lines, or one empty line.
 * - Design 16.29: a raw material shows "Recipes are for finished products only." and no form.
 * - Design 12.11: while the item and recipe load, the loading line; a failed read, its message and Try again, no form
 *   and no back link (its words hold the item's name).
 * - F-12: a `404` for the item shows 16.34, "Item not found", the API's "Item 9 not found." and "See all items".
 */
export function EditRecipeScreen() {
  const id = useRecordNumber('id');
  const defaultTitle = useDefaultPageTitle();

  // Read once when the screen opens. A form has no Refresh (design 12.6), so the lines are never refilled under the
  // user's typing.
  const load = useCallback(() => readItemAndRecipe(id), [id]);
  const read = useApiRead(load);
  const { state } = read;
  const start = state.kind === 'loaded' ? state.data : null;
  const item = start?.item ?? null;

  // F-12, design 16.34: the item read answered 404 (no such item, or deleted meanwhile).
  const notFound = state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404;
  // Design 12.2, 16.29: "Recipe of Shredded cheese 1 kg bag (#7)" once the item is known, as plain text.
  const notFoundTitle = `${recordKinds.item.kind} not found`;
  usePageTitle(item !== null ? `Recipe of ${itemLabel(item.name, item.id)}` : notFound ? notFoundTitle : null);

  if (notFound) {
    return <RecordNotFoundScreen record="item" message={state.failure.detail} />;
  }

  return (
    <>
      {item !== null ? (
        // Design 16.29: "Back to Shredded cheese 1 kg bag (#7)", the item's detail.
        <Link className="back" to={`${itemsListPath}/${item.id}`}>
          {/* One span: `.back` is a flex box, which drops the spaces between its children (decision #316 d). */}
          <span>
            Back to <NameWithId name={item.name} id={item.id} />
          </span>
        </Link>
      ) : null}
      <div className="page-head">
        <h1 className="title">
          {item !== null ? (
            <>
              Recipe of <NameWithId name={item.name} id={item.id} />
            </>
          ) : (
            defaultTitle
          )}
        </h1>
      </div>
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="recipe" />
      {item !== null && item.type !== 'FinishedProduct' ? <p>{finishedProductsOnlyText}</p> : null}
      {start !== null && item !== null && item.type === 'FinishedProduct' ? (
        <RecipeForm item={item} recipe={start.recipe} />
      ) : null}
    </>
  );
}
