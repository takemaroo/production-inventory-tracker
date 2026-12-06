/**
 * The recipe endpoints, as the front end uses them (docs/02-design.md section 5.4; US-08, US-58).
 *
 * A recipe is a single sub-resource of its finished product, `/items/{id}/recipe` (design 2.1): one `GET` to read it
 * (Warehouse, Production and Manager) and one `PUT` that replaces every line (Manager only, AC-08.1). Both answer
 * with the same body (decision #76).
 */
import { apiRequest, type ApiResult } from './http';
import { itemsPath } from './items';
import type { ApiNumber, ExactDecimal } from './json';

/** Design 5.4: one line of a recipe, exactly as the API sends it, in the stored order. */
export interface RecipeLine {
  /** The raw material's id. */
  readonly itemId: number;
  /** The raw material's name. */
  readonly itemName: string;
  /** The raw material's unit, for example "kg": the unit of `amountPerUnit` (AC-08.1). */
  readonly unit: string;
  /** How much of the raw material one unit of the finished product needs: exact text unless a whole number. */
  readonly amountPerUnit: ApiNumber;
}

/** Design 5.4: a recipe, exactly as `GET` and `PUT /items/{id}/recipe` answer it. */
export interface Recipe {
  readonly finishedProductId: number;
  readonly finishedProductName: string;
  /** The finished product's unit, for example "Bag": every amount is per one of it ("Amount per Bag"). */
  readonly unit: string;
  readonly lines: readonly RecipeLine[];
  /** When the recipe was last saved (UTC, ISO 8601). */
  readonly updatedAt: string;
}

/**
 * What reading a recipe gives a screen: the recipe, or the API's sentence for a finished product that has none
 * ("Shredded cheese 1 kg bag has no recipe.", design 5.4, 7.2). A "discriminated union", as `ApiResult` in ./http.ts.
 */
export type RecipeOrNone =
  | { readonly kind: 'recipe'; readonly recipe: Recipe }
  | { readonly kind: 'none'; readonly message: string };

/** One line of the `PUT` body (design 5.4). */
export interface RecipeLineRequest {
  /** The id of the raw material chosen in the picker (F-13: never built from typed text). */
  readonly itemId: number;
  /** The typed digits, checked by F-7, written as a bare JSON number with no rounding (architecture 16). */
  readonly amountPerUnit: ExactDecimal;
}

/** The address of one item's recipe, without the "/api/v1" base: `/items/7/recipe`. */
function recipePath(itemId: number): string {
  return `${itemsPath}/${itemId}/recipe`;
}

/**
 * AC-58.1, design 16.28 and 16.29: `GET /items/{id}/recipe`. A `404` here means "no recipe" (design 5.4: "`404`
 * means no recipe, shown as above, not as F-12"), so it comes back as a success of kind `none` with the API's own
 * sentence, shown word for word. Every other failure is returned as it came.
 *
 * Never call it for a Seller-only user: a Seller may not read recipes (AC-30.6), and AC-58.2 says the front end does
 * not even ask.
 */
export async function readRecipe(itemId: number): Promise<ApiResult<RecipeOrNone>> {
  const result = await apiRequest<Recipe>('GET', recipePath(itemId));
  if (result.ok) {
    return { ok: true, status: result.status, data: { kind: 'recipe', recipe: result.data } };
  }
  const { failure } = result;
  if (failure.kind === 'refused' && failure.status === 404) {
    return { ok: true, status: failure.status, data: { kind: 'none', message: failure.detail } };
  }
  return result;
}

/**
 * AC-58.3, AC-08.1: replaces the whole recipe (`PUT /items/{id}/recipe`, Manager only) with `lines`, in screen order.
 * The `200` answer is the recipe as stored. A refusal names the line by its position in the body sent
 * (`lines[1].itemId`, design 6), which the form maps back to its row (design 12.4).
 */
export function saveRecipe(itemId: number, lines: readonly RecipeLineRequest[]): Promise<ApiResult<Recipe>> {
  return apiRequest<Recipe>('PUT', recipePath(itemId), { body: { lines } });
}
