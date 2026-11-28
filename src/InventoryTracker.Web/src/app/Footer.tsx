import { formatUtcOffset } from '../format/times';

/**
 * F-8, design 12.2 item 5 and 18.1: the footer of every signed-in screen, "Times are local (UTC-06:00)." with the
 * offset the computer's clock has now ("UTC+00:00" at zero). It is the page's `<footer>` landmark (a screen reader's
 * "content information"). The sign-in screen draws the same line itself (src/screens/auth/SignInScreen.tsx).
 *
 * The offset is worked out each time the footer is drawn, which is at every screen opened, so a change of time zone
 * or of summer time while the page is open shows on the next screen.
 */
export function Footer() {
  return (
    <footer className="footer">
      <p>Times are local ({formatUtcOffset()}).</p>
    </footer>
  );
}
