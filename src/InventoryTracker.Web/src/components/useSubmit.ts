/**
 * One click, one request (F-3; design 12.4; architecture 16: "the busy state of F-3 lives in one shared useSubmit
 * hook").
 *
 * **Why one click must send only one request.** A request that changes data is not safe to repeat: two "Record
 * receipt" requests record the stock twice, and the API cannot tell a second press from a real second receipt. A
 * person double-clicks out of habit, presses Enter twice, or presses again because the answer is slow. So from the
 * moment a change is sent until its answer arrives, the form ignores every further submit, Enter or click (F-3), and
 * its button shows that it is busy. Nothing is ever sent again by itself either (F-2, src/api/http.ts).
 */
import { useRef, useState, type FormEvent } from 'react';

/**
 * How a sent request ended, from the form's side:
 *
 * - `done`: the answer has been shown (a refusal, or a success that stays on this screen); the form can be sent again.
 * - `leaving`: the form is being replaced (a success that opens the record, or a changed password that ends the
 *   session), so it stays busy until it is gone. A press in that moment must not send the change a second time.
 */
export type SubmitOutcome = 'done' | 'leaving';

/**
 * What a form does when it is sent. It first runs the front end's own checks (row 70) and shows any failure; then it
 * returns nothing, and no request is sent, so the form never turns busy. Otherwise it returns the promise of its
 * request and the handling of the answer, which ends in a {@link SubmitOutcome}.
 */
export type SubmitAction = () => Promise<SubmitOutcome> | null;

/** What {@link useSubmit} gives a form. */
export interface SubmitControl {
  /** F-3: true from the moment a request is sent until its answer has been handled. Give it to the `BusyButton`. */
  readonly busy: boolean;
  /** The form's `onSubmit` handler: `<form noValidate onSubmit={submit.onSubmit}>`. */
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** The same, for a button that sends without a form (a dialog's confirm button, T-046). */
  readonly run: () => void;
}

/**
 * F-3: wraps a form's send action so that one click or one Enter sends one request.
 *
 * A **hook** is a function whose name starts with "use" and that calls React's own hooks (`useState`, `useRef`). React
 * keeps its values for the component that calls it, between draws, as long as that component is on the page.
 *
 * Use it with a form. **Form submit:** a `<form>` fires one "submit" event when its submit button is pressed or Enter
 * is pressed in one of its fields, so handling that one event covers the mouse, the keyboard and touch alike. The
 * browser would then load a new page; `preventDefault()` stops that, and the action sends the request from script.
 *
 * ```tsx
 * const submit = useSubmit(() => { ...checks...; return sendAndShowTheAnswer(); });
 * <form noValidate onSubmit={submit.onSubmit}> ... <BusyButton busy={submit.busy} type="submit" variant="primary">
 * ```
 *
 * The guard is a ref, not only state, because a state change shows only at the next draw: two clicks or two Enter
 * presses in the same moment would both still see "not busy" in the state. The ref changes at once, and JavaScript runs
 * one event at a time, so the second submit always sees the first.
 */
export function useSubmit(action: SubmitAction): SubmitControl {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  // A new function on every draw, so it always calls the action of the latest draw, which sees the latest input.
  function run() {
    // F-3: a request is running; this press is ignored.
    if (running.current) {
      return;
    }
    const sending = action();
    if (sending === null) {
      // A front-end check failed: nothing was sent, so the form never turns busy.
      return;
    }
    running.current = true;
    setBusy(true);
    sending.then(
      (outcome) => {
        if (outcome === 'done') {
          running.current = false;
          setBusy(false);
        }
        // 'leaving': stays busy until the screen is replaced, so nothing can be sent twice in that moment.
      },
      (error: unknown) => {
        // Only a programming mistake gets here: apiRequest never throws for anything the API or the network does.
        // The form is usable again, and the error is passed on (rethrown) so it is not silently lost.
        running.current = false;
        setBusy(false);
        throw error;
      },
    );
  }

  return {
    busy,
    onSubmit: (event) => {
      event.preventDefault();
      run();
    },
    run,
  };
}
