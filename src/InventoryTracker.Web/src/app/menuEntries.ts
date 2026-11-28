/**
 * The menu's entries and groups (US-36, AC-36.1; design 13; architecture 17).
 *
 * Each entry names only its label, its group and the address it opens. Who sees it is not written here: an entry is
 * shown exactly when the user's roles can open its address in the route table (src/app/access.ts), so the menu and the
 * role rules can never disagree (architecture 17).
 */

/** The menu entries, by a short name the route table uses to say which entry a screen marks as current. */
export type MenuEntryId =
  | 'stock'
  | 'receipts'
  | 'production-orders'
  | 'complementary-orders'
  | 'returns'
  | 'notifications'
  | 'customers'
  | 'sales-orders'
  | 'items'
  | 'units'
  | 'users';

/** Design 13 and 18.1: the three group labels. Stock and Record receipt sit above them, in no group. */
export type MenuGroupName = 'Production' | 'Sales' | 'Setup';

/** One menu entry. */
export interface MenuEntry {
  readonly id: MenuEntryId;
  /** Design 13: the entry's words. The Notifications entry gets its count added ({@link notificationsLabel}). */
  readonly label: string;
  /** The screen it opens. */
  readonly path: string;
  /** Design 13: its group, or null for the two entries above the groups. */
  readonly group: MenuGroupName | null;
}

/** AC-36.1, design 13: every entry, in the order the menu shows them. */
export const menuEntries: readonly MenuEntry[] = [
  { id: 'stock', label: 'Stock', path: '/stock', group: null },
  { id: 'receipts', label: 'Record receipt', path: '/receipts/new', group: null },
  { id: 'production-orders', label: 'Production orders', path: '/production-orders', group: 'Production' },
  { id: 'complementary-orders', label: 'Complementary orders', path: '/complementary-orders', group: 'Production' },
  { id: 'returns', label: 'Returns', path: '/returns', group: 'Production' },
  { id: 'notifications', label: 'Notifications', path: '/notifications', group: 'Production' },
  { id: 'customers', label: 'Customers', path: '/customers', group: 'Sales' },
  { id: 'sales-orders', label: 'Sales orders', path: '/sales-orders', group: 'Sales' },
  { id: 'items', label: 'Items', path: '/items', group: 'Setup' },
  { id: 'units', label: 'Units', path: '/units', group: 'Setup' },
  { id: 'users', label: 'Users', path: '/users', group: 'Setup' },
];

/** Design 13: the groups, in order. */
export const menuGroups: readonly MenuGroupName[] = ['Production', 'Sales', 'Setup'];

/** The Notifications screen's address, shared by the header link and the menu entry. */
export const notificationsPath = '/notifications';

/**
 * AC-49.3, design 13 and 18.1: the words of the Manager's Notifications link, in the header and in the menu:
 * "Notifications (3)", or "Notifications" when nothing is unread or the count is not known (null). Until T-059 builds
 * the count, it is never known.
 */
export function notificationsLabel(count: number | null): string {
  return count !== null && count > 0 ? `Notifications (${count})` : 'Notifications';
}
