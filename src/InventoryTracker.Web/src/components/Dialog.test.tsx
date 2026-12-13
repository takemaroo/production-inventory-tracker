import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { noAnswerText, nothingChangedText, type ApiResult } from '../api/http';
import { Dialog, goBackText, useDialog } from './Dialog';
import { topLayer, standInForModalDialogs } from './dialogTestSupport';
import { Field } from './Field';
import { checkRequired, checksProblem, failureProblem } from './formChecks';
import { MessageArea } from './MessageArea';
import { useSubmit } from './useSubmit';

// Component tests of the shared Dialog (T-046; F-5; design 12.4, 12.5, 19). No screen opens a dialog yet (the screen
// tasks from T-048 on do), so the tests draw a sample screen built from the toolkit, the way those screens will:
// useDialog for the state, useSubmit for the one request, and a stand-in request function instead of the API.
// jsdom has no showModal(); dialogTestSupport.ts gives it a stand-in. The top layer and the inert page are checked in
// Edge (e2e/idle.spec.ts).
standInForModalDialogs();
afterEach(cleanup);

const reasonRequired = 'Reason is required.';

/** What the sample screen's request answers. */
type Send = (reason: string) => Promise<ApiResult<undefined>>;

/**
 * A screen with one F-5 action, "Cancel order", whose dialog asks for a reason (design 18.6), drawn in a main area
 * like the frame's (`<main id="main" tabIndex={-1}>`). `showOpener` false removes the button, as a screen does when
 * the record's status changes.
 */
function SampleScreen({ send, showOpener = true }: { readonly send: Send; readonly showOpener?: boolean }) {
  const cancel = useDialog();
  const [reason, setReason] = useState('');
  const submit = useSubmit(() => {
    // Design 12.5: a blank required reason shows "Reason is required." and sends nothing.
    const failedCheck = checksProblem([checkRequired('reason', reason, reasonRequired)]);
    if (failedCheck !== null) {
      cancel.showCheck(failedCheck);
      return null;
    }
    return send(reason).then((result) => {
      if (result.ok) {
        cancel.close();
      } else {
        cancel.showFailure(failureProblem(result.failure, ['reason']));
      }
      return 'done' as const;
    });
  });

  return (
    <main id="main" tabIndex={-1}>
      <h1>Order #12</h1>
      <MessageArea problem={cancel.screenProblem} />
      {showOpener ? (
        <button className="btn btn--danger" type="button" onClick={cancel.open}>
          Cancel order
        </button>
      ) : null}
      {cancel.isOpen ? (
        <Dialog
          title="Cancel order #12 for 500 kg of Cheese?"
          description="This cannot be undone."
          confirmLabel="Cancel order"
          destructive
          busy={submit.busy}
          problem={cancel.problem}
          onConfirm={submit.run}
          onGoBack={cancel.goBack}
        >
          <Field
            id="reason"
            label="Reason"
            value={reason}
            onChange={setReason}
            errors={cancel.problem?.fields.reason}
          />
        </Dialog>
      ) : null}
    </main>
  );
}

/** Draws the sample screen (StrictMode, as src/main.tsx) and returns what the tests use. */
function openSample(send: Send) {
  const view = render(
    <StrictMode>
      <SampleScreen send={send} />
    </StrictMode>,
  );
  return { view, user: userEvent.setup() };
}

function opener(): HTMLElement {
  return screen.getByRole('button', { name: 'Cancel order' });
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: 'Cancel order #12 for 500 kg of Cheese?' });
}

function inDialog() {
  return within(dialog());
}

/** Lets the dialog's focus return (it waits for React to finish the change, in a microtask) and any effect run. */
async function settle(): Promise<void> {
  await act(async () => {});
}

/** A promise the test resolves by hand, for a request that is still running. */
function pending<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const refusal: ApiResult<undefined> = {
  ok: false,
  failure: {
    kind: 'refused',
    status: 409,
    code: 'invalid-status',
    detail: 'Order #12 is Completed.',
    errors: undefined,
  },
};

describe('F-5: only the confirm button sends', () => {
  // F-5: "Only the dialog's confirm control sends the request." Opening the dialog sends nothing.
  it('sends one request when Cancel order is confirmed, and none when the dialog opens', async () => {
    const send = vi.fn<Send>().mockResolvedValue({ ok: true, status: 200, data: undefined });
    const { user } = openSample(send);

    await user.click(opener());
    expect(send).not.toHaveBeenCalled();
    await user.type(inDialog().getByLabelText('Reason'), 'Wrong item');
    await user.click(inDialog().getByRole('button', { name: 'Cancel order' }));

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('Wrong item');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // F-5: "its cancel control [...] sends nothing."
  it('sends nothing on Go back', async () => {
    const send = vi.fn<Send>();
    const { user } = openSample(send);

    await user.click(opener());
    await user.type(inDialog().getByLabelText('Reason'), 'Wrong item');
    await user.click(inDialog().getByRole('button', { name: goBackText }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  // F-5: "the Escape key [...] sends nothing."
  it('sends nothing on Escape', async () => {
    const send = vi.fn<Send>();
    const { user } = openSample(send);

    await user.click(opener());
    await user.type(inDialog().getByLabelText('Reason'), 'Wrong item');
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  // F-5: "closing the dialog sends nothing": the browser's own request to close (a "cancel" event, as Android's back
  // gesture sends) closes it through the screen and sends nothing.
  it("sends nothing when the browser asks to close it, and doesn't let the browser close it alone", async () => {
    const send = vi.fn<Send>();
    const { user } = openSample(send);
    await user.click(opener());
    const request = new Event('cancel', { cancelable: true });

    act(() => {
      dialog().dispatchEvent(request);
    });

    expect(request.defaultPrevented).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  // Design 12.5, 18.3: a blank required reason shows "Reason is required." under the field and in the dialog's message
  // area, and sends nothing. It is a check, not a refusal: closing the dialog does not copy it to the screen.
  it('checks a blank reason in the dialog, sends nothing, and does not copy the check to the screen', async () => {
    const send = vi.fn<Send>();
    const { view, user } = openSample(send);

    await user.click(opener());
    await user.click(inDialog().getByRole('button', { name: 'Cancel order' }));

    expect(send).not.toHaveBeenCalled();
    expect(dialog().querySelector('.msg--error')?.textContent).toContain(reasonRequired);
    expect(dialog().querySelector('#reason-error')?.textContent).toBe(reasonRequired);
    await user.click(inDialog().getByRole('button', { name: goBackText }));
    expect(view.container.querySelector('.msg--error')).toBeNull();
  });
});

describe('F-3, design 12.4: the busy hold', () => {
  // Design 12.4: "In a dialog the Go back button and the Escape key are also held while the request runs, so a dialog
  // never closes on a request that is still running." F-3: a second press sends nothing.
  it('holds Go back, Escape and the confirm button while the request runs', async () => {
    const answer = pending<ApiResult<undefined>>();
    const send = vi.fn<Send>().mockReturnValue(answer.promise);
    const { user } = openSample(send);
    await user.click(opener());
    await user.type(inDialog().getByLabelText('Reason'), 'Wrong item');
    const confirm = inDialog().getByRole('button', { name: 'Cancel order' });
    const goBack = inDialog().getByRole('button', { name: goBackText });

    await user.click(confirm);
    await user.click(goBack);
    await user.keyboard('{Escape}');
    await user.click(confirm);

    expect(dialog()).toBeTruthy();
    expect(send).toHaveBeenCalledTimes(1);
    // Design 17.5: "busy (both buttons held)"; the spinner is on the confirm button only.
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    expect(goBack.getAttribute('aria-disabled')).toBe('true');
    expect(confirm.querySelector('.spin')).not.toBeNull();
    expect(goBack.querySelector('.spin')).toBeNull();

    await act(async () => {
      answer.resolve({ ok: true, status: 200, data: undefined });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // Design 12.5: "A refusal is shown inside the dialog, which stays open with what was typed. When the user then closes
  // it, the same message is copied to the screen's message area, so it is not lost." F-1: word for word, after
  // "Nothing was changed.".
  it('shows a refusal inside the dialog, keeps the input, and copies the refusal to the screen on Go back', async () => {
    const send = vi.fn<Send>().mockResolvedValue(refusal);
    const { view, user } = openSample(send);
    await user.click(opener());
    await user.type(inDialog().getByLabelText('Reason'), 'Wrong item');

    await user.click(inDialog().getByRole('button', { name: 'Cancel order' }));

    const inside = dialog().querySelector('.msg--error');
    expect(inside?.textContent).toBe(`!${nothingChangedText}Order #12 is Completed.`);
    expect(document.activeElement).toBe(inside);
    expect((inDialog().getByLabelText('Reason') as HTMLInputElement).value).toBe('Wrong item');
    expect(inDialog().getByRole('button', { name: goBackText }).getAttribute('aria-disabled')).toBeNull();

    await user.click(inDialog().getByRole('button', { name: goBackText }));
    await settle();

    expect(screen.queryByRole('dialog')).toBeNull();
    const copied = view.container.querySelector('main > .msg--error');
    expect(copied?.textContent).toBe(`!${nothingChangedText}Order #12 is Completed.`);
    // Design 12.4: a message area showing a new problem takes focus, so the copied refusal is read out again.
    expect(document.activeElement).toBe(copied);
  });

  // F-2, design 12.5: no answer is copied too (the change may or may not have been made), and opening the dialog
  // again clears the copy from the screen.
  it('copies "no answer" on Escape, and clears the copy when the dialog opens again', async () => {
    const send = vi.fn<Send>().mockResolvedValue({ ok: false, failure: { kind: 'no-answer' } });
    const { view, user } = openSample(send);
    await user.click(opener());
    await user.type(inDialog().getByLabelText('Reason'), 'Wrong item');
    await user.click(inDialog().getByRole('button', { name: 'Cancel order' }));

    await user.keyboard('{Escape}');
    await settle();
    expect(view.container.querySelector('main > .msg--error')?.textContent).toBe(`!${noAnswerText}`);

    await user.click(opener());
    expect(view.container.querySelector('main > .msg--error')).toBeNull();
    expect(dialog().querySelector('.msg--error')).toBeNull();
  });
});

describe('design 12.5 and 19: focus', () => {
  // Design 12.5: "Focus moves to the first field".
  it('moves focus to the first field when the dialog opens', async () => {
    const { user } = openSample(vi.fn<Send>());

    await user.click(opener());

    expect(document.activeElement).toBe(inDialog().getByLabelText('Reason'));
  });

  // Design 12.5: "[...] or to Go back when there is no field, so a stray Enter never confirms."
  it('moves focus to Go back when the dialog has no field, and Enter there sends nothing', async () => {
    const onConfirm = vi.fn();
    const onGoBack = vi.fn();
    render(
      <Dialog title="Delete unit Bag (#3)?" description="This cannot be undone." confirmLabel="Delete unit" destructive
        onConfirm={onConfirm} onGoBack={onGoBack} />,
    );

    expect(document.activeElement).toBe(screen.getByRole('button', { name: goBackText }));
    await userEvent.setup().keyboard('{Enter}');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onGoBack).toHaveBeenCalledTimes(1);
  });

  // Design 12.5: "Tab stays inside the dialog." Design 19: Shift+Tab too.
  it('keeps Tab and Shift+Tab inside the dialog', async () => {
    const { user } = openSample(vi.fn<Send>());
    await user.click(opener());
    const reason = inDialog().getByLabelText('Reason');
    const confirm = inDialog().getByRole('button', { name: 'Cancel order' });

    await user.tab();
    expect(document.activeElement).toBe(inDialog().getByRole('button', { name: goBackText }));
    await user.tab();
    expect(document.activeElement).toBe(confirm);
    await user.tab();
    expect(document.activeElement).toBe(reason);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(confirm);
  });

  // Design 19: "A scrolling table frame is a focusable region ..., so it can be scrolled by keyboard", also inside a
  // dialog (AC-42.2: Send materials lists every quantity in one, up to 500 lines). With no field, focus starts on Go
  // back (design 12.5); Shift+Tab reaches the frame, and Tab and Shift+Tab still never leave the dialog (T-053 review).
  it('lets Tab and Shift+Tab reach a table frame in the body, and still keeps them inside', async () => {
    render(
      <Dialog title="Send materials for order #12?" description="This cannot be undone." confirmLabel="Send materials"
        onConfirm={() => {}} onGoBack={() => {}}>
        <div role="region" aria-label="Quantities to send" tabIndex={0}>
          <table>
            <tbody>
              <tr>
                <td>Cheese</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Dialog>,
    );
    const frame = screen.getByRole('region', { name: 'Quantities to send' });
    const goBack = screen.getByRole('button', { name: goBackText });
    const confirm = screen.getByRole('button', { name: 'Send materials' });
    const user = userEvent.setup();

    expect(document.activeElement).toBe(goBack);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(frame);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(confirm);
    await user.tab();
    expect(document.activeElement).toBe(frame);
    await user.tab();
    expect(document.activeElement).toBe(goBack);
  });

  // Design 12.5: "When it closes, focus returns to the button that opened it." Each way of closing.
  it.each([
    ['Go back', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(inDialog().getByRole('button', { name: goBackText }));
    }],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.keyboard('{Escape}');
    }],
  ])('returns focus to the opener after %s', async (_name, close) => {
    const { user } = openSample(vi.fn<Send>());
    await user.click(opener());

    await close(user);
    await settle();

    expect(document.activeElement).toBe(opener());
  });

  // Design 12.3 (the same rule for every dialog): "or to the main area if that element is gone".
  it('gives focus to the main area when the opener is gone', async () => {
    const send = vi.fn<Send>();
    const view = render(<SampleScreen send={send} />);
    await userEvent.setup().click(opener());

    view.rerender(<SampleScreen send={send} showOpener={false} />);
    await userEvent.setup().keyboard('{Escape}');
    await settle();

    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});

describe('design 12.5, 17.5, 19: what the dialog is', () => {
  // Architecture 18: a native <dialog> opened with showModal(), so the browser puts it in the top layer and makes the
  // page behind inert; labelled by its title and described by its first line, so both are read when it opens.
  it('is a modal <dialog> named by its title and described by its line', async () => {
    const { user } = openSample(vi.fn<Send>());
    await user.click(opener());

    const element = dialog();
    expect(element.tagName).toBe('DIALOG');
    expect(topLayer).toEqual([element]);
    expect(element.getAttribute('aria-modal')).toBe('true');
    expect(element.getAttribute('role')).toBeNull();
    const description = document.getElementById(element.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toBe('This cannot be undone.');
    expect(element.querySelector('h2')?.textContent).toBe('Cancel order #12 for 500 kg of Cheese?');
  });

  // Design 12.5, 17.5: "Go back" (secondary) first, then the confirm button: red for an action that cancels, rejects,
  // deletes or deactivates, green (primary) otherwise.
  it.each([
    [true, 'btn btn--danger'],
    [false, 'btn btn--primary'],
  ])('destructive=%s gives the confirm button "%s", after a secondary Go back', (destructive, className) => {
    render(
      <Dialog title="Approve complementary order #3 for order #12?" description="This cannot be undone."
        confirmLabel="Approve" destructive={destructive} onConfirm={vi.fn()} onGoBack={vi.fn()} />,
    );

    const buttons = within(screen.getByRole('dialog')).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([goBackText, 'Approve']);
    expect(buttons[0]?.className).toBe('btn btn--secondary');
    expect(buttons[1]?.className).toBe(className);
  });

  // Design 12.3, 17.5, 19: the compact variant is an alertdialog with one primary button and no Go back, which gets
  // focus; Tab and Shift+Tab stay on it.
  it('the compact variant is an alertdialog with one focused primary button that Tab cannot leave', async () => {
    const onConfirm = vi.fn();
    render(
      <Dialog compact title="You'll be signed out in 1 minute." description="One line." confirmLabel="Stay signed in"
        onConfirm={onConfirm} onGoBack={vi.fn()} />,
    );

    const element = screen.getByRole('alertdialog', { name: "You'll be signed out in 1 minute." });
    expect(element.className).toBe('dialog dialog--compact');
    const button = within(element).getByRole('button');
    expect(button.textContent).toBe('Stay signed in');
    expect(button.className).toBe('btn btn--primary');
    expect(document.activeElement).toBe(button);
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(button);
  });

  // Design 13, 19: Escape in a dialog is marked as handled, so the menu's document-wide Escape handler
  // (src/app/Menu.tsx skips handled keys) leaves an open menu panel behind it as it was.
  it('marks Escape as handled for the rest of the page', async () => {
    const seen: boolean[] = [];
    const listener = (event: KeyboardEvent) => seen.push(event.defaultPrevented);
    document.addEventListener('keydown', listener);
    try {
      render(<Dialog title="Delete unit Bag (#3)?" description="This cannot be undone." confirmLabel="Delete unit"
        onConfirm={vi.fn()} onGoBack={vi.fn()} />);

      fireEvent.keyDown(screen.getByRole('button', { name: goBackText }), { key: 'Escape' });

      expect(seen).toEqual([true]);
    } finally {
      document.removeEventListener('keydown', listener);
    }
  });

  // Design 12.4: an Escape a part inside the dialog already handled (a picker closing its list, T-047) does not also
  // close the dialog.
  it('leaves an Escape that a part inside the dialog handled', () => {
    const onGoBack = vi.fn();
    render(
      <Dialog title="Ship sales order #2 for Cafe Sur (#7)?" description="This cannot be undone."
        confirmLabel="Ship sales order" onConfirm={vi.fn()} onGoBack={onGoBack}>
        <input aria-label="Picker" onKeyDown={(event) => event.preventDefault()} />
      </Dialog>,
    );

    fireEvent.keyDown(screen.getByLabelText('Picker'), { key: 'Escape' });

    expect(onGoBack).not.toHaveBeenCalled();
  });
});
