/**
 * User, the detail (US-59: AC-59.1, AC-59.4 to AC-59.8; F-1, F-2, F-3, F-4, F-5, F-11, F-12; design 16.32, 12.4,
 * 12.5, 12.10, 12.11), at `/users/:id` for Manager users only.
 *
 * The detail pattern: the back link "Back to users", the title (the user's email and an Active or Inactive badge) with
 * Refresh, the banner and the message area, then four panels, as in the mockup (design/mockups/user.html):
 *
 * - **Account**: the facts Roles, Status and Created.
 * - **Roles**: the four role checkboxes with the current roles ticked, and "Save roles" (AC-59.4).
 * - **Password**: "New password" and "New password again", and "Set password" (AC-59.7). On the signed-in Manager's own
 *   detail the panel holds only "To change your own password, use Change password.", with the link.
 * - **Access**: "Deactivate user" for an active user, "Reactivate user" for an inactive one (AC-59.5).
 *
 * Save roles, Set password, Deactivate user and Reactivate user each open an F-5 dialog; only its confirm button sends.
 * A refusal ("At least one active Manager is required.", AC-59.6) is shown in the dialog and copied to this screen's
 * message area when the dialog is closed (design 12.5).
 *
 * **"Own account" is decided by email** (decision #205): the sign-in response holds no user id (design 5.1), so the
 * user's email is compared with the signed-in email, ignoring letter case, as the API itself compares emails.
 *
 * **Passwords stay out of sight** (AC-59.1, AC-03.4), as on Add user: both inputs are the shared `Field` with
 * `type="password"`, so the text is never in the page markup (decision #343), and `autocomplete="new-password"`, so a
 * password manager offers to make one rather than filling in the Manager's own. What is typed is sent once, in the
 * request body, and is never put in the address, a banner or a message. Both fields are emptied after every answer,
 * success, refusal or none (design 16.32, 12.4; decision #342 a).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name. Its title there is "User",
 * shown until the user has loaded; this screen then sets the email (decision #264). The frame has already checked the
 * address and the user's roles before this is drawn (src/app/ScreenGate.tsx): a user without the Manager role gets
 * "Not allowed" (AC-59.8, design 16.33) and no user is requested. The screen reads the checked id with
 * `useScreenParams().id` (src/app/screenParams.tsx); a user id is a GUID, not a number, so `useRecordNumber` is not
 * used.
 */
import { useCallback, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  deactivateUser,
  reactivateUser,
  readUser,
  roleOrder,
  setUserPassword,
  setUserRoles,
  type User,
} from '../../api/users';
import { changePasswordPath } from '../../app/Header';
import { recordKinds, RecordNotFoundScreen } from '../../app/NotFoundScreen';
import { useDefaultPageTitle, usePageTitle } from '../../app/pageTitle';
import { useScreenParams } from '../../app/screenParams';
import { BannerArea, useBanner } from '../../components/Banner';
import { Dialog, useDialog } from '../../components/Dialog';
import { Field, FieldError } from '../../components/Field';
import { checkRequiredPassword, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { LoadFailure, LoadingLine, RefreshButton } from '../../components/LoadState';
import { MessageArea } from '../../components/MessageArea';
import { SafeText } from '../../components/SafeText';
import { StatusBadge, statusWords } from '../../components/StatusBadge';
import { useApiRead } from '../../components/useApiRead';
import { useSubmit, type SubmitOutcome } from '../../components/useSubmit';
import { showDirectionCharacters } from '../../format/direction';
import { formatLocalTime } from '../../format/times';
import type { Role } from '../../session/session';
import { useSession } from '../../session/SessionContext';
import { passwordHint, passwordsDifferText, roleRequiredText } from './AddUserScreen';
import { backToUsersText, rolesText, usersListPath } from './UsersScreen';

// ---------------------------------------------------------------------------------------------------------------------
// The texts this screen owns (design 16.32, 18).
// ---------------------------------------------------------------------------------------------------------------------

/** The four actions that open a dialog on this screen (design 16.32). None has an address of its own. */
export type UserAction = 'roles' | 'password' | 'deactivate' | 'reactivate';

/** Design 16.32, 18.2: the button that opens each dialog. */
export const userActionButtonText: Readonly<Record<UserAction, string>> = {
  roles: 'Save roles',
  password: 'Set password',
  deactivate: 'Deactivate user',
  reactivate: 'Reactivate user',
};

/** Design 16.32, 18.6: each dialog's confirm button. Only Change roles differs from the button that opened it. */
export const userActionConfirmText: Readonly<Record<UserAction, string>> = {
  roles: 'Change roles',
  password: 'Set password',
  deactivate: 'Deactivate user',
  reactivate: 'Reactivate user',
};

/** Design 16.32, 18.6: each dialog's body. */
export const userActionBody: Readonly<Record<UserAction, string>> = {
  roles: 'The new roles apply from this user\'s next sign-in. You can change them again later.',
  password: 'Their current password stops working. You can set another one later.',
  deactivate:
    'They are signed out at once and cannot sign in until the account is reactivated. You can reactivate it later.',
  reactivate: 'They can sign in again with their current password. You can deactivate the account later.',
};

/** AC-59.5, design 16.32, 18.6: what the deactivate dialog adds on the Manager's own account. */
export const ownDeactivateWarning = 'You will be signed out at once.';

/** Design 16.32: the panel headings, as in the mockup. */
export const panelTitles = { account: 'Account', roles: 'Roles', password: 'Password', access: 'Access' } as const;

/** Design 16.32: the legend of the role checkboxes and the hint under them. */
export const rolesLegend = 'Roles this user holds';
export const rolesHint = 'New roles apply from the user\'s next sign-in.';

/** Design 16.32: the two password fields' labels. The second is checked against the first and never sent. */
export const newPasswordLabel = 'New password';
export const newPasswordAgainLabel = 'New password again';

/** Design 12.4, 7.1: an empty new password, in the API's own words (`PUT /users/{id}/password`). Nothing is sent. */
export const newPasswordRequiredText = 'New password is required.';

/** AC-59.7, design 16.32, row 93: the line that replaces the password panel's fields on the Manager's own detail. */
export const ownPasswordBefore = 'To change your own password, use ';
export const changePasswordLinkText = 'Change password';

/** Design 16.32: the line above "Deactivate user". */
export const deactivateNote =
  'Deactivating signs this user out at once and stops every sign-in until a Manager reactivates the account.';

/** AC-59.4, design 16.32, 18.5: the banner after the roles changed. */
export const rolesChangedText =
  'The new roles apply from this user\'s next sign-in. To remove access now, deactivate the user.';

/** AC-59.7, design 16.32, 18.5: the banner after a password was set. */
export const passwordSetText = 'Password set. Tell the user to sign in with it and change it.';

/**
 * Design 18.6: the roles in the Change roles dialog's title, joined with ", " and the last with " and ":
 * "Warehouse", "Warehouse and Production", "Warehouse, Production and Seller".
 */
export function rolesInWords(roles: readonly Role[]): string {
  if (roles.length <= 1) {
    return roles.join('');
  }
  return `${roles.slice(0, -1).join(', ')} and ${roles.at(-1)}`;
}

/**
 * Decision #205: whether the user shown is the signed-in Manager. Emails are unique ignoring case (design 2.6); both
 * are put in upper case before comparing. This is the same idea as Identity's upper-case normalisation of emails, but
 * not identical: JavaScript's `toUpperCase()` differs from .NET's `ToUpperInvariant()` for a few letters (it turns
 * "ß" into "SS"; .NET leaves it). That only affects what this screen shows (Set password or the Change password line,
 * the self-deactivate warning), because the API enforces every rule itself.
 */
export function isOwnAccount(user: User, signedInEmail: string | undefined): boolean {
  return signedInEmail !== undefined && user.email.toUpperCase() === signedInEmail.toUpperCase();
}

// ---------------------------------------------------------------------------------------------------------------------
// The checks the panels make before their dialog opens (design 12.4, row 70).
// ---------------------------------------------------------------------------------------------------------------------

/** The roles group's one field; `roles` is also the API's key (design 5.2). */
type RolesField = 'roles';

/** The password panel's fields. `newPassword` is the API's key; "again" is the front end's alone. */
type PasswordField = 'newPassword' | 'newPasswordAgain';

/** The ids of the roles group's error line and hint, which every checkbox names in `aria-describedby`. */
const rolesErrorId = 'roles-error';
const rolesHintId = 'roles-hint';

/**
 * AC-59.7, design 16.32, 12.4: an empty new password gets the API's own sentence; when one is typed and the second
 * entry differs, "The passwords do not match." sits under "New password again". Only an empty password counts as
 * missing (decision #262 b), and with none there is nothing to match yet (as on Add user, decision #342 a). Returns
 * null when both checks pass.
 */
function checkPasswords(newPassword: string, again: string): FormProblem<PasswordField> | null {
  return checksProblem<PasswordField>([
    checkRequiredPassword('newPassword', newPassword, newPasswordRequiredText),
    newPassword !== '' && again !== newPassword ? { field: 'newPasswordAgain', message: passwordsDifferText } : null,
  ]);
}

// ---------------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What the screen shows: the user and the roles ticked in the Roles panel. `source` is the read's answer it came from.
 * When the read answers again (Refresh), the newer answer replaces both; after a change it is the user as the API
 * returned it (F-4).
 */
interface Shown {
  readonly source: User | null;
  readonly user: User | null;
  readonly roles: readonly Role[];
}

/**
 * The User screen (design 16.32).
 *
 * - AC-59.1: the user's email, roles, "Active" or "Inactive" in words, and creation time. No password anywhere.
 * - AC-59.4: the four checkboxes with the current roles ticked; none ticked shows "At least one role is required." and
 *   opens nothing; otherwise Save roles asks for confirmation, and on success the banner says "The new roles apply
 *   from this user's next sign-in. To remove access now, deactivate the user."
 * - AC-59.5: Deactivate user (active) or Reactivate user (inactive), each with a dialog; on success the badge, the
 *   Status fact and the button show the change. On the Manager's own account the dialog adds "You will be signed out
 *   at once."; after confirming, the screen reads the user again, the API answers that read `401`, and the session
 *   ends at the sign-in screen (AC-34.6, design 12.3; decision #344 a).
 * - AC-59.6: a refusal, for example "At least one active Manager is required.", shows "Nothing was changed." and the
 *   message in the dialog, which stays open; Go back copies it to this screen's message area.
 * - AC-59.7: on another user's detail, a new password entered twice, checked on screen, then the dialog; on success
 *   "Password set. Tell the user to sign in with it and change it.". On the Manager's own detail the line "To change
 *   your own password, use Change password." replaces the fields (row 93): the API would allow the reset without the
 *   current password (SEC-15), so the screen does not offer it.
 * - F-12: a `404` shows 16.34, "User not found", the API's "User not found." and "See all users".
 */
export function UserScreen() {
  // Decision #300, #342 f: called first, unconditionally, before any early return, so the "Added user ... The account
  // is Active." flash that Add user hands to this screen is taken on its first draw, whatever the read does next.
  const banner = useBanner();
  const id = useScreenParams().id;
  if (id === undefined) {
    // The route's path names `:id` and the gate has checked it, so this is only a programming mistake. It fails loudly
    // rather than asking for `GET /users/`, which is the list (as useRecordNumber does for record numbers).
    throw new Error('The screen\'s address has no value named "id".');
  }
  const defaultTitle = useDefaultPageTitle();
  const signedInEmail = useSession()?.email;

  // Design 16.32: `GET /users/{id}`, read when the screen opens and again only on Refresh (F-14), or after the
  // Manager deactivated their own account (see sendAccess).
  const load = useCallback(() => readUser(id), [id]);
  const read = useApiRead(load);
  const { state } = read;
  const loaded = state.kind === 'loaded' ? state.data : null;

  // A newer answer of the read replaces what is shown, the ticks included (adjusting state while drawing, as the unit
  // detail does: React draws again at once, before anything reaches the screen).
  const [shown, setShown] = useState<Shown>({ source: loaded, user: loaded, roles: loaded?.roles ?? [] });
  const [rolesProblem, setRolesProblem] = useState<FormProblem<RolesField> | null>(null);
  let current = shown;
  if (loaded !== null && shown.source !== loaded) {
    current = { source: loaded, user: loaded, roles: loaded.roles };
    setShown(current);
    // The ticks are the stored roles again, so a check of the old ticks no longer applies.
    setRolesProblem(null);
  }
  // Design 12.11: while loading, and after a failed read (a Refresh or Try again included), no stale user is shown.
  const user = loaded !== null ? current.user : null;
  const own = user !== null && isOwnAccount(user, signedInEmail);

  // Controlled password fields (src/components/Field.tsx): React holds what is typed, so the screen can empty them.
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordAgain, setNewPasswordAgain] = useState('');
  const [passwordProblem, setPasswordProblem] = useState<FormProblem<PasswordField> | null>(null);

  // One dialog at a time, so one dialog state serves all four actions; `action` says which one is open. A refusal
  // copied to the screen on closing is then always the latest one (design 12.5).
  const dialog = useDialog();
  const [action, setAction] = useState<UserAction>('roles');

  // F-12, design 16.34: the read answered 404.
  const notFound = state.kind === 'failed' && state.failure.kind === 'refused' && state.failure.status === 404;
  // Design 12.2, 16.32: the email once the user is known, as plain text with direction characters as markers (12.8).
  usePageTitle(
    user !== null ? showDirectionCharacters(user.email) : notFound ? `${recordKinds.user.kind} not found` : null,
  );

  const submit = useSubmit(() => {
    if (user === null) {
      return null;
    }
    if (action === 'password') {
      // Both fields are emptied after a refusal while the dialog stays open (design 12.5), so a second press of Set
      // password would send an empty password. The panel's checks run again instead, shown in the dialog, and nothing
      // is sent (decision #344 d).
      const failedCheck = checkPasswords(newPassword, newPasswordAgain);
      if (failedCheck !== null) {
        dialog.showCheck(failedCheck);
        return null;
      }
      return sendPassword(user, newPassword);
    }
    return action === 'roles' ? sendRoles(user, current.roles) : sendAccess(user, action);
  });

  /** AC-59.4: `PUT /users/{id}/roles` with the ticked roles, in role order. */
  async function sendRoles(target: User, roles: readonly Role[]): Promise<SubmitOutcome> {
    const result = await setUserRoles(target.id, roles);
    if (!result.ok) {
      // AC-59.6, F-1, design 12.5: "Nothing was changed." and the API's words in the dialog, which stays open with the
      // ticks as they were; copied to the screen's message area when it closes. The dialog has no field to put a
      // message under.
      dialog.showFailure(failureProblem(result.failure, []));
      return 'done';
    }
    const saved = result.data;
    // F-4: the screen now shows the user as the API returned it, and the ticks are the roles it stored.
    setShown((previous) => ({ source: previous.source, user: saved, roles: saved.roles }));
    dialog.close();
    banner.show(rolesChangedText);
    return 'done';
  }

  /** AC-59.7: `PUT /users/{id}/password` with `newPassword`; the second entry is never sent. */
  async function sendPassword(target: User, typed: string): Promise<SubmitOutcome> {
    const result = await setUserPassword(target.id, typed);
    // Design 16.32, 12.4, decision #342 a: both fields are emptied after any answer: a success ("Both fields
    // emptied."), a refusal, or no answer. A password field never keeps its text after a send.
    setNewPassword('');
    setNewPasswordAgain('');
    if (!result.ok) {
      // AC-59.7: the policy message, word for word, in the dialog (F-1), copied to the screen on Go back.
      dialog.showFailure(failureProblem(result.failure, []));
      return 'done';
    }
    dialog.close();
    banner.show(passwordSetText);
    return 'done';
  }

  /** AC-59.5: `POST /users/{id}/deactivate` or `/reactivate`, neither with a body. */
  async function sendAccess(target: User, chosen: 'deactivate' | 'reactivate'): Promise<SubmitOutcome> {
    const result = chosen === 'deactivate' ? await deactivateUser(target.id) : await reactivateUser(target.id);
    if (!result.ok) {
      // AC-59.6: deactivating the last active Manager is refused with "At least one active Manager is required.".
      dialog.showFailure(failureProblem(result.failure, []));
      return 'done';
    }
    const saved = result.data;
    // AC-59.5, F-4: the badge, the Status fact and the Access button now show the state the API answered with. The
    // ticks in the Roles panel are the user's input, so they stay as they are.
    setShown((previous) => ({ ...previous, user: saved }));
    dialog.close();
    // Design 18.5: "User jorge.ibarra@example.com is now Inactive." (or Active.), the email as API text (design 12.8).
    const stateWord = statusWords('active-state', saved.isActive ? 'Active' : 'Inactive');
    banner.show(
      <>
        User <SafeText text={saved.email} /> is now {stateWord}.
      </>,
    );
    if (chosen === 'deactivate' && isOwnAccount(saved, signedInEmail)) {
      // AC-59.5, design 16.32: "After deactivating oneself, the next request is answered 401 and 12.3 applies." The
      // API changed this Manager's security stamp, so their token no longer works. The screen sends that next request
      // at once, the same read Refresh sends, rather than waiting for the user's next click or the 60-second
      // notification refresh: the dialog promised "You will be signed out at once." The `401` `not-authenticated`
      // reaches src/api/http.ts, which ends the session at the sign-in screen (AC-34.6; decision #344 a).
      read.reload();
    }
    return 'done';
  }

  function openAction(chosen: UserAction) {
    setAction(chosen);
    dialog.open();
  }

  /** AC-59.4, design 16.32: Save roles checks that a role is ticked, then opens the Change roles dialog. */
  function saveRoles(event: FormEvent<HTMLFormElement>) {
    // The browser would load a new page on submit; the dialog is opened from script instead (see useSubmit).
    event.preventDefault();
    if (current.roles.length === 0) {
      // AC-59.4 (as AC-59.2), design 16.32: nothing opens, nothing is sent.
      setRolesProblem(checksProblem<RolesField>([{ field: 'roles', message: roleRequiredText }]));
      return;
    }
    setRolesProblem(null);
    openAction('roles');
  }

  /** AC-59.7, design 16.32: Set password checks the two entries, then opens the Set password dialog. */
  function setPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failedCheck = checkPasswords(newPassword, newPasswordAgain);
    // Design 12.4, decision #262 a: a failed check is not a refusal. Nothing was sent, so what was typed stays.
    setPasswordProblem(failedCheck);
    if (failedCheck === null) {
      openAction('password');
    }
  }

  /** Ticks or unticks one role. The list is kept in role order, so it is sent in the order the API answers with. */
  function toggleRole(role: Role, ticked: boolean) {
    setShown((previous) => ({
      ...previous,
      roles: roleOrder.filter((each) => (each === role ? ticked : previous.roles.includes(each))),
    }));
  }

  if (notFound) {
    return <RecordNotFoundScreen record="user" message={state.failure.detail} />;
  }

  const roleErrors = rolesProblem?.fields.roles ?? [];
  const rolesHaveErrors = roleErrors.length > 0;

  return (
    <>
      <Link className="back" to={usersListPath}>
        {backToUsersText}
      </Link>
      <div className="page-head">
        <div>
          {/* Design 16.32: the email and its badge; until the user is known, the route table's "User". The email sits
              in its own span, as the customer detail's name does, so a long one wraps within the title. */}
          <h1 className="title">
            {user !== null ? (
              <>
                <span>
                  <SafeText text={user.email} />
                </span>{' '}
                <StatusBadge kind="active-state" status={user.isActive ? 'Active' : 'Inactive'} />
              </>
            ) : (
              defaultTitle
            )}
          </h1>
        </div>
        <div className="actions">
          <RefreshButton read={read} />
        </div>
      </div>

      <BannerArea slot={banner} />
      {/* Design 12.5: a refusal shown in a dialog, copied here when the dialog was closed. */}
      <MessageArea problem={dialog.screenProblem} />
      <LoadFailure read={read} />
      <LoadingLine state={state} pluralNoun="user" />

      {user !== null ? (
        <>
          <AccountFacts user={user} />

          <section className="panel" aria-labelledby="user-roles-heading">
            <h2 className="h2" id="user-roles-heading">
              {panelTitles.roles}
            </h2>
            {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. */}
            <form className="form" noValidate onSubmit={saveRoles}>
              <MessageArea problem={rolesProblem} />
              {/* Design 16.32, 19: the checkboxes in a fieldset named by its legend, each label wrapping its input,
                  as on Add user. Each box is described by the error (when shown) and the hint. */}
              <fieldset className="field">
                <legend className="label">{rolesLegend}</legend>
                <div className="checks">
                  {roleOrder.map((role) => (
                    <label className="check" key={role}>
                      <input
                        type="checkbox"
                        name="roles"
                        value={role}
                        checked={current.roles.includes(role)}
                        onChange={(event) => toggleRole(role, event.target.checked)}
                        aria-invalid={rolesHaveErrors ? true : undefined}
                        aria-describedby={rolesHaveErrors ? `${rolesErrorId} ${rolesHintId}` : rolesHintId}
                      />
                      {role}
                    </label>
                  ))}
                </div>
                {rolesHaveErrors ? <FieldError id={rolesErrorId} messages={roleErrors} /> : null}
                <p className="hint" id={rolesHintId}>
                  {rolesHint}
                </p>
              </fieldset>
              <div className="form-actions">
                <button className="btn btn--primary" type="submit">
                  {userActionButtonText.roles}
                </button>
              </div>
            </form>
          </section>

          <section className="panel" aria-labelledby="user-password-heading">
            <h2 className="h2" id="user-password-heading">
              {panelTitles.password}
            </h2>
            {own ? (
              // AC-59.7, row 93: on the Manager's own detail, Set password is not offered; Change password asks for
              // the current password (SEC-15).
              <p className="note">
                {ownPasswordBefore}
                <Link to={changePasswordPath}>{changePasswordLinkText}</Link>.
              </p>
            ) : (
              <form className="form" noValidate onSubmit={setPassword}>
                <MessageArea problem={passwordProblem} />
                <Field
                  id="newPassword"
                  label={newPasswordLabel}
                  type="password"
                  autoComplete="new-password"
                  hint={passwordHint}
                  value={newPassword}
                  onChange={setNewPassword}
                  errors={passwordProblem?.fields.newPassword}
                />
                <Field
                  id="newPasswordAgain"
                  label={newPasswordAgainLabel}
                  type="password"
                  autoComplete="new-password"
                  value={newPasswordAgain}
                  onChange={setNewPasswordAgain}
                  errors={passwordProblem?.fields.newPasswordAgain}
                />
                <div className="form-actions">
                  <button className="btn btn--secondary" type="submit">
                    {userActionButtonText.password}
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="panel" aria-labelledby="user-access-heading">
            <h2 className="h2" id="user-access-heading">
              {panelTitles.access}
            </h2>
            {/* Design 16.32: the line belongs to Deactivate; an inactive user gets Reactivate alone (decision #344 b).
                Each button has its own key, so after a change the pressed one is gone and the dialog moves focus to
                the main area (decision #307 e). */}
            {user.isActive ? <p className="note">{deactivateNote}</p> : null}
            <div className="form-actions">
              {user.isActive ? (
                <button
                  key="deactivate"
                  className="btn btn--secondary"
                  type="button"
                  onClick={() => openAction('deactivate')}
                >
                  {userActionButtonText.deactivate}
                </button>
              ) : (
                <button
                  key="reactivate"
                  className="btn btn--secondary"
                  type="button"
                  onClick={() => openAction('reactivate')}
                >
                  {userActionButtonText.reactivate}
                </button>
              )}
            </div>
          </section>
        </>
      ) : null}

      {dialog.isOpen && user !== null ? (
        <Dialog
          title={<UserActionTitle action={action} user={user} roles={current.roles} />}
          // AC-59.5: on the Manager's own account the deactivate body adds the warning. It is part of the description,
          // so a screen reader reads it with the title when the dialog opens.
          description={
            action === 'deactivate' && own
              ? `${userActionBody.deactivate} ${ownDeactivateWarning}`
              : userActionBody[action]
          }
          confirmLabel={userActionConfirmText[action]}
          // Design 12.5: red for Deactivate, green otherwise.
          destructive={action === 'deactivate'}
          busy={submit.busy}
          problem={dialog.problem}
          onConfirm={submit.run}
          onGoBack={dialog.goBack}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The parts of the detail.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Design 16.32, 18.6: each dialog's title, the email as API text in its own SafeText (design 12.8): "Change the roles
 * of jorge.ibarra@example.com to Warehouse and Production?", "Set a new password for ...?", "Deactivate ...?",
 * "Reactivate ...?". The roles named are the ones ticked, which are the ones the dialog sends.
 */
function UserActionTitle({
  action,
  user,
  roles,
}: {
  readonly action: UserAction;
  readonly user: User;
  readonly roles: readonly Role[];
}) {
  const email = <SafeText text={user.email} />;
  switch (action) {
    case 'roles':
      return (
        <>
          Change the roles of {email} to {rolesInWords(roles)}?
        </>
      );
    case 'password':
      return <>Set a new password for {email}?</>;
    case 'deactivate':
      return <>Deactivate {email}?</>;
    case 'reactivate':
      return <>Reactivate {email}?</>;
  }
}

/**
 * AC-59.1, design 16.32: the Account panel's facts: Roles in words, in role order; Status ("Active" or "Inactive");
 * Created in local time (F-8).
 */
function AccountFacts({ user }: { readonly user: User }) {
  return (
    <section className="panel" aria-labelledby="user-account-heading">
      <h2 className="h2" id="user-account-heading">
        {panelTitles.account}
      </h2>
      {/* Design 17.5: the facts as a description list, each term above its value. */}
      <dl className="facts">
        <div>
          <dt>Roles</dt>
          <dd>
            <SafeText text={rolesText(user)} />
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{statusWords('active-state', user.isActive ? 'Active' : 'Inactive')}</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd className="num">{formatLocalTime(user.createdAt)}</dd>
        </div>
      </dl>
    </section>
  );
}
