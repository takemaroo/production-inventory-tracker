/**
 * Signing in for the end-to-end tests (T-044): people to sign in as, made through the API, and the sign-in itself,
 * done on the sign-in screen as a person would.
 *
 * **Users through the API.** The throwaway database starts with one user, the first Manager, created by the API from
 * ADMIN_EMAIL and ADMIN_PASSWORD (US-02; e2e/support/start-api.ts). {@link createUser} signs in as that Manager and
 * adds a user with the roles a test needs, with `POST /api/v1/users` (design 5.2), just as a Manager would. Every
 * user gets a new, random email, so tests running at the same time, in Edge and in Chrome, never share one.
 *
 * These API calls use Playwright's `APIRequestContext` (the `request` fixture): a plain HTTP client with the run's
 * base address. It is not the browser, so its requests are not part of the browser's network log of AC-37.8.
 */
import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from './fixtures.ts';
import { requiredVariable, runVariables } from './runSettings.ts';

/** The four roles (design 7.1), as the API names them. */
export type Role = 'Warehouse' | 'Production' | 'Manager' | 'Seller';

/** A user the tests can sign in as. */
export interface TestUser {
  readonly email: string;
  readonly password: string;
  readonly roles: readonly Role[];
}

/** The first Manager of the throwaway database, made up by the runner for this run (e2e/support/testRun.ts). */
export function firstManager(): TestUser {
  return {
    email: requiredVariable(runVariables.adminEmail),
    password: requiredVariable(runVariables.adminPassword),
    roles: ['Manager'],
  };
}

/**
 * Signs in through the API (`POST /api/v1/auth/sign-in`, design 5.1) and returns the `Authorization` header value for
 * later requests. Fails the test with the status if the API refuses.
 */
export async function apiSignIn(request: APIRequestContext, user: TestUser): Promise<string> {
  const response = await request.post('/api/v1/auth/sign-in', { data: { email: user.email, password: user.password } });
  expect(response.status(), `signing in ${user.email} through the API`).toBe(200);
  const body = (await response.json()) as { accessToken: string };
  return `Bearer ${body.accessToken}`;
}

/**
 * Adds a user with the given roles, as the first Manager (`POST /api/v1/users`, design 5.2), and returns them. The
 * password meets the API's policy (at least 8 characters, upper and lower case, a digit) whatever the random part is.
 */
export async function createUser(request: APIRequestContext, roles: readonly Role[]): Promise<TestUser> {
  const managerToken = await apiSignIn(request, firstManager());
  const name = `${roles.join('-').toLowerCase()}.${randomBytes(6).toString('hex')}`;
  const user: TestUser = {
    email: `${name}@example.com`,
    password: `Pw-${randomBytes(12).toString('base64url')}-Aa1`,
    roles,
  };
  const response = await request.post('/api/v1/users', {
    headers: { Authorization: managerToken },
    data: { email: user.email, password: user.password, roles },
  });
  expect(response.status(), `adding the user ${user.email} through the API`).toBe(201);
  return user;
}

/**
 * Signs in on the sign-in screen (design 16.1) as the user, the way a person does: the Email and Password fields
 * found by their labels, then the "Sign in" button. Waits until Stock, the screen after sign-in (AC-34.2), shows.
 * The page must already show the sign-in screen.
 */
export async function signInOnScreen(page: Page, user: TestUser): Promise<void> {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible();
}

/**
 * Makes a user with the roles, opens the sign-in screen and signs in, ending on Stock (AC-34.2). The usual start of a
 * test: `const user = await signInAs(page, request, ['Warehouse']);`.
 */
export async function signInAs(page: Page, request: APIRequestContext, roles: readonly Role[]): Promise<TestUser> {
  const user = await createUser(request, roles);
  await page.goto('/sign-in');
  await signInOnScreen(page, user);
  return user;
}

/** Expects the sign-in screen (design 16.1): its heading and its form, and no frame (no "Sign out"). */
export async function expectSignInScreen(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
}
