/**
 * User, the detail (T-065; US-59: AC-59.4, AC-59.5, AC-59.7; design 16.32), in a real browser, through the Release
 * build of the API, in Edge and in Chrome. The test names the criteria it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The refusals the path shows on purpose
 * bring the browser's own console line, which is named with `expectRefusalLogged` (decision #303).
 *
 * **No order is put in production**, so the spec runs in the ordinary `edge` and `chrome` projects, beside the other
 * specs (decision #324). Every person is made for this run with a random email, because every test of a run shares one
 * database, and every password is made up for this run, never a real one. AC-59.6 (the last active Manager) cannot be
 * shown here: the run's first Manager stays active for every other spec, so it is proven by the component tests
 * (src/screens/users/UserScreen.test.tsx). Kept to one test (decision #311: two workers for the whole run).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { createUser, signInAs, type TestUser } from './support/session.ts';

/** The API's password policy message (design 7.1), shown word for word on a refusal (AC-59.7). */
const policyMessage =
  'Password must be at least 8 characters and include an upper-case letter, a lower-case letter and a digit.';

test.describe('User detail (US-59, design 16.32)', () => {
  // AC-59.4: no role ticked is checked on screen; the roles change after the dialog, with the banner. AC-59.7: different
  // passwords are checked on screen; a weak password is refused in the dialog with both fields emptied; a new password
  // is set and works at the API; decision #343: no typed password in an input's `value` attribute or the page markup.
  // AC-59.5: the user is deactivated (their sign-in then fails) and reactivated. AC-59.7 on the own detail: the Change
  // password line replaces the fields. AC-59.5 on the own account: the warning, then the session ends at the sign-in
  // screen through the 401. Accessibility at the four sizes on the detail and with a dialog open.
  test('PRD 18, AC-59.4, AC-59.5, AC-59.7: roles, password, access, and one\'s own account', async ({
    page,
    request,
    browserChecks,
  }) => {
    const manager = await signInAs(page, request, ['Manager']);
    const target = await createUser(request, ['Warehouse', 'Production']);

    const main = page.getByRole('main');
    const title = main.getByRole('heading', { level: 1 });
    const banner = main.locator('.msg--success .msg__body');
    const dialog = page.getByRole('dialog');
    const rolesPanel = page.getByRole('region', { name: 'Roles' });
    const passwordPanel = page.getByRole('region', { name: 'Password' });
    const accessPanel = page.getByRole('region', { name: 'Access' });
    const facts = page.locator('.facts > div dd');

    // Opened from the Users list, in the app, so the session in memory is kept (AC-34.5).
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Users' }).click();
    await page.getByRole('link', { name: target.email, exact: true }).click();
    await expect(title).toHaveText(`${target.email} Active`);
    const targetPath = new URL(page.url()).pathname;
    await expect(facts).toHaveText(['Warehouse, Production', 'Active', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/]);
    await expectAccessibleAtEverySize(page, 'User detail');

    // AC-59.4: no role ticked is checked on screen; nothing opens or is sent.
    const box = (role: string) => rolesPanel.getByRole('checkbox', { name: role });
    await box('Warehouse').uncheck();
    await box('Production').uncheck();
    await rolesPanel.getByRole('button', { name: 'Save roles' }).click();
    await expect(rolesPanel.locator('.msg--error')).toHaveText('!At least one role is required.');
    await expect(dialog).toHaveCount(0);

    // AC-59.4: Warehouse and Seller, confirmed in the dialog (checked at the four sizes while open).
    await box('Seller').check();
    await box('Warehouse').check();
    await rolesPanel.getByRole('button', { name: 'Save roles' }).click();
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(
      `Change the roles of ${target.email} to Warehouse and Seller?`,
    );
    await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused();
    await expectAccessibleAtEverySize(page, 'User detail, Change roles dialog');
    await dialog.getByRole('button', { name: 'Change roles' }).click();
    await expect(banner).toHaveText(
      'The new roles apply from this user\'s next sign-in. To remove access now, deactivate the user.',
    );
    await expect(facts.first()).toHaveText('Warehouse, Seller');

    // AC-59.7: different entries are checked on screen. Decision #343: typed key by key, the password stays out of
    // the markup, while typing and after the failed check.
    const newPassword = passwordPanel.getByLabel('New password', { exact: true });
    const again = passwordPanel.getByLabel('New password again');
    const setButton = passwordPanel.getByRole('button', { name: 'Set password' });
    await expect(newPassword).toHaveAttribute('type', 'password');
    await expect(newPassword).toHaveAttribute('autocomplete', 'new-password');
    await expect(again).toHaveAttribute('autocomplete', 'new-password');
    const goodPassword = `Pw-${randomBytes(9).toString('base64url')}-Aa1`;
    await newPassword.pressSequentially(goodPassword);
    expect((await newPassword.getAttribute('value')) ?? '', '#343: no password in the value attribute while typing').toBe('');
    await again.fill(`${goodPassword}x`);
    await setButton.click();
    await expect(passwordPanel.locator('.msg--error')).toHaveText('!The passwords do not match.');
    await expect(newPassword).toHaveValue(goodPassword);
    expect((await newPassword.getAttribute('value')) ?? '', '#343: password attribute after the check').toBe('');
    expect((await again.getAttribute('value')) ?? '', '#343: second password attribute after the check').toBe('');
    expect(await page.content(), '#343: the page markup after the check').not.toContain(goodPassword);
    await expect(dialog).toHaveCount(0);

    // AC-59.7: a weak password is refused in the dialog with the policy message; both fields are emptied.
    await newPassword.fill('weak');
    await again.fill('weak');
    await setButton.click();
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(`Set a new password for ${target.email}?`);
    await dialog.getByRole('button', { name: 'Set password' }).click();
    await expect(dialog.locator('.msg--error')).toHaveText(`!Nothing was changed.${policyMessage}`);
    await browserChecks.expectRefusalLogged(`/api/v1${targetPath}/password`, 400);
    await expect(newPassword).toHaveValue('');
    await expect(again).toHaveValue('');
    await dialog.getByRole('button', { name: 'Go back' }).click();
    // Design 12.5: copied to the screen's message area on Go back (the panel's own area holds only its checks).
    await expect(main.locator('.msg--error')).toHaveText(`!Nothing was changed.${policyMessage}`);

    // AC-59.7: the new password is set, both fields emptied, and it works at the API; the old one no longer does.
    await newPassword.fill(goodPassword);
    await again.fill(goodPassword);
    await setButton.click();
    await dialog.getByRole('button', { name: 'Set password' }).click();
    await expect(banner).toHaveText('Password set. Tell the user to sign in with it and change it.');
    await expect(newPassword).toHaveValue('');
    await expect(again).toHaveValue('');
    expect(page.url()).not.toContain(goodPassword);
    expect(await page.content()).not.toContain(goodPassword);
    const withNewPassword: TestUser = { ...target, password: goodPassword };
    expect(await signInStatus(request, withNewPassword), 'signing in with the new password').toBe(200);
    expect(await signInStatus(request, target), 'signing in with the old password').toBe(401);

    // AC-59.5: deactivated after the dialog (red confirm): Inactive, and their sign-in is refused; then reactivated.
    await expect(accessPanel).toContainText(
      'Deactivating signs this user out at once and stops every sign-in until a Manager reactivates the account.',
    );
    await accessPanel.getByRole('button', { name: 'Deactivate user' }).click();
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(`Deactivate ${target.email}?`);
    await expect(dialog).not.toContainText('You will be signed out at once.');
    await dialog.getByRole('button', { name: 'Deactivate user' }).click();
    await expect(banner).toHaveText(`User ${target.email} is now Inactive.`);
    await expect(title).toHaveText(`${target.email} Inactive`);
    expect(await signInStatus(request, withNewPassword), 'signing in while inactive').toBe(401);
    await accessPanel.getByRole('button', { name: 'Reactivate user' }).click();
    await dialog.getByRole('button', { name: 'Reactivate user' }).click();
    await expect(banner).toHaveText(`User ${target.email} is now Active.`);
    expect(await signInStatus(request, withNewPassword), 'signing in after reactivating').toBe(200);

    // AC-59.7: on the Manager's own detail, the Change password line replaces the password fields.
    await page.getByRole('link', { name: 'Back to users' }).click();
    await page.getByRole('link', { name: manager.email, exact: true }).click();
    await expect(title).toHaveText(`${manager.email} Active`);
    const ownPath = new URL(page.url()).pathname;
    await expect(passwordPanel).toHaveText('PasswordTo change your own password, use Change password.');
    await expect(passwordPanel.getByRole('link', { name: 'Change password' })).toHaveAttribute('href', '/change-password');
    await expect(page.locator('input[type="password"]')).toHaveCount(0);

    // AC-59.5: deactivating one's own account warns, then the next request is answered 401 and the sign-in screen
    // opens with the session-ended message (AC-34.6, design 12.3).
    await accessPanel.getByRole('button', { name: 'Deactivate user' }).click();
    await expect(dialog.locator('.dialog__body p')).toHaveText(
      'They are signed out at once and cannot sign in until the account is reactivated. You can reactivate it later. ' +
        'You will be signed out at once.',
    );
    await dialog.getByRole('button', { name: 'Deactivate user' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByText('Your sign-in is missing or has expired. Sign in again.')).toBeVisible();
    await browserChecks.expectRefusalLogged(`/api/v1${ownPath}`, 401);
    expect(await signInStatus(request, manager), 'the deactivated Manager signing in').toBe(401);
  });
});

/** Signs in through the API (`POST /api/v1/auth/sign-in`, design 5.1) and returns the status, 200 or 401. */
async function signInStatus(request: APIRequestContext, user: TestUser): Promise<number> {
  const response = await request.post('/api/v1/auth/sign-in', { data: { email: user.email, password: user.password } });
  return response.status();
}
