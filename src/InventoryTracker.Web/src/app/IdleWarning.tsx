import { Dialog } from '../components/Dialog';
import { useIdleWarning } from '../session/idle';

/** Design 18.1 (the owner's wording, Q110): the warning's title. */
export const idleWarningTitle = "You'll be signed out in 1 minute.";

/** Design 18.1: the warning's line. */
export const idleWarningLine =
  'No one has used this screen for 14 minutes. Anything typed and not yet saved is lost when you are signed out.';

/** Design 18.1, 18.2: the warning's one button. */
export const staySignedInText = 'Stay signed in';

/**
 * The idle warning (AC-34.7a; design 12.3, 19; decisions #215 to #219), drawn by the page frame (src/app/Frame.tsx)
 * so that it watches every signed-in screen and never the sign-in screen. Draws nothing until 14 minutes without
 * activity; then the compact Dialog: `role="alertdialog"`, its title and line read when it opens, focus on "Stay
 * signed in", the page behind inert, above any other dialog or the open menu panel (the browser's top layer).
 *
 * "Stay signed in" and Escape close it. So does any other activity, which src/session/idle.ts hears first: pressing
 * the button is itself activity, so the warning is already closing when the press begins. With a mouse, pen or
 * finger the rest of that press arrives after the warning has gone, so idle.ts swallows the mouse press and click
 * that follow (decision #310) and they never reach the page behind. With Enter the button's click comes at once,
 * while the warning is still there. The button's own click still counts for a screen reader's "activate", which can
 * click a button without any key or pointer event reaching the page. The text never counts down and is not announced
 * again (decision #219). At 15 minutes the session ends (idle.ts).
 */
export function IdleWarning() {
  const { warning, stay } = useIdleWarning();
  if (!warning) {
    return null;
  }
  return (
    <Dialog
      compact
      title={idleWarningTitle}
      description={idleWarningLine}
      confirmLabel={staySignedInText}
      onConfirm={stay}
      onGoBack={stay}
    />
  );
}
