/**
 * The sign-in screen (US-34; design 16.1, mockup design/mockups/sign-in.html; architecture 15).
 *
 * The class names are the design's (design/mockups/app.css), so the screen takes its look from the stylesheet that
 * T-042 adds, with no inline style (the source guard forbids it, AC-37.5). Since T-045 the message areas, the fields
 * and the busy button are the shared form toolkit's (src/components/), which draw the same markup T-041 wrote here
 * (decision #262 e), so the screen behaves exactly as before.
 */
import { useEffect, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import type { ApiFailure } from '../../api/http';
import { BrandMark } from '../../app/BrandMark';
import { documentTitle, productName } from '../../app/documentTitle';
import { BusyButton } from '../../components/BusyButton';
import { Field } from '../../components/Field';
import {
  checkRequired,
  checkRequiredPassword,
  checksProblem,
  failureProblem,
  type FormProblem,
} from '../../components/formChecks';
import { InfoMessage, MessageArea } from '../../components/MessageArea';
import { useSubmit } from '../../components/useSubmit';
import { formatUtcOffset } from '../../format/times';
import { signIn } from '../../session/session';
import { useSession } from '../../session/SessionContext';
import {
  arrivalMessage,
  endedParameter,
  expiredText,
  homePath,
  returnParameter,
  safeReturnPath,
} from '../../session/signInAddress';

/** AC-34.3, design 7.1 and 12.4: a blank email, in the API's own words. Nothing is sent. */
export const emailRequiredText = 'Email is required.';

/** AC-34.3, design 7.1 and 12.4: a blank password, in the API's own words. Nothing is sent. */
export const passwordRequiredText = 'Password is required.';

/** The field names a message can belong to on this form; they are also the API's `errors` keys (design 12.4). */
type FieldName = 'email' | 'password';

/** The fields a refusal's `errors` may name. */
const formFields: readonly FieldName[] = ['email', 'password'];

/**
 * Design 12.4, AC-34.3: the checks the front end makes itself before sending. Email blank (spaces count as blank, as
 * the API judges it) or password empty (a password of spaces is still a password, as for the API) gives the API's
 * own sentence, so the user sees the same words either way. Returns null when both are filled.
 */
function checkFields(email: string, password: string): FormProblem<FieldName> | null {
  return checksProblem<FieldName>([
    checkRequired('email', email, emailRequiredText),
    checkRequiredPassword('password', password, passwordRequiredText),
  ]);
}

/**
 * What a failed sign-in shows (design 16.1, 12.4). A refusal ("Invalid email or password.", "Account temporarily
 * locked. Try again later.", AC-34.3) is the API's `detail` word for word, with any `email` or `password` field
 * message also under its field. No answer is the F-2 text (AC-34.8). "Nothing was changed." is not shown: signing in
 * is not a change (decision #262 c).
 */
function problemFrom(failure: ApiFailure): FormProblem<FieldName> {
  // `session-ended` gives no problem of its own. The sign-in request never carries a token, so the API does not answer
  // it `not-authenticated`; if it ever did, its message is this one (design 7.1, decision #262 f).
  return (
    failureProblem(failure, formFields, { change: false }) ?? {
      nothingChanged: false,
      messages: [expiredText],
      fields: {},
    }
  );
}

/**
 * Design 16.1: the sign-in screen at `/sign-in`. A card with the product's name, the title, the message area, Email,
 * Password and "Sign in", and the footer line under it; no header or menu.
 *
 * - Arrival message (`role="status"`) from the `ended` value in the address (design 18.1).
 * - AC-34.3: blank fields are checked without a request; a refusal keeps the email, empties the password, and moves
 *   focus to the message area so a screen reader reads it (design 12.4).
 * - AC-34.8: no answer shows the F-2 text.
 * - F-3: while the request runs, the button is `aria-disabled` with the spinner, and further submits are ignored.
 * - AC-34.1, AC-34.2: after signing in here, the safe return path opens, or Stock.
 * - Design 12.3, architecture 17: a person already signed in who arrives at `/sign-in` goes to Stock, whatever its
 *   `return` value.
 */
export function SignInScreen() {
  // Hooks first, in the same order on every draw (React's rule for hooks), before any early return below.
  const session = useSession();
  // useSearchParams reads the query part of the address ("?ended=expired&return=/stock").
  const [searchParams] = useSearchParams();
  const destination = safeReturnPath(searchParams.get(returnParameter));
  const arrival = arrivalMessage(searchParams.get(endedParameter));

  // useState keeps a value between draws of this component and gives a function to change it; changing it draws the
  // component again. The fields are "controlled" (src/components/Field.tsx): React holds what is typed and the inputs
  // show that value, so the screen can keep the email and empty the password after a refusal (AC-34.3).
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<FormProblem<FieldName> | null>(null);

  // useRef keeps a value between draws without drawing again when it changes. Here: the fields, to move focus to.
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  // F-3: one request per click or Enter (src/components/useSubmit.ts). A failed check sends nothing. A success is
  // 'leaving', so the form stays busy, which the redraw below reads to know the sign-in happened on this screen.
  const submit = useSubmit(() => {
    const failedCheck = checkFields(email, password);
    if (failedCheck !== null) {
      setProblem(failedCheck);
      return null;
    }
    return send(email, password);
  });
  const { busy } = submit;

  // useEffect runs code after React has put the screen on the page; the list at the end says when to run it again
  // ([] means only once, when the screen first appears). Design 16.1: focus starts in Email, or in Password when Email
  // is already filled (the browser's password manager may have filled it, row 83). The field's value on the page is
  // read, not the `email` state, because a password manager fills the page without telling React.
  useEffect(() => {
    if (emailInput.current !== null && emailInput.current.value !== '') {
      passwordInput.current?.focus();
    } else {
      emailInput.current?.focus();
    }
  }, []);

  if (session !== null) {
    // Signed in. The session module's change draws this screen again, and `replace` swaps the sign-in entry, so Back
    // does not lead to the form again. Which address opens depends on how the session came to be here:
    // - AC-34.1, AC-34.2: this screen's own sign-in just succeeded (`busy` is still true, because a success never
    //   clears it): the safe return path opens, or Stock.
    // - Design 12.3, architecture 17: someone already signed in arrived at /sign-in (for example with Back, or a
    //   link inside the app): Stock opens, whatever the return value says.
    return <Navigate to={busy ? destination : homePath} replace />;
  }

  async function send(typedEmail: string, typedPassword: string) {
    const result = await signIn(typedEmail, typedPassword);
    if (result.ok) {
      // The session has started; this screen is already being replaced by the return path (above). The form stays
      // busy on purpose: it is what tells that redraw that the sign-in happened here.
      return 'leaving' as const;
    }
    // AC-34.3, F-1, row 84: the email stays, the password is emptied after any refusal.
    setPassword('');
    setProblem(problemFrom(result.failure));
    return 'done' as const;
  }

  return (
    <main className="signin" id="main">
      {/* React 19 moves a <title> drawn anywhere into the page's head: the browser tab's title (design 12.2). */}
      <title>{documentTitle('Sign in')}</title>
      <div className="signin__card">
        <p className="signin__brand">
          {/* Design 16.1: the logo's symbol beside the live name; decorative, green here too (#291). */}
          <BrandMark />
          {productName}
        </p>
        <h1 className="title title--gap">Sign in</h1>

        {problem !== null ? (
          // Design 16.1, 12.4: a refusal or a failed check replaces the arrival message, in the error style. The
          // message area takes focus, so a screen reader reads it at once.
          <MessageArea problem={problem} />
        ) : arrival !== null ? (
          // Design 16.1, 19: the arrival message is in the info style and is a "status" region, which a screen
          // reader announces without moving focus.
          <InfoMessage text={arrival} />
        ) : null}

        {/* noValidate: the browser's own check bubbles are off; the design's checks and texts are used instead. */}
        <form noValidate onSubmit={submit.onSubmit}>
          <Field
            id="email"
            label="Email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            value={email}
            onChange={setEmail}
            ref={emailInput}
            errors={problem?.fields.email}
          />
          <Field
            id="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            ref={passwordInput}
            errors={problem?.fields.password}
          />
          {/* F-3, design 12.4: busy while the request runs (aria-disabled and the spinner; the label stays). */}
          <BusyButton busy={busy} type="submit" variant="primary">
            Sign in
          </BusyButton>
        </form>
      </div>
      {/* F-8, design 12.2: the footer line, the sign-in screen included. */}
      <p className="footer">Times are local ({formatUtcOffset()}).</p>
    </main>
  );
}
