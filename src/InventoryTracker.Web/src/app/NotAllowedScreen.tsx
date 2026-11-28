import { Link } from 'react-router';
import { homePath } from '../session/signInAddress';
import { usePageTitle } from './pageTitle';

/** Design 16.33 and 18.1: the page title of Not allowed. */
export const notAllowedTitle = 'Not allowed';

/** AC-36.2, design 16.33 and 18.1: the sentence of Not allowed. */
export const notAllowedText = 'Your roles do not allow this screen.';

/**
 * AC-36.2, AC-59.8, design 16.33: what an address of design 12.1 shows when none of the user's roles can open it. The
 * screen itself is never drawn, so no request for its data is sent and none of its data can show (design 12.10). The
 * menu marks no entry as current (the frame, src/app/Frame.tsx).
 *
 * Design 15 gives it the "message pattern" and no mockup: the page title, the sentence, then the link, laid out with
 * the mockups' page heading and text classes.
 */
export function NotAllowedScreen() {
  usePageTitle(notAllowedTitle);
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{notAllowedTitle}</h1>
        </div>
      </div>
      <p className="lead-text">{notAllowedText}</p>
      <p>
        <Link to={homePath}>Go to Stock</Link>
      </p>
    </>
  );
}
