/**
 * The clean-up that lets end-to-end specs send production orders one after another (T-053; decision #324).
 *
 * Only one production order may be InProduction at a time (AC-15.10: a send while another order is in production is
 * refused). Every test of a run shares one throwaway database, so a spec that sends an order must not leave it in
 * production, or the next spec's send is refused. playwright.config.ts runs the specs that send (`orderSendingSpecs`)
 * one at a time across the whole run; each of them calls {@link cancelOrdersInProduction} in its `test.afterEach`, which
 * runs after the test whether it passed or failed, so a failed test cannot block the ones after it either.
 */
import type { APIRequestContext } from '@playwright/test';
import { expect } from './fixtures.ts';
import { apiSignIn, firstManager } from './session.ts';

/** The reason written in the cancelled order's history (AC-21.1 asks for one). */
const cleanUpReason = 'End-to-end clean-up: only one order may be in production at a time.';

/**
 * Cancels every production order that is InProduction, as the first Manager, through the API (`GET
 * /production-orders?status=InProduction`, then `POST /production-orders/{number}/cancel`, design 5.7; AC-21.1). The
 * material already sent stays in production storage as leftover (AC-21.3); each spec seeds materials of its own, so no
 * other test counts on it. Safe to call when there is none. Only the order-sending specs ever put an order in
 * production, and they never run at the same time, so the order cancelled here is always the calling spec's own.
 */
export async function cancelOrdersInProduction(request: APIRequestContext): Promise<void> {
  const authorization = await apiSignIn(request, firstManager());
  const list = await request.get('/api/v1/production-orders?status=InProduction&pageSize=100', {
    headers: { Authorization: authorization },
  });
  expect(list.status(), 'GET /api/v1/production-orders?status=InProduction').toBe(200);
  const page = (await list.json()) as { items: { number: number }[] };
  // AC-15.10: there is at most one, but every one found is cancelled.
  for (const order of page.items) {
    const response = await request.post(`/api/v1/production-orders/${order.number}/cancel`, {
      headers: { Authorization: authorization },
      data: { reason: cleanUpReason },
    });
    expect(response.status(), `cancelling order #${order.number}`).toBe(200);
  }
}
