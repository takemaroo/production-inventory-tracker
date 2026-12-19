/**
 * Users, the list and Add user, in a real browser (T-064; US-59: AC-59.1 to AC-59.3, AC-59.8; design 16.30, 16.31),
 * through the Release build of the API, in Edge and in Chrome. The test names the criteria it proves. The user's
 * detail (design 16.32) is tested in e2e/user-detail.spec.ts; here only its address is checked after Add user.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **No order is put in production**, so the spec runs in the ordinary `edge` and `chrome` projects, beside the other
 * specs (decision #324). Emails carry a random part, because every test of a run shares one database, and every
 * password is made up for this run, never a real one. Kept to one test (decision #311: two workers for the whole run).
 */
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { createUser, signInAs } from './support/session.ts';

/** Opens a screen from the main menu, in the app, so the session in memory is kept (AC-34.5). */
async function openFromMenu(page: Page, entry: string) {
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: entry }).click();
  await expect(page.getByRole('heading', { level: 1, name: entry })).toBeVisible();
}

/** The API's password policy message (design 7.1), shown word for word on a refusal (AC-59.3). */
const policyMessage =
  'Password must be at least 8 characters and include an upper-case letter, a lower-case letter and a digit.';

test.describe('Users (US-59, design 16.30 and 16.31)', () => {
  // AC-59.1: a Manager sees the Users list (email, roles, status in words, created), checked at the four sizes.
  // AC-59.2: Add user checks the empty form, different passwords and no role on screen without sending (accessibility
  // check at the four sizes with the messages shown); a user with two roles is added and their detail opens. AC-59.3:
  // a weak password and a taken email are refused word for word, both password fields emptied. AC-59.1 again: the new
  // user is listed with exactly the roles chosen, and no password is anywhere in the page. AC-59.8: a Seller has no
  // Users entry and typing the address gives Not allowed, with no user requested. Decision #343: a typed password is
  // never in an input's `value` attribute, while typing or after a failed on-screen check.
  test('PRD 18, AC-59.1 to AC-59.3, AC-59.8: list, add with checks and refusals, Not allowed', async ({
    page,
    request,
    browserChecks,
  }) => {
    const tag = randomBytes(4).toString('hex');
    const manager = await signInAs(page, request, ['Manager']);

    const main = page.getByRole('main');
    const title = main.getByRole('heading', { level: 1 });
    const messages = main.locator('.msg--error');
    const table = page.getByRole('table');

    // AC-59.1: the signed-in Manager is listed with their roles and status in words; Add user is offered.
    await openFromMenu(page, 'Users');
    const managerRow = table.getByRole('row').filter({ has: page.getByRole('link', { name: manager.email, exact: true }) });
    await expect(managerRow.getByRole('cell')).toHaveText([manager.email, 'Manager', 'Active', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/]);
    await expect(main.locator('.page-head .actions').getByRole('link')).toHaveText(['Add user']);
    await expectAccessibleAtEverySize(page, 'Users');

    // AC-59.2, design 16.31: the empty form is checked on screen, nothing sent.
    await main.getByRole('link', { name: 'Add user' }).click();
    await expect(title).toHaveText('Add a user');
    const email = page.getByLabel('Email');
    const password = page.getByLabel('Password', { exact: true });
    const again = page.getByLabel('Password again');
    const roles = page.getByRole('group', { name: 'Roles' });
    const addButton = main.getByRole('button', { name: 'Add user' });
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveAttribute('autocomplete', 'new-password');
    await expect(again).toHaveAttribute('autocomplete', 'new-password');
    await expect(roles.getByRole('checkbox')).toHaveCount(4);
    await addButton.click();
    await expect(messages).toHaveText('!Email is required.Password is required.At least one role is required.');
    await expect(messages).toBeFocused();

    // AC-59.2: different passwords and no role are checked on screen; nothing is sent.
    const newEmail = `new.user.${tag}@example.com`;
    const goodPassword = `Pw-${randomBytes(9).toString('base64url')}-Aa1`;
    await email.fill(newEmail);
    // Decision #343: typed key by key, the password stays out of the page markup: the input has no `value` attribute
    // (null or empty), only its live property holds the text.
    await password.pressSequentially(goodPassword);
    expect((await password.getAttribute('value')) ?? '', '#343: no password in the value attribute while typing').toBe('');
    await again.fill(`${goodPassword}x`);
    await addButton.click();
    await expect(messages).toHaveText('!The passwords do not match.At least one role is required.');
    await expect(page.locator('#passwordAgain-error')).toHaveText('The passwords do not match.');
    await expect(page.locator('#roles-error')).toHaveText('At least one role is required.');
    // Decision #343: a failed on-screen check keeps what was typed (#262 a), but still not in the markup: the fields
    // hold their text, and neither attribute nor the saved page (what "Save page as" writes) contains it.
    await expect(password).toHaveValue(goodPassword);
    await expect(again).toHaveValue(`${goodPassword}x`);
    expect((await password.getAttribute('value')) ?? '', '#343: password attribute after the check').toBe('');
    expect((await again.getAttribute('value')) ?? '', '#343: second password attribute after the check').toBe('');
    expect(await page.content(), '#343: the page markup after the check').not.toContain(goodPassword);
    await expectAccessibleAtEverySize(page, 'Add user, with the checks shown');
    expect(
      browserChecks.requests.filter((line) => line.startsWith('POST ') && line.endsWith('/api/v1/users')),
      'add-user requests after the checks',
    ).toEqual([]);

    // AC-59.3: a password the policy refuses; the message word for word, both passwords emptied, email and roles kept.
    await password.fill('weak');
    await again.fill('weak');
    await roles.getByRole('checkbox', { name: 'Seller' }).check();
    await roles.getByRole('checkbox', { name: 'Warehouse' }).check();
    await addButton.click();
    await expect(messages).toHaveText(`!Nothing was changed.${policyMessage}`);
    await expect(messages).toBeFocused();
    await expect(page.locator('#password-error')).toHaveText(policyMessage);
    await browserChecks.expectRefusalLogged('/api/v1/users', 400);
    await expect(password).toHaveValue('');
    await expect(again).toHaveValue('');
    await expect(email).toHaveValue(newEmail);
    await expect(roles.getByRole('checkbox', { name: 'Seller' })).toBeChecked();

    // AC-59.3 (AC-03.2): an email already taken (the signed-in Manager's own) is refused; both passwords emptied, and
    // the password typed is nowhere in the page.
    await email.fill(manager.email);
    await password.fill(goodPassword);
    await again.fill(goodPassword);
    await addButton.click();
    await expect(messages).toHaveText('!Nothing was changed.A user with this email already exists.');
    await browserChecks.expectRefusalLogged('/api/v1/users', 409);
    await expect(password).toHaveValue('');
    await expect(again).toHaveValue('');
    expect(await page.content()).not.toContain(goodPassword);

    // AC-59.2: the new user is added with Warehouse and Seller; their detail opens (T-065 builds it), and the
    // address and page hold no password.
    await email.fill(newEmail);
    await password.fill(goodPassword);
    await again.fill(goodPassword);
    await addButton.click();
    await expect(page).toHaveURL(/\/users\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(page.url()).not.toContain(goodPassword);
    expect(await page.content()).not.toContain(goodPassword);

    // AC-59.1, AC-59.2: listed, active, with exactly the roles chosen, in role order.
    await openFromMenu(page, 'Users');
    const newRow = table.getByRole('row').filter({ has: page.getByRole('link', { name: newEmail, exact: true }) });
    await expect(newRow.getByRole('cell')).toHaveText([newEmail, 'Warehouse, Seller', 'Active', /\d{2}:\d{2}$/]);
    expect(await page.content()).not.toContain(goodPassword);

    // AC-59.8, F-11: a Seller has no Users entry; typing the address gives Not allowed, and no user is requested.
    await page.getByRole('button', { name: 'Sign out' }).click();
    const seller = await createUser(request, ['Seller']);
    const userReadsBefore = browserChecks.requests.filter((line) => line.includes('/api/v1/users')).length;
    await page.goto('/users');
    await page.getByLabel('Email').fill(seller.email);
    await page.getByLabel('Password').fill(seller.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Not allowed' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Users' })).toHaveCount(0);
    expect(browserChecks.requests.filter((line) => line.includes('/api/v1/users')).length, 'user requests').toBe(
      userReadsBefore,
    );
  });
});
