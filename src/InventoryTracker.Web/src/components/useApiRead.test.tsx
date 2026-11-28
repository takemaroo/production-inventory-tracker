import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useCallback, useState } from 'react';
import type { ApiResult } from '../api/http';
import { LoadFailure, LoadingLine, RefreshButton } from './LoadState';
import { loadingDelayMs, useApiRead } from './useApiRead';

// Unit tests of the read hook and the load states (architecture 17 "State", design 12.4, 12.6, 12.11; F-2, F-14;
// decision #210). The reads here are stand-in functions, not the network: each returns a promise the test settles.

/** A promise the test settles by hand, to play a slow or late answer. */
function deferred<T>() {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

type Answer = ApiResult<string>;

/** A test screen: reads `source(key)`, shows the data, the load states and Refresh, and a button to change the key. */
function Reader({ source }: { readonly source: (key: string) => Promise<Answer> }) {
  const [key, setKey] = useState('first');
  const load = useCallback(() => source(key), [source, key]);
  const read = useApiRead(load);
  return (
    <>
      <RefreshButton read={read} />
      <button type="button" onClick={() => setKey('second')}>
        Change key
      </button>
      <LoadFailure read={read} />
      <LoadingLine state={read.state} pluralNoun="items" />
      {read.state.kind === 'loaded' ? <p>Data: {read.state.data}</p> : null}
    </>
  );
}

function drawReader(source: (key: string) => Promise<Answer>) {
  return render(
    <StrictMode>
      <Reader source={source} />
    </StrictMode>,
  );
}

const ellipsis = String.fromCodePoint(0x2026);

// Each test draws on a fresh page: remove what the last one drew, and go back to the real clock.
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('design 12.11, decision #210: the loading line waits 300 ms', () => {
  // Design 12.11: "if the first answer takes more than 300 ms ... Loading items...". Nothing flashes before.
  it('shows nothing before 300 ms, then the spinner and "Loading items..."', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = deferred<Answer>();
    drawReader(() => pending.promise);

    act(() => vi.advanceTimersByTime(loadingDelayMs - 1));
    expect(screen.queryByText(`Loading items${ellipsis}`)).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    const line = screen.getByText(`Loading items${ellipsis}`);
    expect(line.parentElement?.getAttribute('role')).toBe('status');
    expect(line.parentElement?.querySelector('.spin[aria-hidden="true"]')).not.toBeNull();
  });

  // Design 12.11: a fast answer never shows the loading line.
  it('never shows it for an answer within 300 ms', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    drawReader(() => Promise.resolve({ ok: true, status: 200, data: 'rows' }));

    await act(async () => {
      await Promise.resolve();
    });
    act(() => vi.advanceTimersByTime(5 * loadingDelayMs));

    expect(screen.getByText('Data: rows')).toBeTruthy();
    expect(screen.queryByText(`Loading items${ellipsis}`)).toBeNull();
  });
});

describe('F-14, design 12.6: Refresh', () => {
  // Design 12.6, decision #210: while Refresh runs the old data stays and the button is busy; one press, one read.
  it('keeps the data while it runs, shows the busy button, and sends one read for two presses', async () => {
    const answers = [deferred<Answer>(), deferred<Answer>()];
    let reads = 0;
    // StrictMode starts the first read twice (React checks the cleanup that way); both get the first answer.
    const source = vi.fn(() => (reads++ < 2 ? answers[0]! : answers[1]!).promise);
    const user = userEvent.setup();
    drawReader(source);
    await act(async () => answers[0]!.settle({ ok: true, status: 200, data: 'old rows' }));
    const readsBefore = source.mock.calls.length;

    const refresh = screen.getByRole('button', { name: 'Refresh' });
    await user.click(refresh);
    await user.click(refresh);

    expect(source).toHaveBeenCalledTimes(readsBefore + 1);
    expect(screen.getByText('Data: old rows')).toBeTruthy();
    expect(refresh.getAttribute('aria-disabled')).toBe('true');
    expect(refresh.querySelector('.spin')).not.toBeNull();
    expect(refresh.textContent).toBe('Refresh');

    await act(async () => answers[1]!.settle({ ok: true, status: 200, data: 'new rows' }));
    expect(screen.getByText('Data: new rows')).toBeTruthy();
    expect(refresh.getAttribute('aria-disabled')).toBeNull();
  });

  // Design 12.11: a failed Refresh shows the message and no stale rows.
  it('replaces the rows with the message when Refresh fails', async () => {
    let call = 0;
    const source = () =>
      Promise.resolve<Answer>(
        call++ < 2 ? { ok: true, status: 200, data: 'old rows' } : { ok: false, failure: { kind: 'no-answer' } },
      );
    const user = userEvent.setup();
    drawReader(source);
    await screen.findByText('Data: old rows');

    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('Cannot reach the API. Check that it is running, then try again.')).toBeTruthy();
    expect(screen.queryByText('Data: old rows')).toBeNull();
  });
});

describe('design 12.4 and 12.11: a failed read', () => {
  // F-1: a refusal's detail word for word, in the message area, which takes focus; Try again repeats the read.
  it('shows the detail, moves focus to it, and Try again reads again', async () => {
    let call = 0;
    const source = vi.fn(() =>
      Promise.resolve<Answer>(
        call++ < 2
          ? { ok: false, failure: { kind: 'refused', status: 500, code: 'unexpected', detail: 'Something <b>failed</b>.', errors: undefined } }
          : { ok: true, status: 200, data: 'rows' },
      ),
    );
    const user = userEvent.setup();
    drawReader(source);

    const message = await screen.findByText('Something <b>failed</b>.');
    const area = message.closest('.msg');
    expect(area?.classList.contains('msg--error')).toBe(true);
    expect(area?.getAttribute('tabindex')).toBe('-1');
    // Focus moves in an effect, which React may run just after the drawing findByText waited for (seen once under the
    // load of the full suite), so wait for it rather than expect it at once.
    await waitFor(() => expect(document.activeElement).toBe(area));
    // Design 12.4: a refused read has no "Nothing was changed." line.
    expect(screen.queryByText('Nothing was changed.')).toBeNull();
    const readsBefore = source.mock.calls.length;

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Data: rows')).toBeTruthy();
    expect(source).toHaveBeenCalledTimes(readsBefore + 1);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  // F-2 and design 18.1: the two fixed sentences.
  it.each<[Answer, string]>([
    [{ ok: false, failure: { kind: 'no-answer' } }, 'Cannot reach the API. Check that it is running, then try again.'],
    [{ ok: false, failure: { kind: 'no-message', status: 502 } }, 'The API answered with status 502 and no message. Try again.'],
  ])('shows the sentence for %j', async (answer, text) => {
    drawReader(() => Promise.resolve(answer));

    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  // Architecture 15: when the session has ended, the sign-in screen is on its way; the screen shows no message.
  it('shows nothing when the session has ended', async () => {
    drawReader(() => Promise.resolve<Answer>({ ok: false, failure: { kind: 'session-ended' } }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(document.querySelector('.msg')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

describe('decision #271: focus after a successful Try again', () => {
  // Decision #271: focus goes to the main area only if it was lost with the message area; a place the user chose while
  // Try again ran is kept.
  it('leaves focus where the user moved it while Try again ran', async () => {
    const retry = deferred<Answer>();
    let call = 0;
    const source = () => (call++ < 2 ? Promise.resolve<Answer>({ ok: false, failure: { kind: 'no-answer' } }) : retry.promise);
    const user = userEvent.setup();
    render(
      <StrictMode>
        <main id="main" tabIndex={-1}>
          <Reader source={source} />
        </main>
      </StrictMode>,
    );
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    refresh.focus();

    await act(async () => retry.settle({ ok: true, status: 200, data: 'rows' }));

    expect(screen.getByText('Data: rows')).toBeTruthy();
    expect(document.activeElement).toBe(refresh);
  });
});

describe('architecture 17: an answer after the screen has gone away', () => {
  // Architecture 17, the effect's cleanup: a read still running when the screen goes away (the user opened another
  // screen) is dropped. Its answer must not be looked at, nor its 300 ms timer draw anything, and nothing may throw.
  it('ignores the answer and the timer of a read that was running when the screen went away', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = deferred<Answer>();
    let draws = 0;
    let answerLookedAt = 0;
    function Counted() {
      draws += 1;
      return <Reader source={() => pending.promise} />;
    }
    const view = render(
      <StrictMode>
        <Counted />
      </StrictMode>,
    );
    view.unmount();
    const drawsAtUnmount = draws;

    // The answer's `ok` is read only on the path that uses an answer, so this getter is a spy on that path.
    const spiedAnswer = {
      get ok(): true {
        answerLookedAt += 1;
        return true;
      },
      status: 200,
      data: 'too late',
    } as Answer;
    await act(async () => pending.settle(spiedAnswer));
    act(() => vi.advanceTimersByTime(5 * loadingDelayMs));

    expect(answerLookedAt).toBe(0);
    expect(draws).toBe(drawsAtUnmount);
    expect(document.body.textContent).toBe('');
  });
});

describe('architecture 17: a late answer for an old read is ignored', () => {
  // Design 12.11 (no stale data): the first read answers after the second; its answer must not replace the second's.
  it('keeps the newer read when the older one answers last', async () => {
    const first = deferred<Answer>();
    const second = deferred<Answer>();
    const user = userEvent.setup();
    drawReader((key) => (key === 'first' ? first.promise : second.promise));

    await user.click(screen.getByRole('button', { name: 'Change key' }));
    await act(async () => second.settle({ ok: true, status: 200, data: 'second rows' }));
    await act(async () => first.settle({ ok: true, status: 200, data: 'first rows' }));

    expect(screen.getByText('Data: second rows')).toBeTruthy();
    expect(screen.queryByText('Data: first rows')).toBeNull();
  });

  // Design 12.11: a new read (other filters or page) shows no rows of the old one while it loads.
  it('drops the old data as soon as the read changes', async () => {
    const second = deferred<Answer>();
    const user = userEvent.setup();
    drawReader((key) => (key === 'first' ? Promise.resolve<Answer>({ ok: true, status: 200, data: 'first rows' }) : second.promise));
    await screen.findByText('Data: first rows');

    await user.click(screen.getByRole('button', { name: 'Change key' }));

    expect(screen.queryByText('Data: first rows')).toBeNull();
  });
});
