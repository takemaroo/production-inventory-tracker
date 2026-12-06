import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AboveToleranceBadge, StatusBadge, statusWords, type BadgeKind, type BadgeStatus, type BadgeTint } from './StatusBadge';

// Unit tests of the shared status badge (design 17.5, 17.6; decision #193). Each row is one cell of the design 17.6
// table: the kind, the state, and the tint its badge must have. The words must be the state's name exactly.
afterEach(cleanup);

/** One cell of design 17.6, typed so that only a state the kind lists can be written. */
type Cell = { [K in BadgeKind]: readonly [K, BadgeStatus<K>, BadgeTint] }[BadgeKind];

const designTable: readonly Cell[] = [
  ['production-order', 'Created', 'waiting'],
  ['production-order', 'InProduction', 'active'],
  ['production-order', 'Completed', 'done'],
  ['production-order', 'Cancelled', 'ended'],
  ['complementary-order', 'PendingApproval', 'waiting'],
  ['complementary-order', 'Approved', 'active'],
  ['complementary-order', 'Sent', 'done'],
  ['complementary-order', 'Rejected', 'ended'],
  ['complementary-order', 'Cancelled', 'ended'],
  ['return', 'Pending', 'waiting'],
  ['return', 'Received', 'done'],
  ['return', 'Cancelled', 'ended'],
  ['sales-order', 'Created', 'waiting'],
  ['sales-order', 'Shipped', 'done'],
  ['sales-order', 'Cancelled', 'ended'],
  ['notification', 'Unread', 'waiting'],
  ['notification', 'Read', 'ended'],
  ['active-state', 'Active', 'done'],
  ['active-state', 'Inactive', 'ended'],
];

describe('StatusBadge (design 17.6)', () => {
  // Design 17.6: "The words are the API's enum names exactly", each on its column's tint; design 19: the words are always
  // there, so the state is never shown by colour alone.
  it.each(designTable)('design 17.6: a %s that is %s shows its name on the %s tint', (kind, status, tint) => {
    // The Cell type above already checked that this kind lists this state. Once the row is taken apart, TypeScript no
    // longer links the two, so the state is passed as `never` (which fits any parameter) rather than re-checked here.
    const { container } = render(<StatusBadge kind={kind} status={status as never} />);

    const badge = container.firstElementChild;
    expect(badge?.tagName).toBe('SPAN');
    expect(badge?.className).toBe(`badge badge--${tint}`);
    expect(badge?.textContent).toBe(status);
    // Design 18.5: the banners name the state in the same words.
    expect(statusWords(kind, status as never)).toBe(status);
  });

  // AC-40.4, design 17.6 "Other": "Above tolerance" in words on the alert tint.
  it('AC-40.4: "Above tolerance" is the alert badge', () => {
    const { container } = render(<AboveToleranceBadge />);

    expect(container.innerHTML).toBe('<span class="badge badge--alert">Above tolerance</span>');
  });
});
