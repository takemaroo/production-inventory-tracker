/**
 * What a screen shows about its read rather than its data (design 12.11 "Load states every screen shares", 12.4,
 * 12.6; F-1, F-2, F-14). Each piece takes the state from `useApiRead` (./useApiRead.ts):
 *
 * - {@link LoadingLine}: "Loading items..." with the spinner, where the content will be, once 300 ms have passed.
 * - {@link LoadFailure}: the message area with the API's message or the F-2 sentence, and Try again.
 * - {@link RefreshButton}: Refresh, busy while it runs (design 12.6).
 *
 * They are separate because they sit in different places on the screen (design 19, keyboard order): Refresh in the
 * title row, the message area under the title, the loading line where the list or record will be drawn.
 */
import { useEffect, useRef } from 'react';
import { failureText } from '../api/http';
import { SafeText } from './SafeText';
import { isReloading, type ApiRead, type ApiReadState } from './useApiRead';

// The ellipsis "..." as one character (U+2026), built from its code point so no editor or tool can change it.
const ellipsis = String.fromCodePoint(0x2026);

/** Design 18.1: "Loading {plural noun}...", for example "Loading production orders..." (with the one-character ellipsis). */
export function loadingText(pluralNoun: string): string {
  return `Loading ${pluralNoun}${ellipsis}`;
}

/**
 * The id of the page frame's main area (src/app/Frame.tsx: `<main id="main" tabIndex={-1}>`), the target of the skip
 * link "Skip to content". It can take focus from script without being a Tab stop. Decision #271 sends focus there.
 */
export const mainAreaId = 'main';

/** Design 18.2: the button that repeats a failed read (design 12.4). */
export const tryAgainText = 'Try again';

/** Design 18.2: the button that reloads a screen's data (F-14). */
export const refreshText = 'Refresh';

/** The props of {@link LoadingLine}. */
export interface LoadingLineProps {
  readonly state: ApiReadState<unknown>;
  /** The screen's own plural noun, for example "items" or "production orders" (design 12.11). */
  readonly pluralNoun: string;
}

/**
 * Design 12.11: while the first answer is awaited, nothing for 300 ms, then a 16 px spinner and "Loading items...".
 * It is a `status` region, so a screen reader may say it without moving focus. The spinner is decoration
 * (`aria-hidden`); the words say it all.
 */
export function LoadingLine({ state, pluralNoun }: LoadingLineProps) {
  if (state.kind !== 'loading' || !state.slow) {
    return null;
  }
  // No mockup draws this line. `row-gap` (a flex row with a gap) puts the spinner just before the words, and `note`
  // gives the muted list text. (The count line's `list-meta` was tried first: it spreads its children to both ends, so
  // in Edge the spinner sat at the far left and the words at the far right.)
  return (
    <div className="row-gap note" role="status">
      <span className="spin" aria-hidden="true"></span>
      <p>{loadingText(pluralNoun)}</p>
    </div>
  );
}

/** The props of {@link LoadFailure}. */
export interface LoadFailureProps {
  /** The read, from `useApiRead`: its state, and `reload` for Try again. */
  readonly read: ApiRead<unknown>;
}

/**
 * Design 12.4 and 12.11, F-1, F-2: a failed read. The message area holds the API's `detail` word for word (as text,
 * design 12.8) or the fixed sentence for no answer or no message, and a "Try again" button that repeats the read.
 * A refused read has no "Nothing was changed." line: only a change gets it (design 12.4).
 *
 * Focus moves to the message area each time a new failure is shown (design 12.4: it has `tabIndex={-1}`, which lets
 * script focus it without making it a Tab stop), so a screen reader reads it at once (PRD section 18). When the session
 * has ended (a `401` `not-authenticated`), nothing is shown: the sign-in screen is already on its way (architecture 15).
 *
 * Decision #271: when Try again succeeds, the message area and its focused Try again button disappear, and the browser
 * would drop focus to the page itself (`<body>`), so the next Tab would start again from the top. Focus moves instead to
 * the main area ({@link mainAreaId}), the element the skip link moves to, so the next Tab continues in the content.
 */
export function LoadFailure({ read }: LoadFailureProps) {
  const { state, reload } = read;
  const failure = state.kind === 'failed' ? state.failure : null;
  // useRef keeps a value between draws without drawing again when it changes. Here, two of them: the message area's
  // element on the page (React fills `.current` once it is drawn), and whether a Try again was running at the last draw.
  const messageArea = useRef<HTMLDivElement>(null);
  const wasRetrying = useRef(false);

  // Design 12.4: each failure is a new object, so a second failure after Try again moves focus again, while a redraw of
  // the same failure does not.
  useEffect(() => {
    if (failure !== null) {
      messageArea.current?.focus();
    }
  }, [failure]);

  // Decision #271: after a Try again that succeeded, give focus to the main area, but only if focus was lost with the
  // message area (the user may have moved it elsewhere meanwhile, which is kept).
  useEffect(() => {
    if (state.kind === 'failed') {
      wasRetrying.current = state.retrying;
      return;
    }
    if (wasRetrying.current) {
      wasRetrying.current = false;
      if (document.activeElement === null || document.activeElement === document.body) {
        document.getElementById(mainAreaId)?.focus();
      }
    }
  }, [state]);

  if (state.kind !== 'failed' || failure === null) {
    return null;
  }
  const text = failureText(failure);
  if (text === null) {
    return null;
  }
  return (
    <div className="msg msg--error" tabIndex={-1} ref={messageArea}>
      <span className="msg__icon" aria-hidden="true">
        !
      </span>
      <div className="msg__body">
        {/* F-1: a refusal's detail is API text; the other sentences are the design's own (design 18.1). */}
        <p>{failure.kind === 'refused' ? <SafeText text={text} /> : text}</p>
      </div>
      <BusyButton busy={state.retrying} onClick={reload}>
        {tryAgainText}
      </BusyButton>
    </div>
  );
}

/** The props of {@link RefreshButton}. */
export interface RefreshButtonProps {
  readonly read: ApiRead<unknown>;
}

/**
 * F-14, design 12.6: "Refresh" reloads the screen's data, keeping the filters and the page. While it runs, the rows
 * stay on screen and this button shows the busy spinner; pressing it again meanwhile does nothing (one request).
 */
export function RefreshButton({ read }: RefreshButtonProps) {
  return (
    <BusyButton busy={isReloading(read.state)} onClick={read.reload}>
      {refreshText}
    </BusyButton>
  );
}

/**
 * A secondary button with the busy state of design 12.4 and 17.5: while busy it is `aria-disabled` (not `disabled`,
 * so it keeps focus and is still read out) and shows the 16 px spinner before its unchanged label, so it keeps its
 * size. Presses while busy are ignored (the read hook ignores them too).
 */
function BusyButton({ busy, onClick, children }: { readonly busy: boolean; readonly onClick: () => void; readonly children: string }) {
  return (
    <button
      className="btn btn--secondary"
      type="button"
      aria-disabled={busy ? true : undefined}
      onClick={() => {
        if (!busy) {
          onClick();
        }
      }}
    >
      {busy ? <span className="spin" aria-hidden="true"></span> : null}
      {children}
    </button>
  );
}
