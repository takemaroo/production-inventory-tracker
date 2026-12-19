/**
 * Close-out check 1, sales half (T-066): AC-37.1's customer, customer notes and item through every customer and sales
 * order screen where they appear, through the Release build of the API, in Edge and in Chrome (US-37, AC-37.1, AC-37.8;
 * design 12.8). The production half, which needs an order in production, is safe-text-production.sends-orders.spec.ts;
 * close-out/safeText.ts explains the test data and the checks.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: no Content-Security-Policy violation (an
 * inline handler or script made from the data would be refused and reported), no console error, and no request to
 * another origin (AC-37.8). No production order is sent, so the spec runs in the ordinary `edge` and `chrome` projects.
 */
import { randomBytes } from 'node:crypto';
import { expect, test } from '../support/fixtures.ts';
import { signInAs } from '../support/session.ts';
import { expectLoaded, managerApi, openInApp, screenTitle, today } from './closeOut.ts';
import {
  expectNoPayloadRequests,
  expectPickerOffers,
  expectShownAsText,
  findOrCreate,
  pageHolding,
  payloads,
  watchForDialogs,
} from './safeText.ts';

test.describe('Close-out: safe text on the sales screens (AC-37.1)', () => {
  // AC-37.1: "Every text from the API is shown as plain text [...] Test data: an item named <img src=x onerror=alert(1)>,
  // a customer named </script><script>alert(1)</script>, customer notes <b>bold</b> & 'quote' [...]. On every screen
  // where they appear, the characters show exactly as typed, no dialog opens, nothing is bold, nothing is a link, and
  // the browser makes no request to any other address." Here: Customers, the customer, Edit customer with its banner,
  // the deactivate dialog, Sales orders with its customer filter, the sales order, its Ship and Cancel dialogs, and New
  // sales order's two pickers. AC-37.8: requests to the front end's own address only.
  test('AC-37.1, AC-37.8: the customer, its notes and the item are text on every customer and sales order screen', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const api = await managerApi(request);
    const unit = await api.post('/api/v1/units', { name: `kg ${tag}` });
    const itemId = await findOrCreate(request, '/api/v1/items', '/api/v1/items?type=RawMaterial', {
      name: payloads.item,
      type: 'RawMaterial',
      unitId: unit.id,
    });
    const customerId = await findOrCreate(request, '/api/v1/customers', '/api/v1/customers', { name: payloads.customer, notes: payloads.notes });
    // The notes as the PRD gives them, whoever made the customer (PUT replaces both fields, design 5.11).
    await api.put(`/api/v1/customers/${customerId}`, { name: payloads.customer, notes: payloads.notes });
    await api.post('/api/v1/receipts', { itemId, quantity: 10, receiptDate: today() });
    const salesOrder = await api.post('/api/v1/sales-orders', {
      customerId,
      customerReference: `PO-${tag}`,
      lines: [{ itemId, quantity: 1 }],
    });
    const customerLabel = `${payloads.customer} (#${customerId})`;

    const dialogs = watchForDialogs(page);
    await signInAs(page, request, ['Manager']);
    const main = page.getByRole('main');
    const banner = page.locator('.msg--success .msg__body');

    // Customers, on the page that holds the customer (the shared database grows during the run; F-6).
    const customersPage = await pageHolding<{ id: number }>(api, '/api/v1/customers', (row) => row.id === customerId);
    await openInApp(page, `/customers?page=${customersPage}`);
    await expect(screenTitle(page)).toHaveText('Customers');
    await expectShownAsText(page, 'Customers', [customerLabel], dialogs);

    // The customer: name, id and notes.
    await openInApp(page, `/customers/${customerId}`);
    await expect(screenTitle(page)).toContainText(customerLabel);
    await expectShownAsText(page, 'Customer', [customerLabel, payloads.notes], dialogs);
    expect(await page.title(), 'the document title (design 12.8)').toContain(customerLabel);

    // F-5 dialog titles mix fixed words with the name (design 12.8): opened, checked, closed with Go back.
    await main.getByRole('button', { name: 'Deactivate customer' }).click();
    const deactivate = page.getByRole('dialog');
    await expect(deactivate.getByRole('heading', { level: 2 })).toContainText(customerLabel);
    await expectShownAsText(page, 'Customer, the deactivate dialog', [customerLabel], dialogs);
    await deactivate.getByRole('button', { name: 'Go back' }).click();
    await expect(deactivate).toHaveCount(0);

    // Edit customer: the fields hold the stored text exactly (AC-37.3, design 12.8); saving shows it in the banner.
    await main.getByRole('link', { name: 'Edit customer' }).click();
    await expect(screenTitle(page)).toContainText(customerLabel);
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(payloads.customer);
    await expect(page.getByRole('textbox', { name: 'Notes (optional)' })).toHaveValue(payloads.notes);
    await expectShownAsText(page, 'Edit customer', [customerLabel], dialogs);
    await main.getByRole('button', { name: 'Save customer' }).click();
    await expect(banner).toHaveText(`Saved customer ${customerLabel}.`);
    await expectShownAsText(page, 'Customer, after saving', [customerLabel, payloads.notes], dialogs);

    // Sales orders, at the page that holds the order (newest first; `pageHolding` asks the API which page), and the
    // customer filter's picker.
    const salesPage = await pageHolding<{ number: number }>(api, '/api/v1/sales-orders', (row) => row.number === salesOrder.number);
    await openInApp(page, `/sales-orders?page=${salesPage}`);
    await expect(screenTitle(page)).toHaveText('Sales orders');
    await expectLoaded(page);
    await expectShownAsText(page, 'Sales orders', [customerLabel], dialogs);
    await expectPickerOffers(page, 'Customer', 'alert', [customerLabel]);
    await expectPickerOffers(page, 'Item', 'onerror', [payloads.item]);
    await expectShownAsText(page, 'Sales orders, after the filter pickers', [customerLabel], dialogs);

    // The sales order: customer, line item; then the Ship and Cancel dialogs, which name the customer.
    await openInApp(page, `/sales-orders/${salesOrder.number}`);
    await expect(screenTitle(page)).toContainText(`Sales order #${salesOrder.number}`);
    await expectLoaded(page);
    await expectShownAsText(page, 'Sales order', [customerLabel, payloads.item], dialogs);
    for (const action of ['Ship', 'Cancel sales order']) {
      await main.locator('.page-head .actions').getByRole('button', { name: action, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { level: 2 })).toContainText(customerLabel);
      await expectShownAsText(page, `Sales order, the ${action} dialog`, [customerLabel], dialogs);
      await dialog.getByRole('button', { name: 'Go back' }).click();
      await expect(dialog).toHaveCount(0);
    }

    // New sales order: both pickers offer the records with their text as typed (F-13, F-10).
    await openInApp(page, '/sales-orders/new');
    await expect(screenTitle(page)).toHaveText('New sales order');
    await expectPickerOffers(page, 'Customer', 'alert', [customerLabel]);
    await expectPickerOffers(page, 'Item Line 1', 'onerror', [payloads.item]);
    await expectShownAsText(page, 'New sales order', [], dialogs);

    expectNoPayloadRequests(browserChecks);
  });
});
