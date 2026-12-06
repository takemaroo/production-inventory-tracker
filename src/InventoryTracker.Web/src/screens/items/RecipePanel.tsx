/**
 * The recipe panel on a finished product's detail (US-58: AC-58.1 to AC-58.3 entry; design 16.28, 12.7, 12.11;
 * mockup design/mockups/item.html), drawn by ./ItemScreen.tsx under the Item panel.
 *
 * It shows the recipe's lines in the stored order, "Last saved ..." and, for a Manager, "Edit recipe" (or "Set
 * recipe" when there is none). Who sees it, and when it is read, is decided by {@link useRecipeRead}: only for a
 * finished product, and only for a Warehouse, Production or Manager user (AC-58.1, AC-58.2).
 */
import { useCallback } from 'react';
import { Link } from 'react-router';
import type { ApiResult } from '../../api/http';
import type { Item } from '../../api/items';
import { readRecipe, type RecipeLine, type RecipeOrNone } from '../../api/recipes';
import { countText } from '../../components/CountLine';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { LoadFailure, LoadingLine } from '../../components/LoadState';
import { NameWithId, Quantity, SafeText } from '../../components/SafeText';
import { useApiRead, type ApiRead } from '../../components/useApiRead';
import { showDirectionCharacters } from '../../format/direction';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { itemsListPath } from './ItemsScreen';

/** Design 16.28, mockup item.html: the panel's heading. */
export const recipePanelTitle = 'Recipe';

/** Design 16.28, 18.2: the Manager's link to Edit recipe (16.29) when the product has a recipe. */
export const editRecipeButtonText = 'Edit recipe';

/** Design 16.28, 18.2: the same link when the product has no recipe yet. */
export const setRecipeButtonText = 'Set recipe';

/** Design 16.28: the raw material column's heading. */
export const rawMaterialColumnHeader = 'Raw material';

/**
 * Design 16.28, 16.29: "Amount per Bag", the finished product's unit after "per". The unit is API text in a place
 * that holds only text (a column heading, a label), so its direction characters are shown as markers (AC-37.3).
 */
export function amountPerHeader(productUnit: string): string {
  return `Amount per ${showDirectionCharacters(productUnit)}`;
}

/** The address of Edit recipe for an item (design 12.1): `/items/7/recipe`. */
export function editRecipePath(itemId: number): string {
  return `${itemsListPath}/${itemId}/recipe`;
}

/**
 * PRD 17.2, AC-58.1, AC-58.2: the roles that may view a recipe. A Seller is not one of them (AC-30.6): the API answers
 * a Seller's recipe read with `403`, so the front end does not ask.
 */
const recipeReaders: readonly Role[] = ['Warehouse', 'Production', 'Manager'];

/** AC-58.1, AC-58.2, design 12.10: true when any of the user's roles may view a recipe. */
export function canViewRecipes(roles: readonly Role[]): boolean {
  return roles.some((role) => recipeReaders.includes(role));
}

// What the read gives when no recipe is wanted: a finished answer with nothing in it, made here, so no request is
// sent. `as const` keeps the literal types, so it fits ApiResult.
const notWanted = { ok: true, status: 200, data: null } as const;

/**
 * Reads the recipe for the panel (design 16.28: `GET /items/{id}/recipe`), or sends nothing at all when `wanted` is
 * false: a raw material has no recipe panel (AC-58.1), and a Seller-only user must cause no recipe request
 * (AC-58.2). The answer is the recipe, or the API's "... has no recipe." sentence (`404`, src/api/recipes.ts), or
 * null when nothing was wanted.
 *
 * It is a hook, called by the item screen on every draw, because the screen's Refresh reloads the recipe too (F-14).
 * `wanted` becomes true only once the item has loaded as a finished product, which gives `useApiRead` a new read
 * function, so the request starts then.
 */
export function useRecipeRead(itemId: number, wanted: boolean): ApiRead<RecipeOrNone | null> {
  const load = useCallback(
    (): Promise<ApiResult<RecipeOrNone | null>> => (wanted ? readRecipe(itemId) : Promise.resolve(notWanted)),
    [itemId, wanted],
  );
  return useApiRead(load);
}

/** The props of {@link RecipePanel}. */
export interface RecipePanelProps {
  /** The finished product, as loaded by the item screen. */
  readonly item: Item;
  /** The recipe read from {@link useRecipeRead}. */
  readonly read: ApiRead<RecipeOrNone | null>;
  /** AC-58.3, F-11: true for a Manager, who sees Edit recipe or Set recipe. */
  readonly canEdit: boolean;
}

/**
 * Design 16.28: the recipe panel.
 *
 * - AC-58.1: per line, the raw material with its id ("Cheese (#3)") and the amount per unit of finished product with
 *   the material's unit ("0.015 kg", up to 6 decimals, design 12.7), in the stored order; above the table, "Last
 *   saved 2026-11-11 03:41. Raw material for one Bag." (local time, F-8).
 * - AC-58.1: with no recipe, the API's sentence ("Shredded cheese 1 kg bag has no recipe.") instead of the table.
 * - AC-58.3: a Manager sees "Edit recipe", or "Set recipe" when there is none.
 * - Design 16.28, 12.11: while the recipe loads, "Loading recipe..."; a read that fails otherwise shows its message
 *   inside the panel with Try again, and no link, since it is not known whether there is a recipe.
 */
export function RecipePanel({ item, read, canEdit }: RecipePanelProps) {
  const { state } = read;
  const answer = state.kind === 'loaded' ? state.data : null;
  const recipe = answer?.kind === 'recipe' ? answer.recipe : null;

  // Design 16.28: the stored lines, in the stored order (the API's), as a table of the list pattern (design 17.5).
  const columns: readonly DataTableColumn<RecipeLine>[] =
    recipe === null
      ? []
      : [
          {
            key: 'material',
            header: rawMaterialColumnHeader,
            lead: true,
            // F-10, design 12.8: an item on a recipe line is "Cheese (#3)".
            cell: (line) => <NameWithId name={line.itemName} id={line.itemId} />,
          },
          {
            key: 'amount',
            header: amountPerHeader(recipe.unit),
            numeric: true,
            // Design 12.7, decision #203: an amount per unit shows up to 6 decimals, with the material's unit.
            cell: (line) => <Quantity value={line.amountPerUnit} unit={line.unit} form="amount-per-unit" />,
          },
        ];

  return (
    <section className="panel" aria-labelledby="recipe-panel-heading">
      {/* Mockup item.html: the heading and its sub-line on the left, the Manager's link on the right. */}
      <div className="panel__head">
        <div>
          <h2 className="h2" id="recipe-panel-heading">
            {recipePanelTitle}
          </h2>
          {recipe !== null ? (
            <p className="sub">
              {/* Design 16.28: "Last saved 2026-11-11 03:41. Raw material for one Bag." */}
              Last saved <span className="num">{formatLocalTime(recipe.updatedAt)}</span>. Raw material for one{' '}
              <SafeText text={recipe.unit} />.
            </p>
          ) : null}
        </div>
        {/* AC-58.3, F-11: only a Manager, and only once it is known whether there is a recipe. */}
        {canEdit && answer !== null ? (
          <Link className="btn btn--secondary" to={editRecipePath(item.id)}>
            {recipe !== null ? editRecipeButtonText : setRecipeButtonText}
          </Link>
        ) : null}
      </div>
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="recipe" />
      {/* AC-58.1, design 5.4: the API's own sentence, word for word, as API text (it holds the product's name). */}
      {answer?.kind === 'none' ? (
        <p>
          <SafeText text={answer.message} />
        </p>
      ) : null}
      {recipe !== null ? (
        <DataTable
          // Mockup item.html: "Recipe of Shredded cheese 1 kg bag, 2 lines" (a caption holds text only).
          caption={`Recipe of ${showDirectionCharacters(recipe.finishedProductName)}, ${countText(recipe.lines.length, {
            singular: 'line',
            plural: 'lines',
          })}`}
          columns={columns}
          rows={recipe.lines}
          rowKey={(line) => line.itemId}
        />
      ) : null}
    </section>
  );
}
