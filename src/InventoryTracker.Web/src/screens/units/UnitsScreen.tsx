/**
 * Units, the list (US-56: AC-56.1, AC-56.2, AC-56.5; design 16.24, 12.4, 12.6), at `/units` for every role.
 *
 * The list pattern of design 12.6 with no filter: the title and Refresh, the banner and the message areas, then, for a
 * Manager only, the small Add unit form above the table, then the count line, the table and the pager. Every unit is
 * one row: its name (a link to its detail, design 16.25) and its id. The API sends them newest first (decision #68).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Units". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { addUnit, readUnitsPage, type Unit } from '../../api/units';
import { RecordLink } from '../../app/RecordLink';
import { BannerArea, useBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import type { ListNouns } from '../../components/CountLine';
import type { DataTableColumn } from '../../components/DataTable';
import { Field } from '../../components/Field';
import { checkRequired, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { PagedList, type EmptySentences } from '../../components/PagedList';
import { NameWithId, SafeText } from '../../components/SafeText';
import { useApiRead } from '../../components/useApiRead';
import { useListAddress, type FilterReaders } from '../../components/useListAddress';
import { useSubmit } from '../../components/useSubmit';
import { useSession } from '../../session/SessionContext';

/** Design 16.24: the page title, the screen's h1 and the start of the table's caption ("Units, 3 units"). */
export const unitsTitle = 'Units';

/** The list's nouns, for the count line ("3 units"), the caption and "Loading units...". */
const nouns: ListNouns = { singular: 'unit', plural: 'units' };

/**
 * AC-56.1, design 18.4: the sentence for an empty list. Units has no filter (design 16.24), so the "match these
 * filters" sentence can never show; design 18.4 leaves it blank, and the same sentence stands in for it.
 */
export const noUnitsText = 'No units yet. A Manager adds them.';
const unitsEmpty: EmptySentences = { noRecords: noUnitsText, noMatches: noUnitsText };

/** Design 16.24: the Add unit field's label. */
export const newUnitNameLabel = 'New unit name';

/** Design 16.24, 18.7: the hint under it. */
export const newUnitNameHint = 'Up to 50 characters, for example kg or Bag.';

/** Design 16.24, 18.2: the Add unit button (primary). */
export const addUnitButtonText = 'Add unit';

/** Design 12.4, 16.24: a blank name, in the API's own words (design 7.2), checked before anything is sent. */
export const nameRequiredText = 'Name is required.';

/** The form's one field, by the API's name (design 5.3), so a refusal's `errors.name` lands under it. */
type FieldName = 'name';
const apiFields: readonly FieldName[] = ['name'];

/** Design 16.24: the list has no filter, so the address holds only the page (`/units?page=2`). */
type UnitFilters = Record<never, never>;
const filterReaders: FilterReaders<UnitFilters> = {};

/**
 * Design 16.24: the two columns. The name is the row's lead and a link to the unit (design 12.6: the whole row can be
 * clicked, but only the link is a Tab stop). The unit name is API text, so it is a SafeText (design 12.8).
 */
const columns: readonly DataTableColumn<Unit>[] = [
  {
    key: 'unit',
    header: 'Unit',
    lead: true,
    cell: (unit) => (
      <RecordLink to={`/units/${unit.id}`} className="row-link">
        <SafeText text={unit.name} />
      </RecordLink>
    ),
  },
  // Design 16.24: "#1". In the `num` class, so the id keeps tabular figures and never wraps (decision #220).
  { key: 'id', header: 'Id', numeric: true, cell: (unit) => <span className="num">#{unit.id}</span> },
];

/**
 * The Units screen (design 16.24).
 *
 * - AC-56.1: every unit with its name and id, newest first, 50 to a page (F-6), or "No units yet. A Manager adds them."
 * - AC-56.2: a Manager sees the Add unit form. A blank name is refused on screen with the API's "Name is required.";
 *   any other refusal shows "Nothing was changed." and the API's message word for word (F-1), and keeps the typed name.
 *   On success the field empties, the list reloads at page 1 and the banner says "Added unit kg (#1)." (F-4).
 * - AC-56.5: Warehouse, Production and Seller users see the list only, with no Add unit form (F-11).
 */
export function UnitsScreen() {
  // Decision #300: called first, unconditionally, so the "Deleted unit ..." flash that the unit's detail hands to this
  // screen (design 16.25) is taken on its first draw. Add unit shows its own banner with `banner.show`.
  const banner = useBanner();
  const navigate = useNavigate();
  // F-11, AC-56.5: only a Manager may add units, so only a Manager gets the form. A user with several roles gets it if
  // any of them is Manager (design 12.10).
  const isManager = useSession()?.roles.includes('Manager') ?? false;

  const list = useListAddress(filterReaders);
  const { page } = list;
  // F-6, design 16.24: `GET /units?page=...&pageSize=50`. useCallback makes a new read function only when the page in
  // the address changes, which is what tells useApiRead to read again (F-14: nothing else reloads by itself).
  const load = useCallback(() => readUnitsPage(page), [page]);
  const read = useApiRead(load);
  const { state } = read;

  const [name, setName] = useState('');
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  const submit = useSubmit(() => {
    // Design 12.4: the one check the front end makes itself, in the API's words. Every other rule (length, characters
    // that are not allowed, a name already taken) is the API's (AC-56.2).
    const failedCheck = checksProblem<FieldName>([checkRequired('name', name, nameRequiredText)]);
    if (failedCheck !== null) {
      setProblem(failedCheck);
      return null;
    }
    return send();
  });

  async function send() {
    const result = await addUnit(name);
    if (!result.ok) {
      // AC-56.2, F-1: "Nothing was changed." and the API's message word for word, also under the field; the name stays.
      setProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const added = result.data;
    // F-4, design 18.5: "Added unit {name} (#{id}).", from the unit as the API returned it (its name trimmed).
    banner.show(
      <>
        Added unit <NameWithId name={added.name} id={added.id} />.
      </>,
    );
    setName('');
    setProblem(null);
    // Design 16.24: "the list reloads at page 1". The newest unit is first (decision #68), so the new one shows at the
    // top. On page 1 that is a Refresh, which keeps the rows on screen while it runs (decision #210); on another page,
    // the address of page 1 (a new history entry, like the pager's links), which reads page 1.
    // shortcut: if a read is still running when the unit is added, useApiRead ignores this second reload, so the new
    // unit shows only after the next Refresh, upgrade when useApiRead can queue one more read.
    if (page === 1) {
      read.reload();
    } else {
      navigate(list.pageAddress(1));
    }
    return 'done' as const;
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{unitsTitle}</h1>
        </div>
        <div className="actions">
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      <LoadFailure read={read} />

      {isManager ? (
        // AC-56.2, design 16.24: a small form above the table; no dialog (F-5 does not list it). It sits in the
        // design system's panel (design 17.5), whose margin keeps the count line below at the page's usual distance;
        // without it the count line sat right under the button (seen in Edge, decision #315). noValidate: the
        // browser's own check bubbles are off; the design's checks and texts are used instead.
        <div className="panel">
          <form className="form" noValidate onSubmit={submit.onSubmit}>
            {/* Design 12.4: the message area at the top of the form that sent the request. */}
            <MessageArea problem={problem} />
            <Field
              id="name"
              label={newUnitNameLabel}
              hint={newUnitNameHint}
              value={name}
              onChange={setName}
              errors={problem?.fields.name}
            />
            <div className="form-actions">
              <BusyButton busy={submit.busy} type="submit" variant="primary">
                {addUnitButtonText}
              </BusyButton>
            </div>
          </form>
        </div>
      ) : null}

      <LoadingLine state={state} pluralNoun={nouns.plural} />
      {state.kind === 'loaded' ? (
        <PagedList
          page={state.data}
          captionLead={unitsTitle}
          nouns={nouns}
          columns={columns}
          rowKey={(unit) => unit.id}
          rowsAreLinks
          empty={unitsEmpty}
          anyFilterSet={list.anyFilterSet}
          pageAddress={list.pageAddress}
        />
      ) : null}
    </>
  );
}

