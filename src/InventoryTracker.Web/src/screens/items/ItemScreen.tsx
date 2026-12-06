/**
 * Item, the detail (US-57: AC-57.1, AC-57.3 entry, AC-57.4, AC-57.6; design 16.28, 12.5, 12.11; mockup
 * design/mockups/item.html), at `/items/:id` for every role.
 *
 * The detail pattern: the back link "Back to items", the title "Shredded cheese 1 kg bag (#7)", the actions (Edit item
 * and Delete item for a Manager, then Refresh), the banner and the message area, then the Item panel with the type,
 * unit, creation time and description. Delete item opens the F-5 dialog.
 *
 * Under it, for a finished product and a Warehouse, Production or Manager user, the recipe panel (./RecipePanel.tsx,
 * T-050; AC-58.1 to AC-58.3). The screen's Refresh reloads the item and the recipe together (F-14).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. Its title there is
 * "Item (#7)", shown until the item has loaded; this screen then sets the real one (decision #264). The frame has
 * already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx). It reads the checked
 * value of its address with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's `useParams()`,
 * which gives the address as typed ("012" instead of "12").
 */
import { useCallback } from 'react';
import { Link, useNavigate } from 'react-router';
import { deleteItem, readItem, type Item } from '../../api/items';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useDefaultPageTitle, usePageTitle } from '../../app/pageTitle';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, handFlashBanner, useBanner } from '../../components/Banner';
import { Dialog, useDialog } from '../../components/Dialog';
import { failureProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { NameWithId, SafeText } from '../../components/SafeText';
import { isReloading, useApiRead, type ApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { ValueOrNone } from '../../format/NoValue';
import { itemLabel } from '../../format/names';
import { formatLocalTime } from '../../format/times';
import { useSession } from '../../session/SessionContext';
import { backToItemsText, itemsListPath, itemTypeWords } from './ItemsScreen';
import { canViewRecipes, RecipePanel, useRecipeRead } from './RecipePanel';

/** Design 16.28, 18.2: the Manager's action that opens Edit item (16.27). */
export const editItemButtonText = 'Edit item';

/** Design 16.28, 18.2 and 18.6: the action that opens the delete dialog, and the dialog's red confirm button. */
export const deleteItemButtonText = 'Delete item';

/** Design 16.28, 18.6: the delete dialog's body. */
export const deleteItemDescription =
  'This cannot be undone. An item with movements, recipe lines, order lines or sales order lines cannot be deleted.';

/** Design 16.28, mockup item.html: the Item panel's heading. */
export const itemPanelTitle = 'Item';

/**
 * The Item screen (design 16.28).
 *
 * - AC-57.1: the item's name with its id, type in words, unit, creation time (local, F-8) and description ("-" when
 *   none, line breaks kept).
 * - AC-57.3: a Manager sees "Edit item", which opens the form with the stored values (design 16.27).
 * - AC-57.4: a Manager sees "Delete item", with the F-5 dialog; only its red "Delete item" sends. On success Items
 *   opens without it, with "Deleted item Shredded cheese 1 kg bag (#7)."; a refusal ("Cheese has movements, recipe
 *   lines, order lines or sales order lines and cannot be deleted.") stays in the dialog, and the item stays.
 * - AC-57.6: Warehouse, Production and Seller users see the detail only, with no Edit item or Delete item (F-11).
 * - AC-58.1, AC-58.2: a finished product shows its recipe panel to Warehouse, Production and Manager users. A raw
 *   material has none, and for a Seller-only user the panel is absent and the recipe is never requested.
 * - F-12: a `404` shows 16.34, "Item not found", the API's "Item 9 not found." and "See all items".
 */
export function ItemScreen() {
  // Decision #300: called first, unconditionally, before any early return, so the "Added item ..." or "Saved item ..."
  // flash that the item form hands to this screen is taken on its first draw.
  const banner = useBanner();
  const navigate = useNavigate();
  const id = useRecordNumber('id');
  const defaultTitle = useDefaultPageTitle();
  const roles = useSession()?.roles ?? [];
  // F-11, AC-57.6: only a Manager may edit or delete an item (design 12.10: any of the user's roles counts).
  const isManager = roles.includes('Manager');

  // Design 16.28: `GET /items/{id}`, read when the screen opens and again only on Refresh (F-14). Refresh shows the
  // item as stored now; the screen has no field of its own, so nothing typed is ever replaced by it.
  const load = useCallback(() => readItem(id), [id]);
  const read = useApiRead(load);
  const { state } = read;
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale item is shown.
  const item = state.kind === 'loaded' ? state.data : null;

  // AC-58.1, AC-58.2, design 16.28: the recipe is read only for a finished product, and only when one of the user's
  // roles may view recipes. Until the item has loaded, nothing is wanted, so a Seller-only user, and anyone looking at
  // a raw material, never causes a recipe request.
  const wantsRecipe = item !== null && item.type === 'FinishedProduct' && canViewRecipes(roles);
  const recipeRead = useRecipeRead(id, wantsRecipe);

  // F-14, design 12.6: the one Refresh in the title row reloads the whole screen, the item and its recipe. It is busy
  // while either runs. (A failed recipe read also has its own Try again inside the panel, design 16.28.)
  const refresh: ApiRead<unknown> = {
    state:
      read.state.kind === 'loaded' && isReloading(recipeRead.state) ? { ...read.state, refreshing: true } : read.state,
    reload: () => {
      read.reload();
      recipeRead.reload();
    },
  };

  const deleteDialog = useDialog();

  // F-12, design 16.34: the read answered 404 (no such item, or deleted meanwhile).
  const notFound = state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404;
  // Design 12.2, 16.28: "Shredded cheese 1 kg bag (#7)" once the item is known, as plain text with direction
  // characters as markers. When it is not found, the same title the 16.34 screen sets ("Item not found").
  usePageTitle(item !== null ? itemLabel(item.name, item.id) : notFound ? `${recordKinds.item.kind} not found` : null);

  const remove = useSubmit(() => (item === null ? null : sendDelete(item)));

  async function sendDelete(toDelete: Item) {
    const result = await deleteItem(toDelete.id);
    if (!result.ok) {
      // AC-57.4, design 12.5: the refusal stays in the dialog, which stays open; it is copied to this screen's message
      // area when the user closes the dialog.
      deleteDialog.showFailure(failureProblem(result.failure, []));
      return 'done' as const;
    }
    // AC-57.4, design 16.28: Items opens, without the item, with "Deleted item {name} (#{id}).". The detail's history
    // entry is replaced (architecture 17), so Back never returns to an item that no longer exists. The flash is handed
    // just before the navigation, to the path it goes to (decision #300).
    handFlashBanner(
      itemsListPath,
      <>
        Deleted item <NameWithId name={toDelete.name} id={toDelete.id} />.
      </>,
    );
    navigate(itemsListPath, { replace: true });
    return 'leaving' as const;
  }

  if (notFound) {
    return <RecordNotFoundScreen record="item" message={state.failure.detail} />;
  }

  return (
    <>
      <Link className="back" to={itemsListPath}>
        {backToItemsText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.28: "Shredded cheese 1 kg bag (#7)"; until the item is known, the route table's "Item (#7)". */}
          <h1 className="title">{item !== null ? <NameWithId name={item.name} id={item.id} /> : defaultTitle}</h1>
        </div>
        <div className="actions">
          {/* Design 16.28, 19: Edit item, Delete item (both secondary), Refresh last. F-11: the first two for a
              Manager only. */}
          {isManager && item !== null ? (
            <>
              <Link className="btn btn--secondary" to={`${itemsListPath}/${item.id}/edit`}>
                {editItemButtonText}
              </Link>
              <button className="btn btn--secondary" type="button" onClick={deleteDialog.open}>
                {deleteItemButtonText}
              </button>
            </>
          ) : null}
          <RefreshButton read={refresh} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in the delete dialog, copied here when the dialog was closed. */}
      <MessageArea problem={deleteDialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="item" />

      {item !== null ? (
        <section className="panel" aria-labelledby="item-panel-heading">
          <h2 className="h2" id="item-panel-heading">
            {itemPanelTitle}
          </h2>
          {/* Design 16.28, mockup item.html: the facts as a description list, each term with its value. */}
          <dl className="facts">
            <div>
              <dt>Type</dt>
              <dd>{itemTypeWords[item.type]}</dd>
            </div>
            <div>
              <dt>Unit</dt>
              <dd>
                <SafeText text={item.unit} />
              </dd>
            </div>
            <div>
              <dt>Created</dt>
              {/* F-8, design 12.7: the computer's local time, "2026-11-11 03:30". */}
              <dd className="num">{formatLocalTime(item.createdAt)}</dd>
            </div>
            <div className="wide">
              <dt>Description</dt>
              {/* Design 12.8: a description keeps its line breaks; "-" (read as "none") when there is none. */}
              <dd>
                <ValueOrNone value={item.description} format={(text) => <SafeText text={text} keepLineBreaks />} />
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      {/* Design 16.28: the recipe panel, for a finished product and W, P or M only (AC-58.1, AC-58.2). */}
      {wantsRecipe && item !== null ? <RecipePanel item={item} read={recipeRead} canEdit={isManager} /> : null}

      {deleteDialog.isOpen && item !== null ? (
        <Dialog
          // Design 16.28, 18.6: "Delete item Shredded cheese 1 kg bag (#7)?", the name as API text (design 12.8).
          title={
            <>
              Delete item <NameWithId name={item.name} id={item.id} />?
            </>
          }
          description={deleteItemDescription}
          confirmLabel={deleteItemButtonText}
          destructive
          busy={remove.busy}
          problem={deleteDialog.problem}
          onConfirm={remove.run}
          onGoBack={deleteDialog.goBack}
        />
      ) : null}
    </>
  );
}
