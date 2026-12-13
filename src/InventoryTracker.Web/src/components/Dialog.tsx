/**
 * The confirmation dialog of F-5 (design 12.5, 17.5, 18.6, 19, 20.5) and its compact variant, the idle warning
 * (design 12.3). Every action in the F-5 list opens one before anything is sent; only its confirm button sends.
 *
 * **`<dialog>` and `showModal()`.** HTML has an element for this: `<dialog>`. Calling its `showModal()` method opens
 * it as a *modal* dialog, and the browser then does three things a hand-made overlay would have to imitate:
 *
 * - **The top layer.** The dialog is drawn in the browser's "top layer", a layer above the whole page that no
 *   `z-index` can reach. Each dialog opened later sits above the ones before it, so the idle warning (opened last)
 *   is always above a confirmation dialog or the menu panel (decision #217), with no stacking rules to keep in step.
 *   Its `::backdrop` (a pseudo-element the stylesheet colours, design 17.5's dark ground) covers the page behind it.
 * - **The page behind is inert.** Everything outside the top dialog behaves as if it had the `inert` attribute (the
 *   one src/app/Frame.tsx sets on the page behind the menu panel): it cannot be clicked, focused or found by a screen
 *   reader. So nothing behind a dialog can be used by mistake, and nothing behind it changes either: a form keeps what
 *   was typed. One consequence: a dialog must never sit inside an element that itself has `inert`, or it is inert too.
 * - **Escape.** Pressing Escape asks the dialog to close (a "cancel"). This component takes that over (see
 *   `handleKeyDown`), so Escape is held while a request runs (design 12.4) and the screen's state decides what is open.
 *
 * **Open while drawn.** A screen draws `<Dialog>` only while the dialog is open (`{open ? <Dialog ... /> : null}`):
 * drawing it calls `showModal()`, and removing it closes it. The {@link useDialog} hook below holds that "open" state
 * and the dialog's messages for the screen.
 */
import {
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { BusyButton } from './BusyButton';
import type { FormProblem } from './formChecks';
import { mainAreaId } from './LoadState';
import { MessageArea } from './MessageArea';

/** Design 18.6: the other button of every dialog. */
export const goBackText = 'Go back';

// Design 12.5: the first field in the body gets focus when the dialog opens.
const fieldSelector = 'input:not([type="hidden"]), select, textarea';
// What Tab can reach inside a dialog: its fields, buttons and links, and a table's scrolling frame, which has
// tabindex="0" so the keyboard can scroll it (design 19; DataTable, LineTable). Without the frame here, a dialog whose
// body holds a long table but no field (Send materials' quantities, T-053 review) let Tab and Shift+Tab cycle only Go
// back and the confirm button, so the table could not be scrolled from the keyboard. Elements with tabindex="-1" (the
// message area) stay out: script may focus them, Tab never does.
const tabbableSelector = `${fieldSelector}, button, a[href], [tabindex="0"]`;

/** The props of {@link Dialog}. */
export interface DialogProps {
  /** Design 12.5, 18.6: the action and the record as a question, for example "Delete unit Bag (#3)?". */
  readonly title: ReactNode;
  /**
   * Design 12.5, 18.6: what happens and whether it can be undone, the body's first paragraph. The dialog is described
   * by it (`aria-describedby`), so a screen reader reads it with the title when the dialog opens.
   */
  readonly description: ReactNode;
  /** Any fields or table the action needs (a reason, a note, the lines), under the description. */
  readonly children?: ReactNode;
  /** Design 18.6: the confirm button's label, the action, for example "Delete unit". */
  readonly confirmLabel: string;
  /** F-5: the confirm button, the only control that sends. Usually `useSubmit(...).run`. */
  readonly onConfirm: () => void;
  /**
   * F-5: "Go back", Escape, or the browser's own request to close. None of them sends anything. Not called while
   * `busy`. The compact variant has no Go back button, so only Escape calls it there.
   */
  readonly onGoBack: () => void;
  /** F-3, design 12.4: true while the confirmed request runs; both buttons and Escape are then held. */
  readonly busy?: boolean;
  /** Design 12.5, 17.5: a red confirm button, for actions that cancel, reject, delete or deactivate. */
  readonly destructive?: boolean;
  /** Design 12.4, 12.5: a failed check or a refusal, shown at the top of the body; the dialog stays open. */
  readonly problem?: FormProblem | null;
  /**
   * Design 12.3, 17.5: the compact variant, the idle warning only. 420 px, `role="alertdialog"`, one primary button
   * and no "Go back", focus on that button, and a centred box rather than a full screen on a phone.
   */
  readonly compact?: boolean;
}

/**
 * F-5, design 12.5: a modal dialog with a title, a body and a footer with "Go back" then the confirm button.
 *
 * Focus (design 12.5, 19):
 * - when it opens, focus moves to the first field of the body, or to "Go back" when there is none, so a stray Enter
 *   never confirms. The compact variant's only button is safe to press, so focus goes there (design 12.3);
 * - Tab and Shift+Tab stay inside the dialog (from the last control Tab goes back to the first, and the other way);
 * - when it closes, focus returns to the element that had it before it opened (the button that opened it), or to the
 *   main area if that element is gone, unless something else has taken focus meanwhile (a message area showing a new
 *   problem, design 12.4).
 */
export function Dialog({
  title,
  description,
  children,
  confirmLabel,
  onConfirm,
  onGoBack,
  busy = false,
  destructive = false,
  problem = null,
  compact = false,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Who had focus before the dialog opened, to give it back on closing (design 12.5: the button that opened the
  // dialog; design 12.3: whatever had focus before the warning appeared). Undefined until the dialog first opens.
  const opener = useRef<Element | null | undefined>(undefined);
  // useId gives ids unique on the page, so two dialogs (a confirmation under the idle warning) never share one.
  const titleId = useId();
  const descriptionId = useId();

  // Open the dialog as soon as it is on the page, and close it when it leaves. A layout effect runs in the same step
  // as React's change to the page, before the browser draws anything, so the dialog never shows for a moment as a
  // plain box in the page before it is in the top layer (decision #286 explains layout effects).
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return undefined;
    }
    // Only the first time: React's StrictMode runs this effect twice while developing (on, off, on again), and the
    // second time focus is already inside the dialog.
    if (opener.current === undefined) {
      opener.current = document.activeElement;
    }
    const focusBefore = opener.current;
    if (!element.open) {
      element.showModal();
    }
    initialFocus(element)?.focus();

    return () => {
      if (element.open) {
        element.close();
      }
      // queueMicrotask runs the function once the current piece of work is finished: here, once React has completed
      // this whole change to the page. By then a screen that changed in the same step (an action button removed after
      // a success) is final, so "is the opener still there?" has its true answer.
      queueMicrotask(() => returnFocus(focusBefore));
    };
  }, []);

  // F-5: "Go back", Escape and the browser's close request all end here. Design 12.4: each is held while the request
  // runs, so the dialog never closes on a request still running.
  function goBack() {
    if (!busy) {
      onGoBack();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    // A key a part inside the dialog has already handled (a picker closing its list) is left alone.
    if (event.defaultPrevented) {
      return;
    }
    if (event.key === 'Escape') {
      // preventDefault stops the browser from closing the dialog by itself, and tells the menu's own Escape handler
      // (src/app/Menu.tsx), which listens on the whole document, that this key was already handled, so the menu
      // panel behind stays as it was.
      event.preventDefault();
      goBack();
    } else if (event.key === 'Tab') {
      keepTabInside(event);
    }
  }

  // The browser's own request to close (a "cancel" event), for any way other than the Escape key handled above. The
  // screen's state decides what is open, so the browser is never left to close the dialog by itself.
  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    goBack();
  }

  return (
    <dialog
      className={compact ? 'dialog dialog--compact' : 'dialog'}
      ref={dialog}
      // Design 12.3, 19: the idle warning is an alertdialog, an urgent dialog the user must answer; a screen reader
      // announces it as an alert. Every other dialog keeps the element's own role, "dialog".
      role={compact ? 'alertdialog' : undefined}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onKeyDown={handleKeyDown}
      onCancel={handleCancel}
    >
      <div className="dialog__head">
        <h2 className="dialog__title" id={titleId}>
          {title}
        </h2>
      </div>
      <div className="dialog__body">
        {/* Design 12.4: in a dialog the message area is at the top of the body. */}
        <MessageArea problem={problem} />
        <p id={descriptionId}>{description}</p>
        {children}
      </div>
      <div className="dialog__foot">
        {compact ? null : (
          // A plain button rather than BusyButton: it is held while busy (aria-disabled), but the spinner belongs to
          // the confirm button, whose request is running.
          <button
            className="btn btn--secondary"
            type="button"
            aria-disabled={busy ? true : undefined}
            onClick={goBack}
          >
            {goBackText}
          </button>
        )}
        <BusyButton busy={busy} variant={destructive ? 'danger' : 'primary'} onClick={onConfirm}>
          {confirmLabel}
        </BusyButton>
      </div>
    </dialog>
  );
}

/** Design 12.5: the first field of the body, or else the first button of the footer ("Go back", or the compact one). */
function initialFocus(element: HTMLDialogElement): HTMLElement | null {
  return (
    element.querySelector<HTMLElement>(`.dialog__body :is(${fieldSelector})`) ??
    element.querySelector<HTMLElement>('.dialog__foot button')
  );
}

/** Design 19: Tab and Shift+Tab go round the dialog's own controls and never leave it. */
function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(tabbableSelector));
  const first = controls[0];
  const last = controls.at(-1);
  if (first === undefined || last === undefined) {
    return;
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * Design 12.3, 12.5: gives focus back after a dialog closed. A focused element that is removed from the page leaves
 * focus on `<body>`; only then is focus given back, so a message area that took focus for a new problem keeps it.
 * The opener gets it if it is still on the page, otherwise the main area (the skip link's target), so the next Tab
 * continues in the content.
 */
function returnFocus(opener: Element | null) {
  const current = document.activeElement;
  if (current !== null && current !== document.body && current.isConnected) {
    return;
  }
  if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) {
    opener.focus();
  } else {
    document.getElementById(mainAreaId)?.focus();
  }
}

/** What {@link useDialog} gives a screen. */
export interface DialogControl {
  /** Whether the dialog is open; draw `<Dialog>` only while it is. */
  readonly isOpen: boolean;
  /** What the dialog shows at the top of its body: give it to `<Dialog problem>`. */
  readonly problem: FormProblem | null;
  /**
   * Design 12.5: a failure the dialog showed when it was closed, copied here so it is not lost. Give it to the
   * screen's own `<MessageArea>`. Cleared when the dialog opens again.
   */
  readonly screenProblem: FormProblem | null;
  /** Opens the dialog, empty of messages (the action button's `onClick`). */
  readonly open: () => void;
  /** Design 12.5: a failed check in the dialog ("Reason is required."). Nothing was sent, so it is not copied. */
  readonly showCheck: (problem: FormProblem | null) => void;
  /** Design 12.5: the request failed (a refusal, or no answer). It stays in the dialog and is copied on closing. */
  readonly showFailure: (problem: FormProblem | null) => void;
  /** "Go back" and Escape: `<Dialog onGoBack>`. Closes, copying a failure shown in the dialog to the screen. */
  readonly goBack: () => void;
  /** Closes after a success, copying nothing. */
  readonly close: () => void;
}

/**
 * F-5, design 12.5: the state of one confirmation dialog on a screen. With `useSubmit` (./useSubmit.ts) for the
 * request:
 *
 * ```tsx
 * const cancel = useDialog();
 * const submit = useSubmit(() => { ...checks: cancel.showCheck(problem); return null...; return send(); });
 * // in send(): on success cancel.close() (or navigate), on failure cancel.showFailure(failureProblem(...))
 * <MessageArea problem={cancel.screenProblem} />
 * <button className="btn btn--danger" type="button" onClick={cancel.open}>Cancel order</button>
 * {cancel.isOpen ? (
 *   <Dialog title=... description=... confirmLabel="Cancel order" destructive busy={submit.busy}
 *     problem={cancel.problem} onConfirm={submit.run} onGoBack={cancel.goBack}>...reason field...</Dialog>
 * ) : null}
 * ```
 */
export function useDialog(): DialogControl {
  const [isOpen, setIsOpen] = useState(false);
  const [problem, setProblem] = useState<FormProblem | null>(null);
  // Whether `problem` came from the API (copied on closing) or from a check (not copied).
  const [fromRequest, setFromRequest] = useState(false);
  const [screenProblem, setScreenProblem] = useState<FormProblem | null>(null);

  function show(next: FormProblem | null, isFailure: boolean) {
    setProblem(next);
    setFromRequest(isFailure && next !== null);
  }

  return {
    isOpen,
    problem,
    screenProblem,
    open: () => {
      show(null, false);
      setScreenProblem(null);
      setIsOpen(true);
    },
    showCheck: (next) => show(next, false),
    showFailure: (next) => show(next, true),
    goBack: () => {
      // Design 12.5: "When the user then closes it, the same message is copied to the screen's message area."
      if (fromRequest) {
        setScreenProblem(problem);
      }
      show(null, false);
      setIsOpen(false);
    },
    close: () => {
      show(null, false);
      setIsOpen(false);
    },
  };
}
