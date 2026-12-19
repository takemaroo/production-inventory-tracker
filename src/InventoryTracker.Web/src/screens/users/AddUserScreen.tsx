/**
 * Add user (US-59: AC-59.2, AC-59.3, AC-59.8; design 16.31, 12.4; PRD F-1, F-3, F-4), at `/users/new`, for Manager
 * users only.
 *
 * The form pattern: the back link "Back to users", the title "Add a user", the message area, then the fields in one
 * column: "Email", "Password", "Password again" and the "Roles" group of four checkboxes, and "Add user". On success
 * the new user's detail opens with "Added user jorge.ibarra@example.com. The account is Active." (F-4).
 *
 * **Passwords stay out of sight** (AC-59.1, AC-03.4). Both password inputs are `type="password"`, so the browser shows
 * dots, and `autocomplete="new-password"`, so a password manager offers to make one rather than filling in the
 * Manager's own. What is typed is held in this screen's React state: it is sent once, in the request body, and is
 * never put in the address, a banner, a message or a log line. One known exception: React also writes a controlled
 * input's value into the input's `value` attribute in the page markup, so the password sits there (never shown, the
 * field draws dots) while it is typed and after a failed on-screen check, until the field is emptied. That comes from
 * the shared `Field` (src/components/Field.tsx), which Sign in and Change password use too, and is being fixed in a
 * separate shared change. After any answer that is not a success, both fields are emptied (design 16.31); after a
 * success the screen is replaced by the user's detail, and its state goes with it.
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name and gives the document
 * title "Add a user". The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx): a user without the Manager role gets "Not allowed" (AC-59.8, design 16.33).
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { addUser, roleOrder, type NewUserRequest } from '../../api/users';
import { handFlashBanner } from '../../components/Banner';
import { BusyButton } from '../../components/BusyButton';
import { Field, FieldError } from '../../components/Field';
import {
  checkRequired,
  checkRequiredPassword,
  checksProblem,
  failureProblem,
  type FormProblem,
} from '../../components/formChecks';
import { MessageArea } from '../../components/MessageArea';
import { SafeText } from '../../components/SafeText';
import { useSubmit } from '../../components/useSubmit';
import type { Role } from '../../session/session';
import { addUserButtonText, backToUsersText, userDetailPath, usersListPath } from './UsersScreen';

/** Design 16.31: the title, the screen's h1 (the route table gives the same words to the document title). */
export const addUserTitle = 'Add a user';

/** Design 16.31: the email field's label. */
export const emailLabel = 'Email';

/** Design 16.31: the first password field's label. */
export const passwordLabel = 'Password';

/** Design 16.31: the second password field's label; this entry is checked against the first and never sent. */
export const passwordAgainLabel = 'Password again';

/** Design 16.31, 18.7: the hint under Password, the API's policy (PRD section 5) in plain words. */
export const passwordHint = 'At least 8 characters, with an upper-case letter, a lower-case letter and a digit.';

/** Design 16.31: the legend of the four role checkboxes. */
export const rolesLegend = 'Roles';

/** AC-59.2, design 16.31, 12.4: a blank email, in the API's own words (design 7.1). Nothing is sent. */
export const emailRequiredText = 'Email is required.';

/** AC-59.2, design 16.31, 12.4: an empty password, in the API's own words. Nothing is sent. */
export const passwordRequiredText = 'Password is required.';

/** AC-59.2, design 16.31, 18.3: the two entries differ. Nothing is sent. */
export const passwordsDifferText = 'The passwords do not match.';

/** AC-59.2, design 16.31, 18.3: no role ticked, the API's own words. Nothing is sent. */
export const roleRequiredText = 'At least one role is required.';

/**
 * The form's fields. `email`, `password` and `roles` are also the API's names, the keys a refusal's `errors` uses
 * (design 7.1), so a refusal's message lands under the right field. "Password again" is the front end's alone.
 */
type FieldName = 'email' | 'password' | 'passwordAgain' | 'roles';

/** The fields a refusal's `errors` may name. */
const apiFields: readonly FieldName[] = ['email', 'password', 'roles'];

/** The id of the roles group's error line, which every checkbox names in `aria-describedby` while it shows. */
const rolesErrorId = 'roles-error';

/**
 * Design 16.31, 12.4: the checks made before sending, in the order of the fields. A blank email (empty or only spaces,
 * as the API judges it) and an empty password get the API's own sentences. When a password is typed and the second
 * entry differs, "The passwords do not match." sits under "Password again" (AC-59.2). With no role ticked, "At least
 * one role is required." sits under the group. Only an empty password counts as missing: a password of spaces is the
 * API's to judge (decision #262 b). Returns null when every check passes.
 */
function checkFields(
  email: string,
  password: string,
  passwordAgain: string,
  roles: readonly Role[],
): FormProblem<FieldName> | null {
  return checksProblem<FieldName>([
    checkRequired('email', email, emailRequiredText),
    checkRequiredPassword('password', password, passwordRequiredText),
    // With no password there is nothing to match yet: "Password is required." already says what to do (as on Change
    // password, design 16.2).
    password !== '' && passwordAgain !== password ? { field: 'passwordAgain', message: passwordsDifferText } : null,
    roles.length === 0 ? { field: 'roles', message: roleRequiredText } : null,
  ]);
}

/**
 * Design 16.31: the Add user screen.
 *
 * - AC-59.2: an email, a password entered twice and one or more of the four roles (one checkbox each, in role order).
 *   Different passwords show "The passwords do not match." and no role shows "At least one role is required."; with
 *   either, nothing is sent. On success (`201`) the new user's detail opens, with the banner.
 * - AC-59.3, F-1: a refusal ("A user with this email already exists.", "Email is not a valid email address.", the
 *   policy message) shows "Nothing was changed." and the API's message word for word, also under its field. The email
 *   and roles stay; both password fields are emptied (design 16.31).
 * - F-3: while the request runs, the button is busy and further clicks or Enter presses send nothing.
 */
export function AddUserScreen() {
  const navigate = useNavigate();
  // Controlled fields (see src/components/Field.tsx): React holds what is typed, so the screen can empty the passwords.
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordAgain, setPasswordAgain] = useState('');
  const [roles, setRoles] = useState<readonly Role[]>([]);
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  /** Ticks or unticks one role. The list is kept in role order, so it is sent in the order the API answers with. */
  function toggleRole(role: Role, ticked: boolean) {
    setRoles((current) => roleOrder.filter((each) => (each === role ? ticked : current.includes(each))));
  }

  const submit = useSubmit(() => {
    const failedCheck = checkFields(email, password, passwordAgain, roles);
    if (failedCheck !== null) {
      // Design 12.4, decision #262 a: a failed check is not a refusal. Nothing was sent, so what was typed stays, the
      // passwords included, as on Change password.
      setProblem(failedCheck);
      return null;
    }
    // Design 5.2: one copy of the password; the email as typed (the API trims it); the roles in role order.
    return send({ email, password, roles });
  });

  async function send(body: NewUserRequest) {
    const result = await addUser(body);
    if (!result.ok) {
      // Design 16.31: "both password fields emptied" after a refusal. The same holds when no answer came (F-2), as on
      // the sign-in and Change password screens (decision #262 a): password fields never keep their text after a send.
      setPassword('');
      setPasswordAgain('');
      // AC-59.3, F-1: the API's message word for word, each field's message under it; the email and roles stay. A
      // `401` `not-authenticated` gives no problem: the session module is already loading the sign-in screen.
      setProblem(failureProblem(result.failure, apiFields));
      return 'done' as const;
    }
    const user = result.data;
    const path = userDetailPath(user);
    // F-4, design 16.31 and 18.5: "Added user jorge.ibarra@example.com. The account is Active.", from the user as the
    // API returned it (a new user is always active, AC-03.1), the email as API text (design 12.8). Handed just before
    // the navigation, to the path it goes to (decision #300); the form's history entry is replaced by the record
    // (design 12.1), so Back does not reopen a form that would add the same person again.
    handFlashBanner(
      path,
      <>
        Added user <SafeText text={user.email} />. The account is Active.
      </>,
    );
    navigate(path, { replace: true });
    return 'leaving' as const;
  }

  const roleErrors = problem?.fields.roles ?? [];
  const rolesHaveErrors = roleErrors.length > 0;

  return (
    <>
      {/* Design 16.31: "Back to users", the list the new user joins. */}
      <Link className="back" to={usersListPath}>
        {backToUsersText}
      </Link>
      <div className="page-head">
        <h1 className="title">{addUserTitle}</h1>
      </div>

      {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. */}
      <form className="form" noValidate onSubmit={submit.onSubmit}>
        {/* Design 12.4: the message area at the top of the form that sent the request. */}
        <MessageArea problem={problem} />
        {/* Design 16.31: `type="email"` for the phone's email keyboard; `autocomplete="off"`, because the address is
            someone else's, not the Manager's own; no spell check, as on the sign-in screen. */}
        <Field
          id="email"
          label={emailLabel}
          type="email"
          autoComplete="off"
          spellCheck={false}
          value={email}
          onChange={setEmail}
          errors={problem?.fields.email}
        />
        <Field
          id="password"
          label={passwordLabel}
          type="password"
          autoComplete="new-password"
          hint={passwordHint}
          value={password}
          onChange={setPassword}
          errors={problem?.fields.password}
        />
        <Field
          id="passwordAgain"
          label={passwordAgainLabel}
          type="password"
          autoComplete="new-password"
          value={passwordAgain}
          onChange={setPasswordAgain}
          errors={problem?.fields.passwordAgain}
        />
        {/*
          Design 16.31, 19: four checkboxes in a fieldset whose legend names the group, so a screen reader says "Roles,
          group" and then "Warehouse, checkbox, not checked". Each label wraps its input, which ties the two without
          ids, and a click on the word ticks the box. Tab visits each checkbox and Space ticks it. The markup is the
          mockup's (design/mockups/user.html: `fieldset.field`, `legend.label`, `.checks`, `label.check`).
        */}
        <fieldset className="field">
          <legend className="label">{rolesLegend}</legend>
          <div className="checks">
            {roleOrder.map((role) => (
              <label className="check" key={role}>
                <input
                  type="checkbox"
                  name="roles"
                  value={role}
                  checked={roles.includes(role)}
                  onChange={(event) => toggleRole(role, event.target.checked)}
                  // Design 12.4: each field with a message has aria-invalid and aria-describedby naming it.
                  aria-invalid={rolesHaveErrors ? true : undefined}
                  aria-describedby={rolesHaveErrors ? rolesErrorId : undefined}
                />
                {role}
              </label>
            ))}
          </div>
          {rolesHaveErrors ? <FieldError id={rolesErrorId} messages={roleErrors} /> : null}
        </fieldset>
        <div className="form-actions">
          <BusyButton busy={submit.busy} type="submit" variant="primary">
            {addUserButtonText}
          </BusyButton>
        </div>
      </form>
    </>
  );
}
