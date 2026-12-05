import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { apiRequest, noAnswerText, type ApiFailure } from '../api/http';
import stylesheet from '../styles/app.css?raw';
import { BannerArea, closeMessageText, handFlashBanner, useBanner } from './Banner';
import { BusyButton } from './BusyButton';
import { Field } from './Field';
import {
  checkDecimal,
  checkRequired,
  checkRequiredPassword,
  checksProblem,
  failureProblem,
  numberFormatText,
  type FormProblem,
} from './formChecks';
import { mainAreaId } from './LoadState';
import { MessageArea } from './MessageArea';
import { useSubmit, type SubmitOutcome } from './useSubmit';

// The form toolkit of T-045 (design 12.4, 12.5; F-1, F-3, F-4, F-7), tested on a small sample form built from the
// shared pieces, the way a screen builds one. Change password (src/screens/auth/ChangePasswordScreen.test.tsx) has no
// number field, so F-7 on screen is proven here; Record a receipt (T-047) is the first real screen with one. The API
// is a stubbed fetch, never a real network.
const fetchStub = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchStub.mockReset();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A JSON answer as the API writes it. */
function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type SampleField = 'note' | 'quantity';

/**
 * A sample form, as a screen task writes one: a text field and a quantity field (F-7), the message area, and a busy
 * send button. It sends `POST /samples` with the note and the quantity as an `ExactDecimal`.
 */
function SampleForm() {
  const [note, setNote] = useState('');
  const [quantity, setQuantity] = useState('');
  const [problem, setProblem] = useState<FormProblem<SampleField> | null>(null);

  const submit = useSubmit(() => {
    const quantityCheck = checkDecimal<SampleField>('quantity', quantity, 'Quantity is required.');
    const failed = checksProblem<SampleField>([
      checkRequired('note', note, 'Note is required.'),
      quantityCheck.ok ? null : quantityCheck.problem,
    ]);
    if (failed !== null || !quantityCheck.ok) {
      setProblem(failed);
      return null;
    }
    return (async (): Promise<SubmitOutcome> => {
      const result = await apiRequest('POST', '/samples', { body: { note, quantity: quantityCheck.value } });
      setProblem(result.ok ? null : failureProblem(result.failure, ['note', 'quantity']));
      return 'done';
    })();
  });

  return (
    <main id={mainAreaId} tabIndex={-1}>
      <h1>Record a sample</h1>
      <MessageArea problem={problem} />
      <form noValidate onSubmit={submit.onSubmit}>
        <Field
          id="note"
          label="Note"
          value={note}
          onChange={setNote}
          hint="Up to 500 characters."
          errors={problem?.fields.note}
        />
        <Field
          id="quantity"
          label="Quantity"
          inputMode="decimal"
          value={quantity}
          onChange={setQuantity}
          errors={problem?.fields.quantity}
        />
        <BusyButton busy={submit.busy} type="submit" variant="primary">
          Record sample
        </BusyButton>
      </form>
    </main>
  );
}

function renderSampleForm() {
  return render(
    <StrictMode>
      <SampleForm />
    </StrictMode>,
  );
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label);
}

function sendButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Record sample' });
}

/** The error message area (design 12.4), found by its class, as the mockups draw it. */
function errorArea(view: { container: HTMLElement }): HTMLElement | null {
  return view.container.querySelector('.msg--error');
}

/** The message area's lines, in order. */
function areaLines(view: { container: HTMLElement }): (string | null)[] {
  return [...(errorArea(view)?.querySelectorAll('p') ?? [])].map((line) => line.textContent);
}

/** The text of the element a field's `aria-describedby` names first (its error, when it has one). */
function describedFirst(input: HTMLElement): string | null | undefined {
  const firstId = input.getAttribute('aria-describedby')?.split(' ')[0] ?? '';
  return document.getElementById(firstId)?.textContent;
}

async function fillAndSend(note: string, quantity: string): Promise<void> {
  const user = userEvent.setup();
  if (note !== '') {
    await user.type(field('Note'), note);
  }
  if (quantity !== '') {
    await user.type(field('Quantity'), quantity);
  }
  await user.click(sendButton());
}

describe('F-7: numbers are checked on screen before sending', () => {
  // F-7, design 12.7 and 18.3: "1,5", "1 000" and "-5" (and the exponent of design 12.7) show "Enter a number such as
  // 995 or 995.5." under the field and in the message area, and nothing is sent.
  it.each(['1,5', '1 000', '-5', '1e3'])('refuses "%s" with the F-7 text and sends nothing', async (typed) => {
    const view = renderSampleForm();

    await fillAndSend('Morning delivery', typed);

    expect(fetchStub).not.toHaveBeenCalled();
    expect(numberFormatText).toBe('Enter a number such as 995 or 995.5.');
    // Design 12.4: a front-end check has no "Nothing was changed." line.
    expect(areaLines(view)).toEqual(['Enter a number such as 995 or 995.5.']);
    expect(field('Quantity').getAttribute('aria-invalid')).toBe('true');
    expect(describedFirst(field('Quantity'))).toBe('Enter a number such as 995 or 995.5.');
    // F-1 spirit for checks (decision #262 a): nothing was sent, so what was typed stays.
    expect(field('Quantity').value).toBe(typed);
    expect(field('Note').value).toBe('Morning delivery');
    // Design 12.4: focus moves to the message area after a failed check.
    await waitFor(() => expect(document.activeElement).toBe(errorArea(view)));
  });

  // F-7, architecture 16: a good value is sent as the typed digits, a bare JSON number with no rounding, after the
  // spaces around it are removed.
  it('sends " 995.5 " as the JSON number 995.5, and 999999999999999.999 as typed', async () => {
    fetchStub.mockResolvedValue(answer(201, {}));
    renderSampleForm();

    await fillAndSend('Morning delivery', ' 995.5 ');
    await waitFor(() => expect(fetchStub).toHaveBeenCalledOnce());
    expect(fetchStub.mock.calls[0]?.[1]?.body).toBe('{"note":"Morning delivery","quantity":995.5}');

    await userEvent.setup().clear(field('Quantity'));
    await userEvent.setup().type(field('Quantity'), '999999999999999.999');
    await userEvent.setup().click(sendButton());
    await waitFor(() => expect(fetchStub).toHaveBeenCalledTimes(2));
    expect(fetchStub.mock.calls[1]?.[1]?.body).toBe('{"note":"Morning delivery","quantity":999999999999999.999}');
  });

  // Design 12.4: an empty required quantity shows the API's required wording, not the F-7 text; every failed check
  // is listed in the form's order, each under its field.
  it('lists every failed check in the order of the form, each under its field', async () => {
    const view = renderSampleForm();

    await userEvent.setup().click(sendButton());

    expect(fetchStub).not.toHaveBeenCalled();
    expect(areaLines(view)).toEqual(['Note is required.', 'Quantity is required.']);
    expect(describedFirst(field('Note'))).toBe('Note is required.');
    expect(describedFirst(field('Quantity'))).toBe('Quantity is required.');
  });
});

describe('F-1: a refusal is shown word for word and the input stays', () => {
  // F-1, design 12.4: "Nothing was changed." in bold, then the detail word for word; each errors key the form knows
  // under its field, a key it does not know in the message area only; input kept; focus on the message area.
  it('shows the refusal, places the field messages, keeps the input and moves focus to the message area', async () => {
    const view = renderSampleForm();
    const detail = 'Quantity can have at most 3 decimal places. Note <b>x</b> & more. Something else is wrong.';
    fetchStub.mockResolvedValueOnce(
      answer(400, {
        status: 400,
        code: 'validation',
        detail,
        errors: {
          quantity: ['Quantity can have at most 3 decimal places.'],
          note: ['Note <b>x</b> & more.'],
          receiptDate: ['Something else is wrong.'],
        },
      }),
    );

    await fillAndSend('Morning delivery', '1.0001');

    await waitFor(() => expect(areaLines(view)).toEqual(['Nothing was changed.', detail]));
    expect(errorArea(view)?.querySelector('p')?.className).toBe('msg__lead');
    // AC-37.1: the API's text is shown as text, never as HTML.
    expect(errorArea(view)?.querySelector('b')).toBeNull();
    expect(describedFirst(field('Quantity'))).toBe('Quantity can have at most 3 decimal places.');
    expect(describedFirst(field('Note'))).toBe('Note <b>x</b> & more.');
    expect(view.container.querySelectorAll('.error')).toHaveLength(2);
    expect(field('Quantity').value).toBe('1.0001');
    expect(field('Note').value).toBe('Morning delivery');
    // The answer arrives from a resolved fetch, so React runs the focus effect in a later task (decision #286).
    await waitFor(() => expect(document.activeElement).toBe(errorArea(view)));
  });

  // F-2, design 12.4: no answer shows the F-2 sentence; whether anything changed is not known, so no "Nothing was
  // changed." line. The input stays and the form can be sent again.
  it('shows the F-2 sentence without "Nothing was changed." when the API does not answer', async () => {
    const view = renderSampleForm();
    fetchStub.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await fillAndSend('Morning delivery', '5');

    await waitFor(() => expect(areaLines(view)).toEqual([noAnswerText]));
    expect(field('Quantity').value).toBe('5');
    expect(sendButton().getAttribute('aria-disabled')).toBeNull();
  });

  // Design 12.4: the same mistake made twice moves focus to the message area again, while typing in a field after it
  // does not pull focus out of the field.
  it('moves focus again for a new problem, but not while the user types', async () => {
    const view = renderSampleForm();
    const user = userEvent.setup();

    await user.click(sendButton());
    await waitFor(() => expect(document.activeElement).toBe(errorArea(view)));
    await user.type(field('Note'), 'a');
    expect(document.activeElement).toBe(field('Note'));

    await user.clear(field('Note'));
    await user.click(sendButton());
    await waitFor(() => expect(document.activeElement).toBe(errorArea(view)));
  });
});

describe('F-3: one click, one request', () => {
  /** Makes the next request wait until the returned function answers it. */
  function holdNextAnswer(): (response: Response) => void {
    let release: (response: Response) => void = () => {};
    fetchStub.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
    );
    return (response) => release(response);
  }

  // F-3, design 12.4: a double click and a double Enter send one request; the button is aria-disabled with the
  // spinner, and its label does not change.
  it('sends one request for a double click and a double Enter, with the busy button', async () => {
    renderSampleForm();
    const release = holdNextAnswer();
    const user = userEvent.setup();
    await user.type(field('Note'), 'Morning delivery');
    await user.type(field('Quantity'), '5');

    await user.dblClick(sendButton());
    await user.type(field('Quantity'), '{Enter}{Enter}');

    expect(fetchStub).toHaveBeenCalledOnce();
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    expect(sendButton().querySelector('.spin')?.getAttribute('aria-hidden')).toBe('true');
    expect(sendButton().textContent).toBe('Record sample');
    // aria-disabled, not disabled: the button keeps focus and stays in the Tab order (design 12.4).
    expect(sendButton().hasAttribute('disabled')).toBe(false);

    release(answer(201, {}));
    await waitFor(() => expect(sendButton().getAttribute('aria-disabled')).toBeNull());
    expect(sendButton().querySelector('.spin')).toBeNull();
  });

  // F-3: two submits in the same moment, before React has drawn the busy state, still send one request: the guard is
  // a ref that changes at once.
  it('sends one request for two submits fired in the same moment', async () => {
    renderSampleForm();
    const release = holdNextAnswer();
    const user = userEvent.setup();
    await user.type(field('Note'), 'Morning delivery');
    await user.type(field('Quantity'), '5');
    const form = sendButton().closest('form');

    act(() => {
      form?.requestSubmit();
      form?.requestSubmit();
    });

    expect(fetchStub).toHaveBeenCalledOnce();
    release(answer(201, {}));
    await waitFor(() => expect(sendButton().getAttribute('aria-disabled')).toBeNull());
  });

  // F-3: "pressing Enter twice sends one request", literally: an idle, filled form, nothing pressed before, then two
  // Enter presses in a field.
  it('sends one request for two Enter presses on an idle form', async () => {
    renderSampleForm();
    const release = holdNextAnswer();
    const user = userEvent.setup();
    await user.type(field('Note'), 'Morning delivery');
    await user.type(field('Quantity'), '5');
    expect(fetchStub).not.toHaveBeenCalled();

    await user.keyboard('{Enter}{Enter}');

    expect(document.activeElement).toBe(field('Quantity'));
    expect(fetchStub).toHaveBeenCalledOnce();
    release(answer(201, {}));
    await waitFor(() => expect(sendButton().getAttribute('aria-disabled')).toBeNull());
    expect(fetchStub).toHaveBeenCalledOnce();
  });

  // F-3: a form that is leaving (a success that opens another screen) stays busy, so a press meanwhile sends nothing.
  it("stays busy after a 'leaving' outcome", async () => {
    const send = vi.fn(() => Promise.resolve<SubmitOutcome>('leaving'));
    const { result } = renderHook(() => useSubmit(send));

    act(() => result.current.run());
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    await act(async () => {});
    act(() => result.current.run());

    expect(result.current.busy).toBe(true);
    expect(send).toHaveBeenCalledOnce();
  });

  // F-3, decision #299 d: if the action's promise fails (only a programming mistake can make it fail: apiRequest never
  // throws), the form is usable again and the error is passed on, not swallowed. The action returns a stand-in
  // "thenable" (an object with a `then` method, which is all `useSubmit` calls) that fails at once, so the rethrown
  // error can be caught here instead of becoming an unhandled rejection that would fail the whole test run.
  it('is usable again after the action fails, and passes the error on', () => {
    const failure = new Error('a programming mistake');
    let passedOn: unknown = null;
    const failing = {
      then(_whenDone: unknown, whenFailed: (error: unknown) => void) {
        try {
          whenFailed(failure);
        } catch (error) {
          passedOn = error;
        }
        return failing;
      },
    } as unknown as Promise<SubmitOutcome>;
    const send = vi.fn(() => failing);
    const { result } = renderHook(() => useSubmit(send));

    act(() => result.current.run());

    expect(result.current.busy).toBe(false);
    expect(passedOn).toBe(failure);
    act(() => result.current.run());
    expect(send).toHaveBeenCalledTimes(2);
  });

  // F-3: an action whose check failed (it returns null) sends nothing and never turns the form busy.
  it('does not turn busy when the check failed', () => {
    const { result } = renderHook(() => useSubmit(() => null));

    act(() => result.current.run());

    expect(result.current.busy).toBe(false);
  });

  // F-3, design 17.5: a busy button of type "button" ignores presses (Refresh, Try again, a dialog's buttons).
  it('BusyButton ignores presses while busy', async () => {
    const onClick = vi.fn();
    const view = render(
      <BusyButton busy onClick={onClick}>
        Refresh
      </BusyButton>,
    );

    await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh' }));

    expect(onClick).not.toHaveBeenCalled();
    view.rerender(
      <BusyButton busy={false} onClick={onClick}>
        Refresh
      </BusyButton>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole('button').className).toBe('btn btn--secondary');
  });
});

describe('Field (design 12.4, 17.5, 19)', () => {
  // Design 19: every field has a visible label tied to it; the hint is tied with aria-describedby; with no error the
  // field is not marked invalid.
  it('ties the label and the hint, and is not invalid without a message', () => {
    render(<Field id="note" label="Note" value="" onChange={() => {}} hint="Up to 500 characters." errors={[]} />);

    const input = field('Note');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBe('note-hint');
    expect(document.getElementById('note-hint')?.textContent).toBe('Up to 500 characters.');
    expect(input.getAttribute('name')).toBe('note');
    expect(input.getAttribute('type')).toBe('text');
  });

  // Design 12.4, 19: a field with a message has aria-invalid and aria-describedby naming the message, then the hint.
  it('names the error first, then the hint, in aria-describedby', () => {
    render(
      <Field
        id="newPassword"
        label="New password"
        value=""
        onChange={() => {}}
        hint="At least 8."
        errors={['Too short.']}
      />,
    );

    const input = field('New password');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('newPassword-error newPassword-hint');
    expect(document.getElementById('newPassword-error')?.className).toBe('error');
  });

  // Design 17.5, 19: the message under a field starts with "Error:". The stylesheet writes it before every `.error`
  // paragraph (jsdom applies no stylesheet, so the rule itself is checked).
  it('gets the "Error:" prefix from the stylesheet', () => {
    expect(stylesheet).toContain('.error::before { content: "Error: "; }');
  });
});

describe('the form checks (design 12.4)', () => {
  // Design 12.4, decision #262 b: a text field of spaces is blank; a password of spaces is still a password.
  it('treats spaces as blank for text but not for passwords', () => {
    expect(checkRequired('name', '   ', 'Name is required.')).toEqual({ field: 'name', message: 'Name is required.' });
    expect(checkRequired('name', ' a ', 'Name is required.')).toBeNull();
    expect(checkRequiredPassword('password', '   ', 'Password is required.')).toBeNull();
    expect(checkRequiredPassword('password', '', 'Password is required.')).toEqual({
      field: 'password',
      message: 'Password is required.',
    });
  });

  // F-7: an optional number field left empty is "not filled in", not an error.
  it('accepts an empty optional number as no value', () => {
    expect(checkDecimal('quantity', '  ')).toEqual({ ok: true, value: null });
    const checked = checkDecimal('quantity', '.5');
    expect(checked.ok && checked.value?.digits).toBe('0.5');
  });

  // Design 12.4, architecture 16: "Nothing was changed." only for a refused change; never for a read or sign-in, for
  // no answer or no message; and no problem at all when the session ended.
  it('says "Nothing was changed." only for a refused change', () => {
    const refused: ApiFailure = {
      kind: 'refused',
      status: 409,
      code: 'x',
      detail: 'Order #11 is in production.',
      errors: undefined,
    };
    expect(failureProblem(refused, [])?.nothingChanged).toBe(true);
    expect(failureProblem(refused, [], { change: false })?.nothingChanged).toBe(false);
    expect(failureProblem({ kind: 'no-answer' }, [])).toEqual({
      nothingChanged: false,
      messages: [noAnswerText],
      fields: {},
    });
    expect(failureProblem({ kind: 'no-message', status: 500 }, [])?.messages).toEqual([
      'The API answered with status 500 and no message. Try again.',
    ]);
    expect(failureProblem({ kind: 'session-ended' }, [])).toBeNull();
  });

  // Design 12.4: a field with two failed checks shows both; passed checks are skipped.
  it('gathers the checks in order', () => {
    const checks = [
      null,
      { field: 'a', message: 'One.' },
      { field: 'b', message: 'Two.' },
      { field: 'a', message: 'Three.' },
    ];
    expect(checksProblem(checks)).toEqual({
      nothingChanged: false,
      messages: ['One.', 'Two.', 'Three.'],
      fields: { a: ['One.', 'Three.'], b: ['Two.'] },
    });
    expect(checksProblem([null, null])).toBeNull();
  });
});

describe('the confirmation banner and its flash (F-4, design 12.5)', () => {
  /** A form screen that hands the banner to the record screen it opens next, as architecture 17 says. */
  function FormScreen({ to }: { readonly to: string }) {
    const navigate = useNavigate();
    return (
      <button
        type="button"
        onClick={() => {
          handFlashBanner('/records/7', <>Record #7 is now Created.</>);
          void navigate(to, { replace: true });
        }}
      >
        Save record
      </button>
    );
  }

  /** A record screen with its banner area at the top, and links to elsewhere and back. */
  function RecordScreen() {
    const slot = useBanner();
    const navigate = useNavigate();
    return (
      <>
        <h1>Record #7</h1>
        <BannerArea slot={slot} />
        <button type="button" onClick={() => slot.show(<>Record #7 is now Shipped.</>)}>
          Ship
        </button>
        <button type="button" onClick={() => void navigate('/elsewhere')}>
          Elsewhere
        </button>
      </>
    );
  }

  /** Another screen that can show a banner of its own. */
  function ElsewhereScreen() {
    const slot = useBanner();
    const navigate = useNavigate();
    return (
      <>
        <BannerArea slot={slot} />
        <button type="button" onClick={() => void navigate('/records/7')}>
          Back to record
        </button>
      </>
    );
  }

  function renderScreens(formTarget = '/records/7') {
    return render(
      <StrictMode>
        <MemoryRouter initialEntries={['/form']}>
          <main id={mainAreaId} tabIndex={-1}>
            <Routes>
              <Route path="/form" element={<FormScreen to={formTarget} />} />
              <Route path="/records/:id" element={<RecordScreen />} />
              <Route path="/elsewhere" element={<ElsewhereScreen />} />
            </Routes>
          </main>
        </MemoryRouter>
      </StrictMode>,
    );
  }

  // F-4, design 12.5, architecture 17: the banner handed by the form shows once on the record screen (also under
  // StrictMode's double effects), with role="status", the tick and the close button; opening another screen removes
  // it, and coming back does not show it again.
  it('shows the flash once on the record screen it was handed to', async () => {
    const view = renderScreens();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Save record' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Record #7 is now Created.'));
    const box = view.container.querySelector('.msg--success');
    expect(box?.parentElement?.getAttribute('role')).toBe('status');
    expect(box?.querySelector('.msg__icon')?.textContent).toBe(String.fromCodePoint(0x2713));
    expect(screen.getByRole('button', { name: closeMessageText }).textContent).toBe(String.fromCodePoint(0x00d7));

    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(view.container.querySelector('.msg--success')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back to record' }));
    await screen.findByRole('heading', { name: 'Record #7' });
    expect(view.container.querySelector('.msg--success')).toBeNull();
  });

  // Design 12.5, 19: the live region is on the page, empty, before the banner arrives, so a screen reader announces it.
  it('draws the empty live region before the banner is put in it', () => {
    function Probe() {
      return <BannerArea slot={{ banner: null, show: () => {}, close: () => {} }} />;
    }
    const view = render(<Probe />);

    expect(screen.getByRole('status').textContent).toBe('');
    expect(view.container.querySelector('.msg')).toBeNull();
  });

  // Design 12.5, decision #271's rule: the close button removes the banner and focus moves to the main area, not to
  // the top of the page.
  it('closes with "Close message" and moves focus to the main area', async () => {
    const view = renderScreens();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Save record' }));
    const close = await screen.findByRole('button', { name: closeMessageText });

    await user.click(close);

    expect(view.container.querySelector('.msg--success')).toBeNull();
    expect(document.activeElement).toBe(document.getElementById(mainAreaId));
  });

  // F-4, design 12.5: another change on the same screen replaces the banner.
  it('replaces the banner with the next confirmation', async () => {
    renderScreens();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Save record' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Created.'));

    await user.click(screen.getByRole('button', { name: 'Ship' }));

    const tick = String.fromCodePoint(0x2713);
    const closeSign = String.fromCodePoint(0x00d7);
    expect(screen.getByRole('status').textContent).toBe(`${tick}Record #7 is now Shipped.${closeSign}`);
  });

  // Architecture 17: a flash is for the screen it was handed to. If another screen asks first, it is dropped, so it
  // never turns up later somewhere else.
  it('drops a flash that the next screen to ask was not handed', async () => {
    const view = renderScreens('/elsewhere');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Save record' }));
    await user.click(await screen.findByRole('button', { name: 'Back to record' }));
    await screen.findByRole('heading', { name: 'Record #7' });

    expect(view.container.querySelector('.msg--success')).toBeNull();
  });
});
