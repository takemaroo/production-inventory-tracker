/**
 * Shared set-up for the frame and routing tests (T-042). Not part of the front end: only test files import it.
 *
 * The API is a stubbed `fetch`, never a real network. The session module is the real one, started as src/main.tsx
 * starts it, but with a stand-in page loader, because the simulated test page (jsdom) cannot load another document.
 */
import { StrictMode } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { signIn, startSession, type PageLoader, type Role } from '../session/session';
import { App } from './App';

/** The stubs one test file uses. */
export interface ApiStubs {
  readonly fetchStub: ReturnType<typeof vi.fn<typeof fetch>>;
  readonly loadPage: ReturnType<typeof vi.fn<PageLoader>>;
}

/**
 * Registers, for every test of the file that calls it, a fresh stubbed `fetch` and a started session module, and
 * cleans both up afterwards.
 */
export function stubApiForEachTest(): ApiStubs {
  const fetchStub = vi.fn<typeof fetch>();
  const loadPage = vi.fn<PageLoader>();
  let stop: (() => void) | undefined;

  beforeEach(() => {
    fetchStub.mockReset();
    loadPage.mockReset();
    vi.stubGlobal('fetch', fetchStub);
    stop = startSession({ loadPage });
  });

  afterEach(() => {
    cleanup();
    stop?.();
    stop = undefined;
    vi.unstubAllGlobals();
  });

  return { fetchStub, loadPage };
}

/** A JSON answer as the API writes it. */
export function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * Signs in through the real session module, the API answering with these roles in this order (design 5.1). Only the
 * sign-in request is sent; tests check afterwards that nothing else was.
 */
export async function signInAs(
  stubs: ApiStubs,
  roles: readonly Role[],
  email = 'maria.lopez@example.com',
): Promise<void> {
  stubs.fetchStub.mockResolvedValueOnce(
    answer(200, { accessToken: 'token-123', tokenType: 'Bearer', expiresAt: '2026-11-28T22:05:00Z', email, roles }),
  );
  const result = await signIn(email, 'Sample-pass1');
  if (!result.ok) {
    throw new Error('The stubbed sign-in failed.');
  }
}

/** Opens the front end at an address, as typing it into the address bar would (StrictMode as in src/main.tsx). */
export function openAt(address: string) {
  window.history.replaceState(null, '', address);
  return render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

/** The address bar now: path and query. */
export function currentAddress(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/** Design 12.2: the document title for a page title, with the en dash (U+2013) built from its code point. */
export function expectedTitle(pageTitle: string): string {
  return `${pageTitle} ${String.fromCodePoint(0x2013)} Production & Inventory Tracker`;
}
