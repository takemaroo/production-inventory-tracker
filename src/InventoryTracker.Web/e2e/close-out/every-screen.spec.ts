/**
 * Close-out check 5 (T-066): every screen of design 15 at the four sizes of F-15 and design 19, in Edge and in Chrome,
 * with axe, with no Content-Security-Policy violation, and reachable at 200% zoom (PRD section 18 "Screen sizes",
 * "Accessibility", "Browsers"; F-15; AC-37.5), through the Release build of the API.
 *
 * Each screen is opened with real records in it and checked by `checkScreen` (close-out/closeOut.ts): axe at 360 by
 * 640, 768 by 1024, 640 by 360 (a 1280 by 720 window at 200% zoom) and 1280 by 720 with no critical or serious finding
 * and no sideways page scrolling, then every control reached by focus at 640 by 360. The fixture of
 * e2e/support/fixtures.ts fails the test on any CSP violation, console error or request to another origin, at any size.
 *
 * The screens that need an order in production (Complete order, Request extra material, the complementary order and
 * its send, an order InProduction and Completed) are in every-screen-in-production.sends-orders.spec.ts. Each screen
 * task's own spec checked its dialogs and states; this file checks every screen once more, side by side, in one place.
 *
 * No order is sent here, so the spec runs in the ordinary `edge` and `chrome` projects. Names carry a random part:
 * every test of a run shares one database.
 */
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { createUser, expectSignInScreen, signInAs, signInOnScreen } from '../support/session.ts';
import {
  checkScreen,
  expectLoaded,
  expectReachableAt200PercentZoom,
  managerApi,
  openInApp,
  openMenuPanel,
  screenTitle,
  today,
} from './closeOut.ts';

/** Opens an address in the app and waits for its title and its data (design 12.11). */
async function open(page: Page, address: string, title: string | RegExp): Promise<void> {
  await openInApp(page, address);
  await expect(screenTitle(page)).toHaveText(title);
  await expectLoaded(page);
}

/** Waits until a form's picker has read its records (design 12.9: read-only while loading). */
async function pickerReady(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('combobox', { name, exact: true })).toBeEditable();
}

test.describe('Close-out: every screen at every size (PRD 18, F-15)', () => {
  // Each test opens about ten screens and checks each at four sizes, so it may take longer than the usual minute.
  test.beforeEach(() => {
    test.setTimeout(240_000);
  });

  // PRD 18, F-15, design 19: Sign in (16.1), Stock (16.3) and the menu panel (13), Record a receipt (16.4), Change
  // password (16.2), Page not found and Order not found (16.34), and Not allowed (16.33, as a Seller).
  test('PRD 18, F-15: sign-in, Stock, the menu panel, receipt, change password, not found, not allowed', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const unit = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const flour = await api.post('/api/v1/items', { name: `Flour ${tag}`, type: 'RawMaterial', unitId: unit.id });
    await api.post('/api/v1/receipts', { itemId: flour.id, quantity: 1015.5, receiptDate: today() });

    await page.goto('/sign-in');
    await expectSignInScreen(page);
    await checkScreen(page, 'Sign in');

    await signInAs(page, request, ['Manager']);
    await expectLoaded(page);
    await checkScreen(page, 'Stock');
    await checkScreen(page, 'Stock, with the menu panel open', { prepare: openMenuPanel(page) });
    // The 200% zoom check with the panel open: its entries are the controls hidden behind Menu at 640 px.
    // The check above ends at 1280 px, where the app closes the panel (Frame.tsx). The browser reports that width change
    // on its next frame, so the test first waits for the close to happen: while the panel is open, Frame.tsx makes the
    // page behind it `inert` (not focusable, not clickable), so the attribute going away means the panel has closed.
    // Without this wait, the late close could land after the resize below and shut the panel the test just opened.
    await expect(page.locator('.main')).not.toHaveAttribute('inert');
    await page.setViewportSize({ width: 640, height: 360 });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const closeMenu = page.getByRole('button', { name: 'Close menu' });
    // Design 13: opening the panel moves focus to its Close menu button.
    await expect(closeMenu).toBeFocused();
    await expectReachableAt200PercentZoom(page, 'Stock, with the menu panel open');
    // The panel must still be open, or the zoom check above would have checked the page behind it instead.
    await expect(closeMenu).toBeVisible();
    // Back to the desktop size of every other check (the zoom check restores the size it found, 640 px here).
    await page.setViewportSize({ width: 1280, height: 720 });

    await open(page, '/receipts/new', 'Record a receipt');
    await pickerReady(page, 'Raw material');
    await checkScreen(page, 'Record a receipt');

    await open(page, '/change-password', 'Change your password');
    await checkScreen(page, 'Change password');

    await open(page, '/nowhere', 'Page not found');
    await checkScreen(page, 'Page not found');

    // F-12: a record that does not exist. The API's 404 brings the browser's own console line (decision #303).
    await open(page, '/production-orders/2147483647', 'Order not found');
    await browserChecks.expectRefusalLogged('/api/v1/production-orders/2147483647', 404);
    await checkScreen(page, 'Order not found');

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expectSignInScreen(page);
    await signInOnScreen(page, await createUser(request, ['Seller']));
    await open(page, '/users', 'Not allowed');
    await checkScreen(page, 'Not allowed');
  });

  // PRD 18, F-15: Production orders (16.5), New production order (16.6), an order Created (16.7), Send materials (16.8),
  // Complementary orders (16.11), Returns (16.14), a Pending return (16.16), New return (16.15), Notifications (16.17).
  test('PRD 18, F-15: production orders, send materials, complementary orders, returns, notifications', async ({ page, request }) => {
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const kg = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const bag = await api.post('/api/v1/units', { name: `Bag ${tag}` });
    const cheese = await api.post('/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: kg.id });
    const starch = await api.post('/api/v1/items', { name: `Potato starch ${tag}`, type: 'RawMaterial', unitId: kg.id });
    const product = await api.post('/api/v1/items', { name: `Shredded cheese 1 kg bag ${tag}`, type: 'FinishedProduct', unitId: bag.id });
    await api.put(`/api/v1/items/${product.id}/recipe`, {
      lines: [
        { itemId: cheese.id, amountPerUnit: 1 },
        { itemId: starch.id, amountPerUnit: 0.015 },
      ],
    });
    await api.post('/api/v1/receipts', { itemId: cheese.id, quantity: 1200, receiptDate: today() });
    await api.post('/api/v1/receipts', { itemId: starch.id, quantity: 50, receiptDate: today() });
    const order = await api.post('/api/v1/production-orders', { finishedProductId: product.id, orderedQuantity: 1000 });
    // Free leftover in production storage, then a Pending return of part of it (AC-22.1). It blocks only sends of this
    // test's own Potato starch (AC-15.11).
    await api.post('/api/v1/adjustments', { itemId: starch.id, location: 'ProductionStorage', quantity: 5, reason: `Close-out ${tag}` });
    const pendingReturn = await api.post('/api/v1/returns', { itemId: starch.id, quantity: 2, reason: `Close-out ${tag}` });

    await signInAs(page, request, ['Manager']);
    await open(page, '/production-orders', 'Production orders');
    await checkScreen(page, 'Production orders');
    await open(page, '/production-orders/new', 'New production order');
    await pickerReady(page, 'Finished product');
    await checkScreen(page, 'New production order');
    await open(page, `/production-orders/${order.number}`, `Order #${order.number} Created`);
    await checkScreen(page, 'Production order, Created');
    await open(page, `/production-orders/${order.number}/send`, `Send materials for order #${order.number}`);
    await checkScreen(page, 'Send materials');
    await open(page, '/complementary-orders', 'Complementary orders');
    await checkScreen(page, 'Complementary orders');
    await open(page, '/returns', 'Returns');
    await checkScreen(page, 'Returns');
    await open(page, `/returns/${pendingReturn.number}`, `Return #${pendingReturn.number} Pending`);
    await checkScreen(page, 'Return, Pending');
    await open(page, '/returns/new', 'New return');
    await pickerReady(page, 'Raw material');
    await checkScreen(page, 'New return');
    await open(page, '/notifications', 'Notifications');
    await checkScreen(page, 'Notifications');
  });

  // PRD 18, F-15: Customers (16.18), a customer (16.19), Add customer and Edit customer (16.20), Sales orders (16.21), a
  // sales order (16.23), New sales order (16.22).
  test('PRD 18, F-15: customers and sales orders', async ({ page, request }) => {
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const kg = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const cheese = await api.post('/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: kg.id });
    const flour = await api.post('/api/v1/items', { name: `Flour ${tag}`, type: 'RawMaterial', unitId: kg.id });
    await api.post('/api/v1/receipts', { itemId: cheese.id, quantity: 40, receiptDate: today() });
    const customerName = `Deli Norte ${tag}`;
    const customer = await api.post('/api/v1/customers', { name: customerName, notes: 'Deliveries before 10:00,\nask for the kitchen.' });
    const salesOrder = await api.post('/api/v1/sales-orders', {
      customerId: customer.id,
      customerReference: `PO-${tag}`,
      lines: [
        { itemId: cheese.id, quantity: 2.5 },
        { itemId: flour.id, quantity: 10 },
      ],
    });
    const label = `${customerName} (#${customer.id})`;

    await signInAs(page, request, ['Manager']);
    await open(page, '/customers', 'Customers');
    await checkScreen(page, 'Customers');
    await open(page, `/customers/${customer.id}`, `${label} Active`);
    await checkScreen(page, 'Customer');
    await open(page, '/customers/new', 'Add a customer');
    await checkScreen(page, 'Add customer');
    await open(page, `/customers/${customer.id}/edit`, `Edit ${label}`);
    await checkScreen(page, 'Edit customer');
    await open(page, '/sales-orders', 'Sales orders');
    await checkScreen(page, 'Sales orders');
    await open(page, `/sales-orders/${salesOrder.number}`, `Sales order #${salesOrder.number} Created`);
    await checkScreen(page, 'Sales order, Created');
    await open(page, '/sales-orders/new', 'New sales order');
    await pickerReady(page, 'Customer');
    await pickerReady(page, 'Item Line 1');
    await checkScreen(page, 'New sales order');
  });

  // PRD 18, F-15: Units (16.24), a unit (16.25), Items (16.26), an item with its recipe (16.28), Add item and Edit item
  // (16.27), Edit recipe (16.29), Users (16.30), Add user (16.31), a user (16.32).
  test('PRD 18, F-15: units, items, recipes and users', async ({ page, request }) => {
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const kg = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const bag = await api.post('/api/v1/units', { name: `Bag ${tag}` });
    const cheese = await api.post('/api/v1/items', { name: `Cheese ${tag}`, type: 'RawMaterial', unitId: kg.id });
    const productName = `Shredded cheese 1 kg bag ${tag}`;
    const product = await api.post('/api/v1/items', {
      name: productName,
      type: 'FinishedProduct',
      unitId: bag.id,
      description: 'Bagged for the restaurant trade.',
    });
    await api.put(`/api/v1/items/${product.id}/recipe`, { lines: [{ itemId: cheese.id, amountPerUnit: 1.02 }] });
    const user = await createUser(request, ['Warehouse', 'Seller']);
    const users = await api.get<{ items: { id: string; email: string }[]; totalCount: number }>('/api/v1/users?pageSize=100');
    // Newest first: the user made a moment ago is on the first page.
    const userId = users.items.find((row) => row.email === user.email)?.id ?? '';
    const productLabel = `${productName} (#${product.id})`;

    await signInAs(page, request, ['Manager']);
    await open(page, '/units', 'Units');
    await checkScreen(page, 'Units');
    await open(page, `/units/${kg.id}`, `Unit kg ${tag} (#${kg.id})`);
    await checkScreen(page, 'Unit');
    await open(page, '/items', 'Items');
    await checkScreen(page, 'Items');
    await open(page, `/items/${product.id}`, new RegExp(`^${productLabel.replace(/[()]/g, '\\$&')}`));
    await checkScreen(page, 'Item, with its recipe');
    await open(page, '/items/new', 'Add an item');
    await pickerReady(page, 'Unit');
    await checkScreen(page, 'Add item');
    await open(page, `/items/${product.id}/edit`, `Edit ${productLabel}`);
    await pickerReady(page, 'Unit');
    await checkScreen(page, 'Edit item');
    await open(page, `/items/${product.id}/recipe`, `Recipe of ${productLabel}`);
    await pickerReady(page, 'Raw material Line 1');
    await checkScreen(page, 'Edit recipe');
    await open(page, '/users', 'Users');
    await checkScreen(page, 'Users');
    await open(page, '/users/new', 'Add a user');
    await checkScreen(page, 'Add user');
    expect(userId, 'the new user is on the first page of Users').not.toBe('');
    await open(page, `/users/${userId}`, new RegExp(`^${user.email.replace(/\./g, '\\.')}`));
    await checkScreen(page, 'User');
  });
});
