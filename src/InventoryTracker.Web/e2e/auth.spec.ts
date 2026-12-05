/**
 * Change password in a real browser (T-045; US-35, design 16.2), through the Release build of the API, in Edge and in
 * Chrome (the two projects of playwright.config.ts). The sign-in screen of the same area is covered by
 * e2e/thin-slice.spec.ts. Each test names the criterion it proves.
 *
 * Every test here also runs the browser checks of e2e/support/fixtures.ts: it fails on any Content-Security-Policy
 * violation (AC-37.5), console error, or request to another origin (AC-37.8). The one console line a refused change
 * brings, which the browser writes by itself, is named with `browserChecks.expectRefusalLogged` (decision #303).
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test, type BrowserChecks } from './support/fixtures.ts';
import { apiSignIn, expectSignInScreen, signInAs, signInOnScreen, type TestUser } from './support/session.ts';

/** The API's address for the change (design 5.1), as the browser's network log writes it. */
const changePasswordPath = '/api/v1/auth/change-password';

/** A new password that meets the API's policy (8 or more characters, upper and lower case, a digit). */
function newPassword(): string {
  return `New-${randomBytes(9).toString('base64url')}-Bb2`;
}

/** Opens Change password the way a person does: the header's "Change password" link (desktop width, design 12.2). */
async function openChangePassword(page: Page): Promise<void> {
  await page.getByRole('banner').getByRole('link', { name: 'Change password' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Change your password' })).toBeVisible();
  await expect(page).toHaveURL(/\/change-password$/);
}

/** Fills the three fields of design 16.2 and presses "Change password". */
async function sendChange(page: Page, current: string, next: string, again: string): Promise<void> {
  await page.getByLabel('Current password').fill(current);
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByLabel('New password again').fill(again);
  await page.getByRole('main').getByRole('button', { name: 'Change password' }).click();
}

/** How many change-password requests the browser has sent so far. */
function changeRequests(checks: BrowserChecks): number {
  return checks.requests.filter((line) => line.startsWith('POST ') && line.endsWith(changePasswordPath)).length;
}

/** AC-35.3: the API still accepts this password for the user (a sign-in through the API answers 200). */
async function expectPasswordWorks(request: APIRequestContext, user: TestUser, password: string): Promise<void> {
  await apiSignIn(request, { ...user, password });
}

test.describe('Change password (US-35, design 16.2)', () => {
  // PRD section 18 (no critical or serious finding), F-15 and design 19 (the four sizes), architecture 18: the form
  // empty, and the form with a refusal shown (the error box, the red field border and the message under the field).
  test('PRD 18 and F-15: Change password passes the accessibility check at every size, empty and refused', async ({
    page,
    request,
    browserChecks,
  }) => {
    const user = await signInAs(page, request, ['Seller']);
    await openChangePassword(page);
    await expectAccessibleAtEverySize(page, 'Change password');

    await sendChange(page, `Wrong-${user.password}`, newPassword(), 'Something-else1');
    // AC-35.2: the check on screen, nothing sent.
    await expect(page.locator('#newPasswordAgain-error')).toHaveText('The new passwords do not match.');
    await expectAccessibleAtEverySize(page, 'Change password, with a check failed');

    const next = newPassword();
    await sendChange(page, `Wrong-${user.password}`, next, next);
    await expect(page.locator('#currentPassword-error')).toHaveText('Current password is incorrect.');
    await browserChecks.expectRefusalLogged(changePasswordPath, 400);
    await expectAccessibleAtEverySize(page, 'Change password, refused');
  });

  // AC-35.2: "When the two new passwords differ, the form shows 'The new passwords do not match.' and sends nothing."
  // AC-35.3: "A wrong current password shows 'Current password is incorrect.' next to the current password field [...]
  // all three fields are emptied and the password is unchanged." AC-35.1: "When the two new passwords match and the API
  // accepts the change, the sign-in screen opens with 'Password changed. Sign in with your new password.'"
  test(
    'AC-35.2, AC-35.3, AC-35.1: a mismatch sends nothing, a wrong current password is refused, ' +
      'then the change ends at sign-in',
    async ({ page, request, browserChecks }) => {
      const user = await signInAs(page, request, ['Warehouse']);
      await openChangePassword(page);
      const next = newPassword();
      const messageArea = page.locator('.msg--error');

      // AC-35.2: different new entries; nothing is sent, the input stays, and focus is on the message area
      // (design 12.4).
      await sendChange(page, user.password, next, `${next}x`);
      await expect(messageArea).toHaveText('!The new passwords do not match.');
      await expect(messageArea).toBeFocused();
      await expect(page.getByLabel('New password again')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByLabel('Current password')).toHaveValue(user.password);
      expect(changeRequests(browserChecks), 'change-password requests after the mismatch').toBe(0);

      // AC-35.3: a wrong current password; the refusal after "Nothing was changed.", the message under the field, all
      // three fields emptied, focus on the message area.
      await sendChange(page, `Wrong-${user.password}`, next, next);
      await expect(messageArea).toHaveText('!Nothing was changed.Current password is incorrect.');
      await expect(page.locator('#currentPassword-error')).toHaveText('Current password is incorrect.');
      await expect(page.getByLabel('Current password')).toHaveAttribute('aria-invalid', 'true');
      // Design 17.5, 19: the message starts with "Error:". The stylesheet draws the prefix (`.error::before`), and the
      // browser includes it in the field's accessible description, as a screen reader gets it.
      await expect(page.getByLabel('Current password')).toHaveAccessibleDescription(
        'Error: Current password is incorrect.',
      );
      for (const label of ['Current password', 'New password again']) {
        await expect(page.getByLabel(label)).toHaveValue('');
      }
      await expect(page.getByLabel('New password', { exact: true })).toHaveValue('');
      await expect(messageArea).toBeFocused();
      await browserChecks.expectRefusalLogged(changePasswordPath, 400);
      expect(changeRequests(browserChecks), 'change-password requests after the refusal').toBe(1);
      // "the password is unchanged": the old password still signs in.
      await expectPasswordWorks(request, user, user.password);

      // AC-35.1: the right current password and matching new entries. The change ends every session (AC-04.1), so the
      // sign-in screen opens with the message, at /sign-in?ended=password-changed.
      await sendChange(page, user.password, next, next);
      await expectSignInScreen(page);
      await expect(page.getByRole('status')).toHaveText('iPassword changed. Sign in with your new password.');
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/sign-in?ended=password-changed');
      expect(changeRequests(browserChecks), 'change-password requests in all').toBe(2);

      // The new password signs in on screen, and the old one no longer does.
      await signInOnScreen(page, { ...user, password: next });
      const oldPassword = await request.post('/api/v1/auth/sign-in', {
        data: { email: user.email, password: user.password },
      });
      expect(oldPassword.status(), 'signing in with the old password').toBe(401);
    },
  );
});
