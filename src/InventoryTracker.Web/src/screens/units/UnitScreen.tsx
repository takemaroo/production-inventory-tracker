/**
 * Unit, the detail (US-56: AC-56.3, AC-56.4, AC-56.5; AC-37.3; design 16.25, 12.4, 12.5, 12.8), at `/units/:id` for
 * every role.
 *
 * The detail pattern: the back link "Back to units", the title "Unit kg (#1)", the actions (Delete unit for a Manager,
 * then Refresh), the banner and the message area. A Manager also gets the "Name" panel, where the stored name can be
 * changed (no dialog, F-5), and Delete unit opens the F-5 dialog. Other roles see the title only (AC-56.5).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. Its title there is
 * "Unit (#1)", shown until the unit has loaded; this screen then sets the real one (decision #264). The frame has
 * already checked the address and the user's roles before this is drawn (src/app/ScreenGate.tsx).
 */
import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { deleteUnit, readUnit, renameUnit, type Unit } from '../../api/units';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useDefaultPageTitle, usePageTitle } from '../../app/pageTitle';
import { useRecordNumber } from '../../app/screenParams';
import { BannerArea, handFlashBanner, useBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Dialog, useDialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { checkRequired, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { NameWithId } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit } from '../../components/useSubmit';
import { hiddenDirectionCharacters, showDirectionCharacters } from '../../format/direction';
import { idText } from '../../format/names';
import { useSession } from '../../session/SessionContext';
import { nameRequiredText } from './UnitsScreen';

/** Design 16.25: the back link at the top. */
export const backToUnitsText = 'Back to units';

/** Design 16.25: the Manager's panel heading, which is also the field's label. */
export const namePanelTitle = 'Name';

/** Design 16.25, 18.2: the rename button (secondary). */
export const saveNameButtonText = 'Save name';

/** Design 16.25, 18.2 and 18.6: the action that opens the delete dialog, and the dialog's red confirm button. */
export const deleteUnitButtonText = 'Delete unit';

/** Design 16.25, 18.6: the delete dialog's body. */
export const deleteUnitDescription = 'This cannot be undone. A unit used by an item cannot be deleted.';

/** Where Units lives, for the back link and after a delete (design 12.1); the same path 16.34's "See all units" uses. */
const unitsPath = recordKinds.unit.listPath;

/** The rename form's one field, by the API's name (design 5.3), so a refusal's `errors.name` lands under it. */
type FieldName = 'name';
const apiFields: readonly FieldName[] = ['name'];

/** Design 12.2, 16.25: "Unit kg (#1)" as plain text, for the document title, with direction characters as markers. */
function unitTitleText(unit: Unit): string {
  return `Unit ${showDirectionCharacters(unit.name)} ${idText(unit.id)}`;
}

/**
 * What the screen shows: the unit and the text in the name field. `source` is the read's answer it came from. When
 * the read answers again (Refresh), the newer record replaces it; after a rename it is the unit as the PUT returned it
 * (F-4: the screen shows the record as the API returned it).
 */
interface Shown {
  readonly source: Unit | null;
  readonly unit: Unit | null;
  readonly nameText: string;
}

/**
 * The Unit screen (design 16.25).
 *
 * - AC-56.3: a Manager sees the stored name in the Name field (exactly as stored, design 12.8) and "Save name". A blank
 *   name is refused on screen with the API's "Name is required."; any other refusal shows "Nothing was changed." and
 *   the API's message word for word (AC-56.2's refusals), and keeps the typed name. On success the title shows the new
 *   name and the banner says "Saved unit kilogram (#1)." (F-4).
 * - AC-37.3: when the stored name holds direction characters, the line "This text contains hidden direction
 *   characters: U+202E." sits under the field.
 * - AC-56.4: Delete unit opens the F-5 dialog; only its red "Delete unit" sends. On success Units opens with "Deleted
 *   unit kg (#1)."; a refusal ("Unit is used by one or more items.") stays in the dialog and the unit stays.
 * - AC-56.5: other roles see no Name panel and no Delete unit (F-11).
 * - F-12: a `404` shows 16.34, "Unit not found", the API's "Unit 9 not found." and "See all units".
 */
export function UnitScreen() {
  // Decision #300: called first, unconditionally, before any early return. Nothing hands this screen a flash; the
  // rename shows its own banner with `banner.show`.
  const banner = useBanner();
  const navigate = useNavigate();
  const id = useRecordNumber('id');
  const defaultTitle = useDefaultPageTitle();
  // F-11, AC-56.5: only a Manager may rename or delete a unit (design 12.10: any of the user's roles counts).
  const isManager = useSession()?.roles.includes('Manager') ?? false;

  // Design 16.25: `GET /units/{id}`, read when the screen opens and again only on Refresh (F-14).
  const load = useCallback(() => readUnit(id), [id]);
  const read = useApiRead(load);
  const { state } = read;
  const loaded = state.kind === 'loaded' ? state.data : null;

  // A newer answer of the read replaces what is shown (adjusting state while drawing, as src/components/
  // useListAddress.ts does for filters: React draws again at once, before anything reaches the screen). So Refresh
  // shows the unit as stored now, and puts its stored name back in the field.
  const [shown, setShown] = useState<Shown>({ source: loaded, unit: loaded, nameText: loaded?.name ?? '' });
  const [renameProblem, setRenameProblem] = useState<FormProblem<FieldName> | null>(null);
  let current = shown;
  if (loaded !== null && shown.source !== loaded) {
    current = { source: loaded, unit: loaded, nameText: loaded.name };
    setShown(current);
    // The typed name is gone, so a refusal of it no longer applies: no field message, aria-invalid or message area
    // stays beside the stored name (design 12.4: messages describe what is in the field).
    setRenameProblem(null);
  }
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale unit is shown.
  const unit = loaded !== null ? current.unit : null;

  const deleteDialog = useDialog();

  // F-12, design 16.34: the read answered 404 (no such unit, or deleted meanwhile).
  const notFound = state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404;
  // Design 12.2: "Unit kg (#1)" once the unit is known. When it is not found, the same title the 16.34 screen sets, so
  // whichever of the two sets it last, the tab says "Unit not found".
  usePageTitle(unit !== null ? unitTitleText(unit) : notFound ? `${recordKinds.unit.kind} not found` : null);

  const rename = useSubmit(() => {
    if (unit === null) {
      return null;
    }
    // Design 12.4: the one check the front end makes itself, in the API's words; every other rule is the API's.
    const failedCheck = checksProblem<FieldName>([checkRequired('name', current.nameText, nameRequiredText)]);
    if (failedCheck !== null) {
      setRenameProblem(failedCheck);
      return null;
    }
    return sendRename(unit.id, current.nameText);
  });

  async function sendRename(unitId: number, name: string) {
    const result = await renameUnit(unitId, name);
    if (!result.ok) {
      // AC-56.3, F-1: the API's message word for word, also under the field; the typed name stays.
      setRenameProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const saved = result.data;
    // F-4: the screen now shows the unit as the API returned it (the name trimmed); the field holds that stored name.
    setShown((previous) => ({ source: previous.source, unit: saved, nameText: saved.name }));
    setRenameProblem(null);
    // AC-56.3, design 18.5: "Saved unit {name} (#{id}).", the name as API text in its own SafeText (design 12.8).
    banner.show(
      <>
        Saved unit <NameWithId name={saved.name} id={saved.id} />.
      </>,
    );
    return 'done' as const;
  }

  const remove = useSubmit(() => (unit === null ? null : sendDelete(unit)));

  async function sendDelete(toDelete: Unit) {
    const result = await deleteUnit(toDelete.id);
    if (!result.ok) {
      // AC-56.4, design 12.5: the refusal ("Unit is used by one or more items.") stays in the dialog, which stays open;
      // it is copied to this screen's message area when the user closes the dialog.
      deleteDialog.showFailure(failureProblem(result.failure, []));
      return 'done' as const;
    }
    // AC-56.4, design 16.25: Units opens, without the unit, with "Deleted unit kg (#1).". The detail's history entry is
    // replaced (architecture 17), so Back never returns to a unit that no longer exists. The flash is handed just before
    // the navigation, to the path it goes to (decision #300).
    handFlashBanner(
      unitsPath,
      <>
        Deleted unit <NameWithId name={toDelete.name} id={toDelete.id} />.
      </>,
    );
    navigate(unitsPath, { replace: true });
    return 'leaving' as const;
  }

  if (notFound) {
    return <RecordNotFoundScreen record="unit" message={state.failure.detail} />;
  }

  // AC-37.3, design 12.8: the line for the stored name (not what is being typed), or none.
  const hiddenLine = unit !== null ? hiddenDirectionCharacters(unit.name) : null;

  return (
    <>
      <Link className="back" to={unitsPath}>
        {backToUnitsText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.25: "Unit kg (#1)"; until the unit is known, the route table's "Unit (#1)". */}
          <h1 className="title">
            {unit !== null ? (
              <>
                Unit <NameWithId name={unit.name} id={unit.id} />
              </>
            ) : (
              defaultTitle
            )}
          </h1>
        </div>
        <div className="actions">
          {/* Design 19: the title row's actions, Refresh last. F-11: Delete unit only for a Manager. */}
          {isManager && unit !== null ? (
            <button className="btn btn--secondary" type="button" onClick={deleteDialog.open}>
              {deleteUnitButtonText}
            </button>
          ) : null}
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in the delete dialog, copied here when the dialog was closed. */}
      <MessageArea problem={deleteDialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="unit" />

      {isManager && unit !== null ? (
        <section className="panel" aria-labelledby="unit-name-heading">
          <h2 className="h2" id="unit-name-heading">
            {namePanelTitle}
          </h2>
          {/* AC-56.3, F-5: the rename is not in the F-5 list, so it sends with no dialog. */}
          <form className="form" noValidate onSubmit={rename.onSubmit}>
            <MessageArea problem={renameProblem} />
            {/* Design 12.8: the field holds the stored text exactly (direction characters included, unmarked); the
                hidden-direction line below it says which ones it holds. It is tied to the field like a hint. */}
            <Field
              id="name"
              label={namePanelTitle}
              hint={hiddenLine ?? undefined}
              value={current.nameText}
              onChange={(text) => setShown((previous) => ({ ...previous, nameText: text }))}
              errors={renameProblem?.fields.name}
            />
            <div className="form-actions">
              <BusyButton busy={rename.busy} type="submit" variant="secondary">
                {saveNameButtonText}
              </BusyButton>
            </div>
          </form>
        </section>
      ) : null}

      {deleteDialog.isOpen && unit !== null ? (
        <Dialog
          // Design 16.25, 18.6: "Delete unit kg (#1)?", the name as API text in its own SafeText (design 12.8).
          title={
            <>
              Delete unit <NameWithId name={unit.name} id={unit.id} />?
            </>
          }
          description={deleteUnitDescription}
          confirmLabel={deleteUnitButtonText}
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
