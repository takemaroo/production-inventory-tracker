/**
 * The message area at the top of a form or screen (design 12.4 and 17.5; PRD F-1, F-2, section 18 "messages
 * announced"): the error box for a failed check or a refusal, and the info box for a message the screen opens with.
 * The green confirmation banner is in ./Banner.tsx.
 */
import { useEffect, useRef } from 'react';
import { nothingChangedText } from '../api/http';
import type { FormProblem } from './formChecks';
import { SafeText } from './SafeText';

/** The props of {@link MessageArea}. */
export interface MessageAreaProps {
  /** What to show, from `checksProblem` or `failureProblem` (./formChecks.ts); null shows nothing. */
  readonly problem: FormProblem | null;
}

/**
 * Design 12.4, 17.5: the error box (red tint, red left edge, the "!" disc) under the title, or nothing when there is
 * no problem. For a refused change it starts with the bold line "Nothing was changed.", then the API's `detail` word
 * for word (F-1); for the front end's own checks it lists each message, without that line.
 *
 * **Focus moves to it** each time a new problem is shown (design 12.4, 19). It has `tabIndex={-1}`: script may focus
 * it, but it is not a Tab stop of its own. A screen reader reads an element when it gets focus, so the message is
 * heard at once, and the next Tab continues to the form's first field below it. An error area takes focus rather than
 * being a live region (`role="status"`, see ./Banner.tsx) on purpose: the user has to act on it before going on.
 * Each problem is a new object, so the same message twice (the same mistake made again) moves focus again, while a
 * redraw of the same problem (a key typed in a field) does not take focus out of the field.
 *
 * Draw it in the screen from the first draw on, under the title, so its place in the keyboard order is design 19's.
 */
export function MessageArea({ problem }: MessageAreaProps) {
  // useRef keeps the box's element on the page; React fills `.current` once it is drawn.
  const area = useRef<HTMLDivElement>(null);

  // useEffect runs after React has put the change on the page, so the box exists when it is focused. The list at the
  // end, [problem], means: run again only when the problem is a different object.
  useEffect(() => {
    if (problem !== null) {
      area.current?.focus();
    }
  }, [problem]);

  if (problem === null) {
    return null;
  }
  return (
    <div className="msg msg--error" tabIndex={-1} ref={area}>
      <span className="msg__icon" aria-hidden="true">
        !
      </span>
      <div className="msg__body">
        {problem.nothingChanged ? <p className="msg__lead">{nothingChangedText}</p> : null}
        {/* A list in JSX needs a key per item; the messages are fixed while this problem shows, so the position
            does. */}
        {problem.messages.map((message, index) => (
          <p key={index}>
            <SafeText text={message} />
          </p>
        ))}
      </div>
    </div>
  );
}

/** The props of {@link InfoMessage}. */
export interface InfoMessageProps {
  /** The design's own sentence (design 18.1), for example "Password changed. Sign in with your new password." */
  readonly text: string;
}

/**
 * Design 16.1, 17.5: the info box (blue tint, the "i" disc), for example the sign-in screen's arrival message. It has
 * `role="status"`, a polite live region: a screen reader reads it when the page is quiet, without moving focus (design
 * 19). It is not an error, so it does not take focus.
 */
export function InfoMessage({ text }: InfoMessageProps) {
  return (
    <div className="msg msg--info" role="status" tabIndex={-1}>
      <span className="msg__icon" aria-hidden="true">
        i
      </span>
      <div className="msg__body">
        <p>{text}</p>
      </div>
    </div>
  );
}
