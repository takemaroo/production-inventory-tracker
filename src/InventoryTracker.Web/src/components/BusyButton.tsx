/**
 * The button with the busy state of F-3 (design 12.4 and 17.5), shared by every form, Refresh and Try again.
 */
import type { MouseEvent, ReactNode } from 'react';

/** Design 17.5: the three button looks. Primary is the one main action of a view; danger only confirms in a dialog. */
export type ButtonVariant = 'primary' | 'secondary' | 'danger';

/** The props of {@link BusyButton}. */
export interface BusyButtonProps {
  /** True while the request this button sent is running. */
  readonly busy: boolean;
  /** Design 17.5; `secondary` unless given. */
  readonly variant?: ButtonVariant;
  /**
   * `submit` for a form's send button: pressing it, or Enter in a field, sends the form, whose `useSubmit` hook makes
   * one request of it (F-3). `button` (the default) for a button that acts on its own through `onClick`.
   */
  readonly type?: 'submit' | 'button';
  /** What a press does when not busy (for `type="button"`; a submit button usually needs none). */
  readonly onClick?: () => void;
  /** The label, a verb and an object (design 18.2). It never changes while busy. */
  readonly children: ReactNode;
}

/**
 * F-3, design 12.4 and 17.5: while `busy`, the button
 *
 * - has `aria-disabled="true"`: assistive technology says "unavailable", but unlike the `disabled` attribute the
 *   button keeps keyboard focus and stays in the Tab order, so focus is not thrown back to the top of the page while
 *   the request runs, and a screen reader can still find it;
 * - shows the 16 px spinner (the stylesheet's `spin`) before its label, which does not change, so the button keeps its
 *   size and nothing on the page moves;
 * - ignores presses: a click, or the click the browser makes on a form's submit button when Enter is pressed in a
 *   field, is cancelled with `preventDefault`, so it neither runs `onClick` nor sends the form again.
 *
 * The real guard against a second request is the sender's own (`useSubmit` and `useApiRead` keep a "running" flag that
 * changes at once). `busy` only shows at the next draw, so this check is a second lock, not the only one.
 *
 * There is no greyed-out disabled state (design 17.5): a control that cannot be used is not shown at all (F-11).
 */
export function BusyButton({ busy, variant = 'secondary', type = 'button', onClick, children }: BusyButtonProps) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (busy) {
      // A cancelled click on a submit button does not submit its form.
      event.preventDefault();
      return;
    }
    onClick?.();
  }

  return (
    <button className={`btn btn--${variant}`} type={type} aria-disabled={busy ? true : undefined} onClick={handleClick}>
      {/* aria-hidden: the spinner is decoration; aria-disabled already says the button is busy. */}
      {busy ? <span className="spin" aria-hidden="true"></span> : null}
      {children}
    </button>
  );
}
