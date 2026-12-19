/**
 * Helpers shared by the close-out specs (T-066): opening a screen inside the running app, the 200% zoom check of PRD
 * section 18, and requests as the first Manager. Only files named *.spec.ts are tests (playwright.config.ts), so this
 * file is a helper, like those in e2e/support/.
 */
import type { APIRequestContext, Page, Request } from '@playwright/test';
import { expectAccessibleAtEverySize, waitForStillPage, type AccessibilityOptions } from '../support/accessibility.ts';
import { expect, test } from '../support/fixtures.ts';
import { apiSignIn, firstManager } from '../support/session.ts';

/**
 * Opens a screen address inside the running app, without loading a new page, as following a link does.
 *
 * Why not `page.goto`: the token lives only in the page's memory (AC-34.5), so loading the address anew always shows
 * the sign-in screen. A React Router link changes the address with the browser's History API (`history.pushState`)
 * and React Router then draws the screen for it. Here the test does the same: it changes the address, then fires the
 * `popstate` event, the one the browser fires for Back and Forward, which React Router listens to. The session is kept.
 *
 * It is not exactly a link. React Router sees a POP (a Back or Forward) to a history entry that holds no router state,
 * so `location.key` is "default" on every call. Frame.tsx keys the menu panel on that key, so a panel opened between
 * two calls would not close as it does after a real link. The helper also never checks that a link's address is right:
 * real clicks in the screen specs cover links.
 */
export async function openInApp(page: Page, address: string): Promise<void> {
  trackApiRequests(page);
  await page.evaluate((target) => {
    window.history.pushState(null, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, address);
  await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === address);
}

/** The screen's h1 inside the main area. */
export function screenTitle(page: Page) {
  return page.getByRole('main').getByRole('heading', { level: 1 });
}

// The API requests each page has sent and not yet had answered (see trackApiRequests).
const unanswered = new WeakMap<Page, Set<Request>>();

/**
 * Starts counting a page's API requests that have not been answered yet, once per page. Playwright reports every
 * request the page sends (`request`) and its end (`requestfinished`, or `requestfailed`).
 */
function trackApiRequests(page: Page): void {
  if (unanswered.has(page)) {
    return;
  }
  const open = new Set<Request>();
  unanswered.set(page, open);
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) {
      open.add(request);
    }
  });
  page.on('requestfinished', (request) => open.delete(request));
  page.on('requestfailed', (request) => open.delete(request));
}

/**
 * Waits until the screen has its data: every API request it sent has been answered (checked twice, 100 ms apart, so a
 * request sent right after an answer, such as a picker's next page, is seen), and no "Loading ..." line is shown in the
 * main area (design 12.9, 12.11). A screen's title shows at once, before its data, so the title alone does not say the
 * data is there; and the "Loading ..." line itself only appears after 300 ms.
 */
export async function expectLoaded(page: Page): Promise<void> {
  const open = unanswered.get(page);
  if (open !== undefined) {
    await expect
      .poll(async () => {
        if (open.size > 0) {
          return false;
        }
        await page.waitForTimeout(100);
        return open.size === 0;
      }, { message: 'the screen\'s API requests are answered' })
      .toBe(true);
  }
  await expect(page.getByRole('main').getByText(/^Loading .+…$/)).toHaveCount(0);
}

/** Today in UTC, "2026-12-19": a receipt date may not be later than today in UTC (AC-09.2). */
export const today = () => new Date().toISOString().slice(0, 10);

/** Requests as the first Manager, each checking its status. */
export interface ManagerApi {
  post<T = { id: number; number: number }>(path: string, data?: object, status?: number): Promise<T>;
  put<T = { id: number }>(path: string, data: object, status?: number): Promise<T>;
  get<T>(path: string): Promise<T>;
}

/** Signs in through the API as the first Manager and returns {@link ManagerApi} with that token. */
export async function managerApi(request: APIRequestContext): Promise<ManagerApi> {
  const headers = { Authorization: await apiSignIn(request, firstManager()) };
  return {
    async post<T>(path: string, data?: object, status = 201) {
      const response = await request.post(path, { headers, data });
      // On a wrong status the API's own message is the most useful part of the failure.
      const body = await response.text();
      expect(response.status(), `POST ${path}: ${body.slice(0, 300)}`).toBe(status);
      return (body === '' ? undefined : JSON.parse(body)) as T;
    },
    async put<T>(path: string, data: object, status = 200) {
      const response = await request.put(path, { headers, data });
      const body = await response.text();
      expect(response.status(), `PUT ${path}: ${body.slice(0, 300)}`).toBe(status);
      return JSON.parse(body) as T;
    },
    async get<T>(path: string) {
      const response = await request.get(path, { headers });
      expect(response.status(), `GET ${path}`).toBe(200);
      return (await response.json()) as T;
    },
  };
}

/**
 * PRD section 18: "At 200% browser zoom on a 1280 by 720 window every text and every control can still be reached; wide
 * tables may scroll sideways inside their own area." At 200% the browser lays the page out in 640 by 360 CSS pixels
 * (design 19), so the window is set to that size, as the accessibility check's fourth size does
 * (e2e/support/accessibility.ts, which also checks that the page itself never scrolls sideways).
 *
 * Then every control the page shows (links, buttons, fields, the focusable table frames) is reached the way a keyboard
 * user reaches it: it is given the focus, which makes the browser scroll it into view, page and table frame alike. It
 * counts as reached when it then lies inside the window and is the element on top at the centre of one of its drawn
 * pieces, so something can be clicked. Controls inside the closed menu panel are not drawn at this size; they are
 * reached through Menu, which is checked like the others (and the panel itself where a test opens it).
 *
 * **Why pieces, not the whole box.** A link in running text can wrap onto two lines ("order" / "#1"). The browser then
 * draws it as one rectangle per line (`getClientRects()`), and its bounding box also takes in the gap between the
 * lines. In a list row that gap belongs to the row's stretched link (`.row-link::after`, drawn over the whole row),
 * while on the words themselves the inner link is on top. So the centre of the bounding box can land on the row link
 * although every word of the inner link is clickable. Each piece is checked instead, and a control is reported as
 * covered only when no piece is reached, so a control that really is covered still fails.
 *
 * This check covers the controls only. The "every text" half of the requirement relies on the two checks of
 * `expectAccessibleAtEverySize` at the same 640 by 360 size: axe, and no sideways scrolling of the page, so no text is
 * pushed out of reach to the side. `checkScreen` runs both before this one.
 *
 * Fails the test with every control that could not be reached. The window is put back to the size it had before.
 */
export async function expectReachableAt200PercentZoom(page: Page, screen: string): Promise<void> {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 640, height: 360 });
  await waitForStillPage(page);
  // This function runs in the browser.
  const problems = await page.evaluate(() => {
    const selector = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled]):not([type="hidden"])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');
    const describe = (element: Element) => {
      const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const id = element.id === '' ? '' : `#${element.id}`;
      return `<${element.tagName.toLowerCase()}${id}> "${name}"`;
    };
    const found: string[] = [];
    const controls = [...document.querySelectorAll<HTMLElement>(selector)].filter(
      (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden' && element.closest('[inert]') === null,
    );
    for (const element of controls) {
      element.focus();
      if (document.activeElement !== element) {
        found.push(`${describe(element)} cannot take the focus`);
        continue;
      }
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      // Each drawn piece (one per line for a wrapped link), cut to the part inside the window.
      const pieces = [...element.getClientRects()]
        .map((rect) => ({
          left: Math.max(rect.left, 0),
          right: Math.min(rect.right, window.innerWidth),
          top: Math.max(rect.top, 0),
          bottom: Math.min(rect.bottom, window.innerHeight),
        }))
        .filter((piece) => piece.right - piece.left >= 1 && piece.bottom - piece.top >= 1);
      if (pieces.length === 0) {
        found.push(`${describe(element)} is outside the window after scrolling to it`);
      } else {
        // What is on top at each piece's centre; the control is reached if any of them is the control, inside it, or
        // its label.
        const onTops = pieces.map((piece) => document.elementFromPoint((piece.left + piece.right) / 2, (piece.top + piece.bottom) / 2));
        const reached = onTops.some(
          (onTop) =>
            onTop !== null &&
            (element === onTop || element.contains(onTop) || (onTop instanceof HTMLLabelElement && onTop.control === element)),
        );
        if (!reached) {
          const onTop = onTops[0] ?? null;
          found.push(`${describe(element)} is covered by ${onTop === null ? 'nothing drawn' : describe(onTop)}`);
        }
      }
      element.blur();
    }
    window.scrollTo(0, 0);
    return found;
  });
  await page.setViewportSize(original ?? { width: 1280, height: 720 });
  if (problems.length > 0) {
    test.info().annotations.push({ type: `200% zoom: ${screen}`, description: problems.join('; ') });
  }
  expect(problems, `Controls that cannot be reached at 200% zoom on ${screen}`).toEqual([]);
}

/**
 * Close-out check 5 on the screen shown now (T-066; PRD section 18, F-15, design 19): the accessibility check at the
 * four sizes, in the project's browser (axe with no critical or serious finding, and no sideways page scrolling;
 * e2e/support/accessibility.ts), then the 200% zoom check ({@link expectReachableAt200PercentZoom}). The fixture of
 * e2e/support/fixtures.ts fails the test on any Content-Security-Policy violation the screen caused, at any size.
 */
export async function checkScreen(page: Page, screen: string, options: AccessibilityOptions = {}): Promise<void> {
  await test.step(`PRD 18, F-15: ${screen}`, async () => {
    await expectAccessibleAtEverySize(page, screen, options);
    await expectReachableAt200PercentZoom(page, screen);
  });
}

/**
 * Opens the menu panel when the window is narrower than 1024 px (design 13), for the checks of the panel. Returns false
 * at 1024 px and up, where the menu is a column and there is no panel: the accessibility check skips that size. (The
 * same steps as e2e/thin-slice.spec.ts's private helper.)
 */
export function openMenuPanel(page: Page) {
  return async (size: { readonly width: number }): Promise<boolean> => {
    if (size.width >= 1024) {
      return false;
    }
    const closeMenu = page.getByRole('button', { name: 'Close menu' });
    if (!(await closeMenu.isVisible())) {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
    }
    await expect(closeMenu).toBeFocused();
    return true;
  };
}
