/**
 * The route table: every screen address of design 12.1, with the roles that may open it, the menu entry it marks as
 * current, its page title and the checks on the values in it (US-36; architecture 17, decision #238).
 *
 * It is written once, whole, by T-042, and is the one source for four things, so they can never disagree:
 *
 * - the router (src/app/AppRoutes.tsx turns each entry into a React Router route);
 * - the role check before a screen is drawn (src/app/ScreenGate.tsx, AC-36.2);
 * - the menu (an entry shows when its address can be opened, AC-36.1) and which entry is current (design 13);
 * - record links (src/app/RecordLink.tsx: plain text for an address the user's roles cannot open, AC-36.5).
 *
 * Every screen is a component in its area's folder. Until its task builds it, it is a placeholder (architecture 12).
 * Screen tasks replace those files; they do not edit this one.
 */
import type { ComponentType } from 'react';
import { ChangePasswordScreen } from '../screens/auth/ChangePasswordScreen';
import { ComplementaryOrderScreen } from '../screens/complementary-orders/ComplementaryOrderScreen';
import { ComplementaryOrdersScreen } from '../screens/complementary-orders/ComplementaryOrdersScreen';
import { SendComplementaryScreen } from '../screens/complementary-orders/SendComplementaryScreen';
import { AddCustomerScreen } from '../screens/customers/AddCustomerScreen';
import { CustomerScreen } from '../screens/customers/CustomerScreen';
import { CustomersScreen } from '../screens/customers/CustomersScreen';
import { EditCustomerScreen } from '../screens/customers/EditCustomerScreen';
import { AddItemScreen } from '../screens/items/AddItemScreen';
import { EditItemScreen } from '../screens/items/EditItemScreen';
import { EditRecipeScreen } from '../screens/items/EditRecipeScreen';
import { ItemScreen } from '../screens/items/ItemScreen';
import { ItemsScreen } from '../screens/items/ItemsScreen';
import { NotificationsScreen } from '../screens/notifications/NotificationsScreen';
import { CompleteOrderScreen } from '../screens/production-orders/CompleteOrderScreen';
import { NewProductionOrderScreen } from '../screens/production-orders/NewProductionOrderScreen';
import { ProductionOrderScreen } from '../screens/production-orders/ProductionOrderScreen';
import { ProductionOrdersScreen } from '../screens/production-orders/ProductionOrdersScreen';
import { RequestMaterialScreen } from '../screens/production-orders/RequestMaterialScreen';
import { SendMaterialsScreen } from '../screens/production-orders/SendMaterialsScreen';
import { RecordReceiptScreen } from '../screens/receipts/RecordReceiptScreen';
import { NewReturnScreen } from '../screens/returns/NewReturnScreen';
import { ReturnScreen } from '../screens/returns/ReturnScreen';
import { ReturnsScreen } from '../screens/returns/ReturnsScreen';
import { NewSalesOrderScreen } from '../screens/sales-orders/NewSalesOrderScreen';
import { SalesOrderScreen } from '../screens/sales-orders/SalesOrderScreen';
import { SalesOrdersScreen } from '../screens/sales-orders/SalesOrdersScreen';
import { StockScreen } from '../screens/stock/StockScreen';
import { UnitScreen } from '../screens/units/UnitScreen';
import { UnitsScreen } from '../screens/units/UnitsScreen';
import { AddUserScreen } from '../screens/users/AddUserScreen';
import { UserScreen } from '../screens/users/UserScreen';
import { UsersScreen } from '../screens/users/UsersScreen';
import type { Role } from '../session/session';
import type { MenuEntryId } from './menuEntries';
import type { ParamKind } from './routeParams';

/** The values of an address after their checks, by the name in the path (`number` in `/production-orders/:number`). */
export type ScreenParams = Readonly<Record<string, string>>;

/** One screen address of design 12.1. */
export interface ScreenRoute {
  /**
   * The React Router path. A segment starting with ":" is a value taken from the address: `/production-orders/:number`
   * matches `/production-orders/12`, with `number` = "12". A fixed segment beats a value, so `/production-orders/new`
   * opens New production order, never an order called "new".
   */
  readonly path: string;
  /** Design 12.1 "Roles": who may open it. A user with several roles may open it if any of them may (design 12.10). */
  readonly roles: readonly Role[];
  /** Design 13: the menu entry it marks as current (a detail or form marks its list's entry), or null for none. */
  readonly menu: MenuEntryId | null;
  /** Design 12.2: the page title, for the heading and the document title. */
  readonly title: (params: ScreenParams) => string;
  /** Architecture 17: the check for each value in the path; a value that fails it shows 16.34. */
  readonly params: Readonly<Record<string, ParamKind>>;
  /** The screen. */
  readonly Screen: ComponentType;
}

// Design 4 and 12.1: the role letters W, P, M and S.
const W: Role = 'Warehouse';
const P: Role = 'Production';
const M: Role = 'Manager';
const S: Role = 'Seller';

/** Design 12.1 "All": every role. */
const everyRole: readonly Role[] = [W, P, M, S];

// The checks most addresses use.
const recordNumber = { number: 'record-number' } as const;
const recordId = { id: 'record-number' } as const;
const userId = { id: 'user-id' } as const;
const noParams = {} as const;

/** A title that is the same for every address of the screen. */
function fixed(title: string): (params: ScreenParams) => string {
  return () => title;
}

/**
 * Design 12.1, the whole table, in its order. The titles are design 16's (for example 16.7 "Order #12", 16.8 "Send
 * materials for order #12").
 *
 * Decision #264: seven titles of design 16 hold the record's name or email ("Deli Norte (#4)", "Edit Cheese (#3)",
 * "Unit kg (#1)", "Recipe of Shredded cheese 1 kg bag (#7)", a user's email), which the address does not carry. Their
 * entry here is the title shown until the screen has its record ("Customer (#4)"); the screen task then sets the real
 * one with `usePageTitle` (src/app/pageTitle.tsx).
 */
export const screenRoutes: readonly ScreenRoute[] = [
  // 16.2: every role; no menu entry (it is in the header, or at the top of the menu panel).
  { path: '/change-password', roles: everyRole, menu: null, title: fixed('Change your password'), params: noParams, Screen: ChangePasswordScreen },
  // 16.3: the home screen. "/" opens it (src/app/AppRoutes.tsx).
  { path: '/stock', roles: everyRole, menu: 'stock', title: fixed('Stock'), params: noParams, Screen: StockScreen },
  { path: '/receipts/new', roles: [W, M], menu: 'receipts', title: fixed('Record a receipt'), params: noParams, Screen: RecordReceiptScreen },

  { path: '/production-orders', roles: [W, P, M], menu: 'production-orders', title: fixed('Production orders'), params: noParams, Screen: ProductionOrdersScreen },
  { path: '/production-orders/new', roles: [M], menu: 'production-orders', title: fixed('New production order'), params: noParams, Screen: NewProductionOrderScreen },
  { path: '/production-orders/:number', roles: [W, P, M], menu: 'production-orders', title: (p) => `Order #${p.number}`, params: recordNumber, Screen: ProductionOrderScreen },
  { path: '/production-orders/:number/send', roles: [W, M], menu: 'production-orders', title: (p) => `Send materials for order #${p.number}`, params: recordNumber, Screen: SendMaterialsScreen },
  { path: '/production-orders/:number/complete', roles: [P, M], menu: 'production-orders', title: (p) => `Complete order #${p.number}`, params: recordNumber, Screen: CompleteOrderScreen },
  { path: '/production-orders/:number/request-material', roles: [P, M], menu: 'production-orders', title: (p) => `Request extra material for order #${p.number}`, params: recordNumber, Screen: RequestMaterialScreen },

  { path: '/complementary-orders', roles: [W, P, M], menu: 'complementary-orders', title: fixed('Complementary orders'), params: noParams, Screen: ComplementaryOrdersScreen },
  { path: '/complementary-orders/:number', roles: [W, P, M], menu: 'complementary-orders', title: (p) => `Complementary order #${p.number}`, params: recordNumber, Screen: ComplementaryOrderScreen },
  { path: '/complementary-orders/:number/send', roles: [W, M], menu: 'complementary-orders', title: (p) => `Send complementary order #${p.number}`, params: recordNumber, Screen: SendComplementaryScreen },

  { path: '/returns', roles: [W, P, M], menu: 'returns', title: fixed('Returns'), params: noParams, Screen: ReturnsScreen },
  { path: '/returns/new', roles: [M], menu: 'returns', title: fixed('New return'), params: noParams, Screen: NewReturnScreen },
  { path: '/returns/:number', roles: [W, P, M], menu: 'returns', title: (p) => `Return #${p.number}`, params: recordNumber, Screen: ReturnScreen },

  // 16.17: Manager only (AC-49.3).
  { path: '/notifications', roles: [M], menu: 'notifications', title: fixed('Notifications'), params: noParams, Screen: NotificationsScreen },

  { path: '/customers', roles: [W, M, S], menu: 'customers', title: fixed('Customers'), params: noParams, Screen: CustomersScreen },
  { path: '/customers/new', roles: [M, S], menu: 'customers', title: fixed('Add a customer'), params: noParams, Screen: AddCustomerScreen },
  { path: '/customers/:id', roles: [W, M, S], menu: 'customers', title: (p) => `Customer (#${p.id})`, params: recordId, Screen: CustomerScreen },
  { path: '/customers/:id/edit', roles: [M, S], menu: 'customers', title: (p) => `Edit customer (#${p.id})`, params: recordId, Screen: EditCustomerScreen },

  { path: '/sales-orders', roles: [W, M, S], menu: 'sales-orders', title: fixed('Sales orders'), params: noParams, Screen: SalesOrdersScreen },
  { path: '/sales-orders/new', roles: [M, S], menu: 'sales-orders', title: fixed('New sales order'), params: noParams, Screen: NewSalesOrderScreen },
  { path: '/sales-orders/:number', roles: [W, M, S], menu: 'sales-orders', title: (p) => `Sales order #${p.number}`, params: recordNumber, Screen: SalesOrderScreen },

  { path: '/units', roles: everyRole, menu: 'units', title: fixed('Units'), params: noParams, Screen: UnitsScreen },
  { path: '/units/:id', roles: everyRole, menu: 'units', title: (p) => `Unit (#${p.id})`, params: recordId, Screen: UnitScreen },

  { path: '/items', roles: everyRole, menu: 'items', title: fixed('Items'), params: noParams, Screen: ItemsScreen },
  { path: '/items/new', roles: [M], menu: 'items', title: fixed('Add an item'), params: noParams, Screen: AddItemScreen },
  // 16.28: every role opens an item; its recipe panel is for W, P and M only, which is the item screen's rule (T-050).
  { path: '/items/:id', roles: everyRole, menu: 'items', title: (p) => `Item (#${p.id})`, params: recordId, Screen: ItemScreen },
  { path: '/items/:id/edit', roles: [M], menu: 'items', title: (p) => `Edit item (#${p.id})`, params: recordId, Screen: EditItemScreen },
  { path: '/items/:id/recipe', roles: [M], menu: 'items', title: (p) => `Recipe of item (#${p.id})`, params: recordId, Screen: EditRecipeScreen },

  // 16.30 to 16.32, AC-59.8: Manager only.
  { path: '/users', roles: [M], menu: 'users', title: fixed('Users'), params: noParams, Screen: UsersScreen },
  { path: '/users/new', roles: [M], menu: 'users', title: fixed('Add a user'), params: noParams, Screen: AddUserScreen },
  { path: '/users/:id', roles: [M], menu: 'users', title: fixed('User'), params: userId, Screen: UserScreen },
];
