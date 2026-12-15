import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { answer, openAt, signInAs, stubApiForEachTest } from './testSupport';

// The screen gate (src/app/ScreenGate.tsx) with a screen that behaves like a real one: it asks the API for its record
// as soon as it is drawn. The placeholders send nothing, so only a screen like this can prove that the gate stops the
// request, not merely that nothing happened to ask (AC-36.2, design 12.10). It also shows what the screen is given as
// its address values (architecture 17).

// vi.mock swaps the production order screen's module for this test file only. The stand-in reads its order number the
// way screens are told to (useRecordNumber, useScreenParams), shows it, and requests the order through the real
// request function, as T-051's screen will.
vi.mock('../screens/production-orders/ProductionOrderScreen', async () => {
  const { apiRequest } = await import('../api/http');
  const { useRecordNumber, useScreenParams } = await import('./screenParams');
  return {
    ProductionOrderScreen: function FetchingOrderScreen() {
      const number = useRecordNumber();
      const params = useScreenParams();
      useEffect(() => {
        void apiRequest('GET', `/production-orders/${number}`);
      }, [number]);
      return <p>Stand-in order screen, number {params.number}</p>;
    },
  };
});

const stubs = stubApiForEachTest();

/**
 * The paths of every request sent after the sign-in, but the frame's: the Manager's unread count (AC-49.5, T-059) is
 * read by the frame on every screen it draws, so it is not a request of the screen the gate guards.
 */
function requestsAfterSignIn(): string[] {
  return stubs.fetchStub.mock.calls
    .slice(1)
    .map(([input]) => String(input))
    .filter((address) => address !== '/api/v1/notifications?unreadOnly=true&page=1&pageSize=1');
}

/**
 * The different paths requested after the sign-in. StrictMode (as in src/main.tsx) runs each effect twice while
 * developing and testing, so a screen's one read may be sent twice; what matters here is which records were asked for.
 */
function pathsRequested(): string[] {
  return [...new Set(requestsAfterSignIn())];
}

describe('AC-36.2: the gate stops a refused screen before it can send a request', () => {
  // Control: for a role that may open it, the stand-in is drawn and its request goes out, so the test below can fail.
  it('lets an allowed role open the screen, which then requests its order', async () => {
    await signInAs(stubs, ['Warehouse']);
    stubs.fetchStub.mockResolvedValue(answer(200, {}));
    openAt('/production-orders/12');

    expect(await screen.findByText('Stand-in order screen, number 12')).toBeTruthy();
    await waitFor(() => expect(pathsRequested()).toEqual(['/api/v1/production-orders/12']));
  });

  // AC-36.2, design 12.10: a Seller-only user gets Not allowed; the screen is never drawn and sends nothing.
  it('sends no request for a role that cannot open it', async () => {
    await signInAs(stubs, ['Seller']);
    stubs.fetchStub.mockResolvedValue(answer(200, {}));
    openAt('/production-orders/12');

    await screen.findByRole('heading', { level: 1, name: 'Not allowed' });
    expect(screen.queryByText(/Stand-in order screen/)).toBeNull();
    // Give any effect a chance to run before checking nothing was sent.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestsAfterSignIn()).toEqual([]);
  });

  // Architecture 17: a value that cannot be a record stops the screen too.
  it('sends no request for a value that cannot be a record', async () => {
    await signInAs(stubs, ['Manager']);
    stubs.fetchStub.mockResolvedValue(answer(200, {}));
    openAt('/production-orders/abc');

    await screen.findByRole('heading', { level: 1, name: 'Page not found' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestsAfterSignIn()).toEqual([]);
  });
});

describe('architecture 17: the screen gets the checked values of its address', () => {
  // Review of T-042: "012" is order 12 in the title, and the screen is given "12" too, so it asks the API for order 12.
  it('gives /production-orders/012 the number "12"', async () => {
    await signInAs(stubs, ['Manager']);
    stubs.fetchStub.mockResolvedValue(answer(200, {}));
    openAt('/production-orders/012');

    expect(await screen.findByText('Stand-in order screen, number 12')).toBeTruthy();
    await waitFor(() => expect(pathsRequested()).toEqual(['/api/v1/production-orders/12']));
    await waitFor(() => expect(document.title.startsWith('Order #12 ')).toBe(true));
  });
});
