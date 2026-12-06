/**
 * Status badges, the one way every screen shows a record's state (design 17.5, 17.6; decision #193; architecture 12
 * names `StatusBadge` among the shared components).
 *
 * A badge is the state in words on a tinted ground: "Created", "InProduction", "Unread". Design 17.6 makes the words
 * the API's enum names exactly, so a badge reads the same as the API's messages ("Order #12 is now InProduction."). The
 * tint only repeats what the words say (design 19: states are words, never colour alone), and the stylesheet gives
 * every badge a transparent border that Windows high-contrast mode draws, so a badge stays visible there too.
 *
 * The words shown are the design's own, from the tables below, looked up by the state: the front end owns them like any
 * other copy (design 18), so they hold no API text and need no SafeText. That matters for a badge: it is one word that
 * must never break in the middle, which SafeText's "wrap anywhere" would allow in a narrow table column.
 *
 * Use: `<StatusBadge kind="production-order" status={order.status} />`. TypeScript accepts only a state that the
 * kind's table lists, so a typing slip ("Canceled") does not compile.
 */

/** Design 17.6: the stylesheet's tints (`badge--waiting` and so on), by what they mean. */
export type BadgeTint = 'waiting' | 'active' | 'done' | 'ended' | 'alert';

/** One state as its badge shows it: the tint and the words. */
interface BadgeLook {
  readonly tint: BadgeTint;
  readonly words: string;
}

/**
 * Design 17.6, column by column. Each kind maps the API's state names to their badge. `satisfies` checks that every
 * entry has the right shape while keeping the exact state names as the table's keys, which {@link BadgeStatus} reads.
 *
 * - `production-order`, `complementary-order`, `return`, `sales-order`: the four record columns.
 * - `notification`: "Unread" and "Read" (design 16.17), from the API's read flag.
 * - `active-state`: "Active" and "Inactive", for customers and users (design 16.19, 16.32), from `isActive`.
 */
const badgeTables = {
  'production-order': {
    Created: { tint: 'waiting', words: 'Created' },
    InProduction: { tint: 'active', words: 'InProduction' },
    Completed: { tint: 'done', words: 'Completed' },
    Cancelled: { tint: 'ended', words: 'Cancelled' },
  },
  'complementary-order': {
    PendingApproval: { tint: 'waiting', words: 'PendingApproval' },
    Approved: { tint: 'active', words: 'Approved' },
    Sent: { tint: 'done', words: 'Sent' },
    Rejected: { tint: 'ended', words: 'Rejected' },
    Cancelled: { tint: 'ended', words: 'Cancelled' },
  },
  return: {
    Pending: { tint: 'waiting', words: 'Pending' },
    Received: { tint: 'done', words: 'Received' },
    Cancelled: { tint: 'ended', words: 'Cancelled' },
  },
  'sales-order': {
    Created: { tint: 'waiting', words: 'Created' },
    Shipped: { tint: 'done', words: 'Shipped' },
    Cancelled: { tint: 'ended', words: 'Cancelled' },
  },
  notification: {
    Unread: { tint: 'waiting', words: 'Unread' },
    Read: { tint: 'ended', words: 'Read' },
  },
  'active-state': {
    Active: { tint: 'done', words: 'Active' },
    Inactive: { tint: 'ended', words: 'Inactive' },
  },
} as const satisfies Readonly<Record<string, Readonly<Record<string, BadgeLook>>>>;

/** A family of states with its own column in design 17.6, for example `'production-order'`. */
export type BadgeKind = keyof typeof badgeTables;

/** The states of one kind, for example `BadgeStatus<'return'>` is `'Pending' | 'Received' | 'Cancelled'`. */
export type BadgeStatus<K extends BadgeKind> = keyof (typeof badgeTables)[K] & string;

/** Finds the badge of a state. The cast is safe: {@link BadgeStatus} allows only the keys of that kind's table. */
function lookOf<K extends BadgeKind>(kind: K, status: BadgeStatus<K>): BadgeLook {
  return (badgeTables[kind] as Readonly<Record<string, BadgeLook>>)[status] as BadgeLook;
}

/**
 * Design 17.6, 18.5: a state in words, as its badge and the confirmation banners write it ("Order #12 is now
 * Cancelled.", "Return #5 is now Received.").
 */
export function statusWords<K extends BadgeKind>(kind: K, status: BadgeStatus<K>): string {
  return lookOf(kind, status).words;
}

/** The props of {@link StatusBadge}. */
export interface StatusBadgeProps<K extends BadgeKind> {
  /** Which column of design 17.6 the state belongs to. */
  readonly kind: K;
  /** The state, as the API names it (or `Active`/`Inactive`, `Read`/`Unread` for the flags). */
  readonly status: BadgeStatus<K>;
}

/** Design 17.5, 17.6: a state as its badge, for example "InProduction" on the active tint. */
export function StatusBadge<K extends BadgeKind>({ kind, status }: StatusBadgeProps<K>) {
  const look = lookOf(kind, status);
  return <span className={`badge badge--${look.tint}`}>{look.words}</span>;
}

/** Design 17.6, "Other" column: the words of the alert badge beside a usage variance (AC-40.4). */
export const aboveToleranceText = 'Above tolerance';

/**
 * AC-40.4, design 16.7, 17.6: "Above tolerance" on the red alert tint, beside a usage variance percentage that the API
 * flags. It is not a state of a record, so it has its own component. The words are always there, so the warning is
 * never carried by colour alone.
 */
export function AboveToleranceBadge() {
  return <span className="badge badge--alert">{aboveToleranceText}</span>;
}
