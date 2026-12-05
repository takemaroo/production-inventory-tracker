/**
 * Change password (US-35; design 16.2, 12.4; architecture 15), at `/change-password`, for every role.
 *
 * The form pattern of design 16: a back link, the title, the message area, the fields in one column, the send button
 * at the end. Built from the shared form toolkit (src/components/: Field, MessageArea, BusyButton, useSubmit and the
 * checks in formChecks.ts), the first screen to use it.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title: "Change your password", an en dash, then "Production & Inventory Tracker" (design 12.2). The frame has
 * already checked that someone is signed in (src/app/ScreenGate.tsx); every role may open it.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { apiRequest, type ApiResult } from '../../api/http';
import { BusyButton } from '../../components/BusyButton';
import { Field } from '../../components/Field';
import { checkRequiredPassword, checksProblem, failureProblem, type FormProblem } from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { useSubmit } from '../../components/useSubmit';
import { endSession } from '../../session/session';
import { homePath } from '../../session/signInAddress';

/** Design 16.2: the page title, the screen's h1 (the route table gives the same words to the document title). */
export const changePasswordTitle = 'Change your password';

/** Design 16.2, decision #213: the back link above the title. */
export const backToStockText = 'Back to Stock';

/** Design 16.2, 18.2: the send button (primary). */
export const changePasswordButtonText = 'Change password';

/** Design 16.2: the first field's label. */
export const currentPasswordLabel = 'Current password';

/** Design 16.2: the second field's label. */
export const newPasswordLabel = 'New password';

/** Design 16.2: the third field's label; this entry is checked against the second and never sent. */
export const newPasswordAgainLabel = 'New password again';

/** Design 16.2, 18.7: the hint under New password, the API's policy (PRD section 5) in plain words. */
export const newPasswordHint = 'At least 8 characters, with an upper-case letter, a lower-case letter and a digit.';

/** Design 12.4, 16.2, 7.1: an empty Current password, in the API's own words. Nothing is sent. */
export const currentPasswordRequiredText = 'Current password is required.';

/** Design 12.4, 16.2, 7.1: an empty New password, in the API's own words. Nothing is sent. */
export const newPasswordRequiredText = 'New password is required.';

/** AC-35.2, design 16.2 and 18.3: the two new entries differ. Nothing is sent. */
export const newPasswordsDifferText = 'The new passwords do not match.';

/**
 * The form's fields. The first two are also the API's names, the keys a refusal's `errors` uses (design 7.1:
 * `currentPassword` for AC-04.2, `newPassword` for the policy), so a refusal's message lands under the right field.
 * "New password again" is the front end's alone; it is never sent.
 */
type FieldName = 'currentPassword' | 'newPassword' | 'newPasswordAgain';

/** The fields a refusal's `errors` may name. */
const apiFields: readonly FieldName[] = ['currentPassword', 'newPassword'];

/**
 * `POST /auth/change-password` (design 5.1) with the current and the new password; `204` with no body when the API
 * accepts. The request carries the session's token (src/api/http.ts adds it), which tells the API whose password it is.
 */
function changePassword(currentPassword: string, newPassword: string): Promise<ApiResult<undefined>> {
  return apiRequest<undefined>('POST', '/auth/change-password', { body: { currentPassword, newPassword } });
}

/**
 * Design 16.2, 12.4: the checks made before sending. An empty Current password or New password gets the API's own
 * sentence ("Current password is required.", "New password is required."). When a new password is typed and the
 * second entry differs, "The new passwords do not match." sits under "New password again" (AC-35.2). Only an empty
 * field counts as empty: a password of spaces is the API's to judge (decision #262 b). Returns null when every check
 * passes.
 */
function checkFields(
  currentPassword: string,
  newPassword: string,
  newPasswordAgain: string,
): FormProblem<FieldName> | null {
  return checksProblem<FieldName>([
    checkRequiredPassword('currentPassword', currentPassword, currentPasswordRequiredText),
    checkRequiredPassword('newPassword', newPassword, newPasswordRequiredText),
    // With no new password there is nothing to match yet: "New password is required." already says what to do.
    newPassword !== '' && newPasswordAgain !== newPassword
      ? { field: 'newPasswordAgain', message: newPasswordsDifferText }
      : null,
  ]);
}

/**
 * Design 16.2: the Change password screen.
 *
 * - AC-35.1: three fields; when the new entries match and the API accepts (`204`), the session ends and the sign-in
 *   screen opens with "Password changed. Sign in with your new password.", because the change ends every session of
 *   the user (AC-04.1), this one included.
 * - AC-35.2: different new entries show "The new passwords do not match." and send nothing.
 * - AC-35.3, F-1: a refusal shows "Nothing was changed." and the API's message word for word; "Current password is
 *   incorrect." also under Current password, the policy message under New password, the lock-out message in the
 *   message area only. After any answer that is not a success, all three fields are emptied (row 84) and focus moves
 *   to the message area.
 * - F-3: while the request runs, the button is busy and further clicks or Enter presses send nothing.
 */
export function ChangePasswordScreen() {
  // Three controlled fields (see src/components/Field.tsx): React holds what is typed, so the screen can empty them.
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordAgain, setNewPasswordAgain] = useState('');
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  const submit = useSubmit(() => {
    const failedCheck = checkFields(currentPassword, newPassword, newPasswordAgain);
    if (failedCheck !== null) {
      // Design 12.4, decision #262 a: a failed check is not a refusal. Nothing was sent, so what was typed stays.
      setProblem(failedCheck);
      return null;
    }
    return send(currentPassword, newPassword);
  });

  async function send(current: string, next: string) {
    const result = await changePassword(current, next);
    if (result.ok) {
      // AC-35.1, architecture 15: the token no longer works (AC-04.1). Ending the session drops it, blanks the page and
      // loads /sign-in?ended=password-changed, whose screen says "Password changed. Sign in with your new password."
      // The form stays busy meanwhile ('leaving'), so nothing can be sent again.
      endSession('password-changed');
      return 'leaving' as const;
    }
    // AC-35.3, F-1, row 84: after any refusal all three fields are emptied; the password is unchanged. The same holds
    // when no answer came (F-2), as on the sign-in screen (decision #262 a): password fields never keep their text
    // after a send.
    setCurrentPassword('');
    setNewPassword('');
    setNewPasswordAgain('');
    // A `401` `not-authenticated` (this session ended elsewhere, for example a Manager set a new password) gives no
    // problem: the session module is already loading the sign-in screen (architecture 15).
    setProblem(failureProblem(result.failure, apiFields));
    return 'done' as const;
  }

  return (
    <>
      {/* Decision #213: the back link above the title, naming where it goes. */}
      <Link className="back" to={homePath}>
        {backToStockText}
      </Link>
      <div className="page-head">
        <h1 className="title">{changePasswordTitle}</h1>
      </div>

      <MessageArea problem={problem} />

      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. */}
      <form className="form" noValidate onSubmit={submit.onSubmit}>
        <Field
          id="currentPassword"
          label={currentPasswordLabel}
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={setCurrentPassword}
          errors={problem?.fields.currentPassword}
        />
        <Field
          id="newPassword"
          label={newPasswordLabel}
          type="password"
          autoComplete="new-password"
          hint={newPasswordHint}
          value={newPassword}
          onChange={setNewPassword}
          errors={problem?.fields.newPassword}
        />
        <Field
          id="newPasswordAgain"
          label={newPasswordAgainLabel}
          type="password"
          autoComplete="new-password"
          value={newPasswordAgain}
          onChange={setNewPasswordAgain}
          errors={problem?.fields.newPasswordAgain}
        />
        <div className="form-actions">
          <BusyButton busy={submit.busy} type="submit" variant="primary">
            {changePasswordButtonText}
          </BusyButton>
        </div>
      </form>
    </>
  );
}
