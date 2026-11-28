/**
 * `useApiRead`: how every screen loads the data it shows (architecture 17 "State", decision #237; design 12.6 and
 * 12.11; F-14).
 *
 * A screen hands it one function that reads from the API, and gets back what to draw: still loading, the data, or why
 * it failed, plus `reload` for the Refresh and Try again buttons. The rules of design 12.11 live here once, so every
 * screen follows them the same way:
 *
 * - The data is read when the screen opens, and again only when the screen asks (F-14: nothing reloads by itself).
 * - Loading shows nothing for the first 300 ms ({@link loadingDelayMs}), then the loading line.
 * - Refresh keeps the rows on screen while it runs (design 12.6, decision #210); the Refresh button shows it is busy.
 * - A failure replaces the data: no stale or partial rows are shown beside a message (design 12.11).
 * - An answer that arrives after the screen has moved on (other filters, another page, another screen) is ignored.
 *
 * **Custom hooks.** A "hook" is a function whose name starts with `use` and that calls React's own hooks (`useState`,
 * `useEffect`, ...). A custom hook such as this one is how React shares behaviour that keeps state: each screen that
 * calls it gets its own copy of that state, as if the code were written inside the screen. Like every hook it must be
 * called on every draw, in the same order, never inside an `if` (React tells the stored values apart by call order).
 */
import { useCallback, useEffect, useState } from 'react';
import type { ApiFailure, ApiResult } from '../api/http';

/**
 * Design 12.11, decision #210: how long a first answer may take before the loading line appears, in milliseconds.
 *
 * Why wait at all: most answers on the owner's machine arrive in a few milliseconds. A spinner that appears and
 * vanishes again within a blink is a flash that draws the eye and makes the page jump, and it makes a fast screen
 * feel slower. Around a third of a second is where a wait starts to be noticed, so only then is it worth saying
 * "Loading items...". The header, menu and title show at once either way.
 */
export const loadingDelayMs = 300;

/**
 * What a read gives the screen to draw. A "discriminated union" again (as `ApiFailure` in src/api/http.ts): the
 * `kind` says which fields exist, so a screen cannot read `data` without first checking that it has loaded.
 */
export type ApiReadState<T> =
  /** The first answer has not arrived. `slow` turns true after {@link loadingDelayMs}: show the loading line then. */
  | { readonly kind: 'loading'; readonly slow: boolean }
  /** The data arrived. `refreshing` is true while Refresh runs; the data stays on screen meanwhile (design 12.6). */
  | { readonly kind: 'loaded'; readonly data: T; readonly refreshing: boolean }
  /** The read failed. `retrying` is true while Try again runs. */
  | { readonly kind: 'failed'; readonly failure: ApiFailure; readonly retrying: boolean };

/** What {@link useApiRead} returns. */
export interface ApiRead<T> {
  readonly state: ApiReadState<T>;
  /**
   * F-14, design 12.4 and 12.6: reads again, for the Refresh and Try again buttons. The rows (or the message) stay
   * until the new answer arrives. Ignored while a read is already running, so pressing twice sends one request.
   */
  readonly reload: () => void;
}

/**
 * The state together with the read it belongs to: the read function and how many times reload() has asked for it
 * again (see "Adjusting state to a new read" below).
 */
interface HeldState<T> {
  readonly load: () => Promise<ApiResult<T>>;
  readonly attempt: number;
  readonly state: ApiReadState<T>;
}

const firstLoading = { kind: 'loading', slow: false } as const;

/**
 * Reads data for a screen with the rules at the top of this file.
 *
 * `load` must keep the same identity between draws until the screen wants different data: wrap it in React's
 * `useCallback` with the values it reads, for example
 * `useCallback(() => readStockPage({ itemType, page }), [itemType, page])`. A new function means "read this instead",
 * so a screen whose filters or page change gets a fresh read, and a screen that merely draws again does not.
 */
export function useApiRead<T>(load: () => Promise<ApiResult<T>>): ApiRead<T> {
  const [held, setHeld] = useState<HeldState<T>>({ load, attempt: 0, state: firstLoading });

  // Adjusting state to a new read. When `load` changes (other filters, another page), what is held belongs to the old
  // read, and design 12.11 shows no stale rows. Setting state while drawing is React's way to adjust state to a changed
  // input: React draws again at once, before anything reaches the screen, so the old rows never show for the new
  // address (the same pattern as the menu panel in src/app/Frame.tsx).
  let state = held.state;
  if (held.load !== load) {
    state = firstLoading;
    setHeld({ load, attempt: 0, state });
  }
  const attempt = held.load === load ? held.attempt : 0;

  // An "effect" is code React runs after it has drawn the screen, for work that reaches outside React: here, a request
  // and a timer. The list at the end, [load, attempt], says when to run it again: whenever one of them has changed.
  useEffect(() => {
    // Whether this run's answer is still wanted. The function this effect returns is its "cleanup": React calls it
    // before the effect runs again (the filters or page changed, or reload was pressed) and when the screen goes away.
    // Setting `current` to false there means an answer that arrives late is dropped, so it can never overwrite the
    // answer to a newer request: ask for page 2, then page 3, and page 2's slower answer must not appear under the
    // address of page 3.
    //
    // The request itself still runs to its end: the shared request function (src/api/http.ts) takes no cancel signal
    // from its callers, and a GET changes nothing, so letting it finish is harmless; only its answer is ignored.
    let current = true;

    // Each update below also checks that what is held is still this read (the same `load` and `attempt`). That covers
    // the short time between React drawing a new read and running this cleanup, should an old answer arrive then.
    const isThisRead = (previous: HeldState<T>) => previous.load === load && previous.attempt === attempt;

    // Design 12.11: the loading line only after 300 ms. A Refresh keeps its rows, so the timer changes nothing then
    // (returning the same object tells React there is nothing to draw again).
    const slowTimer = setTimeout(() => {
      if (current) {
        setHeld((previous) =>
          isThisRead(previous) && previous.state.kind === 'loading' && !previous.state.slow
            ? { ...previous, state: { kind: 'loading', slow: true } }
            : previous,
        );
      }
    }, loadingDelayMs);

    // `void` marks a promise this code does not wait for on purpose: an effect must return at once, and the answer is
    // handled when it arrives. apiRequest never throws for anything the network or the API does.
    void load().then((result) => {
      if (!current) {
        return;
      }
      clearTimeout(slowTimer);
      const answered: ApiReadState<T> = result.ok
        ? { kind: 'loaded', data: result.data, refreshing: false }
        : { kind: 'failed', failure: result.failure, retrying: false };
      setHeld((previous) => (isThisRead(previous) ? { ...previous, state: answered } : previous));
    });

    return () => {
      current = false;
      clearTimeout(slowTimer);
    };
  }, [load, attempt]);

  // useCallback keeps the same function between draws, so a button given `reload` is not told of a "new" handler.
  // The decision is made inside the state update, from the state as it is then, so two presses in a row (before React
  // has drawn the first) still start one read.
  const reload = useCallback(() => {
    setHeld((previous) => {
      const before = previous.state;
      if (before.kind === 'loaded' && !before.refreshing) {
        // Design 12.6, decision #210: Refresh keeps the old rows on screen while it runs.
        return { ...previous, attempt: previous.attempt + 1, state: { ...before, refreshing: true } };
      }
      if (before.kind === 'failed' && !before.retrying) {
        // Design 12.4: Try again repeats the read; the message stays until the new answer replaces it.
        return { ...previous, attempt: previous.attempt + 1, state: { ...before, retrying: true } };
      }
      // A read is already running (the first one, a Refresh or a Try again): one press, one request.
      return previous;
    });
  }, []);

  return { state, reload };
}

/** True while a Refresh or Try again of {@link useApiRead} runs: the button that started it shows the busy spinner. */
export function isReloading(state: ApiReadState<unknown>): boolean {
  return (state.kind === 'loaded' && state.refreshing) || (state.kind === 'failed' && state.retrying);
}
