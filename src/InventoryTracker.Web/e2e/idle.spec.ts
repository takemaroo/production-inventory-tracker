/**
 * The idle warning and the idle sign-out in a real browser (T-046; AC-34.7, AC-34.7a; design 12.3, 19, 20.5;
 * decisions #200, #216, #217), through the Release build of the API, in Edge and in Chrome. Each test names the
 * criterion it proves. Like every end-to-end test, each also fails on any Content-Security-Policy violation (AC-37.5),
 * console error, or request to another origin (AC-37.8), through e2e/support/fixtures.ts.
 *
 * What only a browser can show, and the component tests (src/session/idle.test.tsx) cannot: the warning is a real
 * modal `<dialog>` in the top layer (`:modal`), drawn above the open menu panel, with the page behind it inert, and it
 * passes the accessibility check at the four sizes.
 *
 * **Playwright's clock.** `page.clock.install()` replaces the page's clock and timers with ones the test controls,
 * before the page loads. Time still flows normally until the test moves it. `page.clock.fastForward(ms)` jumps the
 * clock forward and fires each timer that fell due at most once, which Playwright describes as closing the laptop lid
 * and opening it later. That is exactly the case the idle check is built for (decision #216): the page judges by the
 * clock, not by how many times its one-second check ran, so 14 minutes pass in a moment.
 */
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleAtEverySize } from './support/accessibility.ts';
import { expect, test } from './support/fixtures.ts';
import { signInAs as signInOnly, signInOnScreen, type Role } from './support/session.ts';

/** AC-34.7a: the warning opens after 14 minutes without activity. */
const warningAfterMs = 14 * 60 * 1000;

/**
 * A jump of a little more than 14 minutes, so the warning is open after it and still has most of its minute left: the
 * accessibility check at four sizes then runs with the warning open, while the clock keeps flowing.
 */
const pastWarningMs = warningAfterMs + 5_000;

/**
 * Signs in as a new user with the roles and waits until Stock has shown its rows or its empty sentence (design 16.3).
 * Only then may the test move the clock: a request still running when the clock jumps 14 minutes would hit its
 * 30-second limit (F-2) and show "Cannot reach the API." (src/api/http.ts times requests with the page's own timer).
 */
async function signInAs(page: Page, request: APIRequestContext, roles: readonly Role[]) {
  const user = await signInOnly(page, request, roles);
  const main = page.getByRole('main');
  await expect(main.getByRole('table').or(main.getByText('No items yet. A Manager adds them.'))).toBeVisible();
  return user;
}

/** Design 18.1: the sign-in screen's arrival message after an idle sign-out, inside its `role="status"` box. */
function idleSignOutMessage(page: Page) {
  return page
    .getByRole('status')
    .getByText('You were signed out after 15 minutes without activity.', { exact: true });
}

/** Design 18.1: the warning, found by its role and its name (its title). */
function idleWarning(page: Page) {
  return page.getByRole('alertdialog', { name: "You'll be signed out in 1 minute." });
}

test.describe('Idle warning and idle sign-out (AC-34.7, AC-34.7a)', () => {
  // AC-34.7a, design 12.3, 19: after 14 minutes the warning opens as a modal alertdialog in the top layer, with its
  // line, focus on "Stay signed in", and the page behind inert. PRD section 18 and F-15: no critical or serious
  // accessibility finding with it open, at the four sizes. Escape is activity: it closes the warning and focus goes
  // back to where it was.
  test('AC-34.7a: the warning at 14 minutes is a modal alertdialog, accessible at every size, closed by Escape', async ({
    page,
    request,
  }) => {
    await page.clock.install();
    await signInAs(page, request, ['Warehouse']);
    const refresh = page.getByRole('main').getByRole('button', { name: 'Refresh' });
    await refresh.focus();

    await page.clock.fastForward(pastWarningMs);

    const warning = idleWarning(page);
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(
      'No one has used this screen for 14 minutes. Anything typed and not yet saved is lost when you are signed out.',
    );
    const stay = warning.getByRole('button', { name: 'Stay signed in' });
    await expect(stay).toBeFocused();
    // Architecture 15: opened with showModal(), so it is in the browser's top layer and the rest of the page is inert.
    expect(await warning.evaluate((element) => element.matches(':modal'))).toBe(true);
    const signOutTakesFocus = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const signOut = buttons.find((button) => button.textContent === 'Sign out');
      signOut?.focus();
      return signOut !== undefined && document.activeElement === signOut;
    });
    expect(signOutTakesFocus).toBe(false);
    // (Design 19's "Tab and Shift+Tab stay on it" cannot be seen here: Tab is a key, and any key is activity, which
    // closes the warning, design 12.3. The Dialog keeps Tab inside it all the same; src/components/Dialog.test.tsx.)

    await expectAccessibleAtEverySize(page, 'Stock, with the idle warning open');
    await expect(warning).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(warning).toHaveCount(0);
    await expect(refresh).toBeFocused();
  });

  // AC-34.7: "After 15 minutes with no keyboard, mouse or touch input [...] the user is signed out as in AC-34.4, and
  // the sign-in screen says 'You were signed out after 15 minutes without activity.'" Decision #200: after signing in
  // again, Stock opens.
  test('AC-34.7: an ignored warning signs out at 15 minutes, and Stock opens after signing in again', async ({
    page,
    request,
  }) => {
    await page.clock.install();
    const user = await signInAs(page, request, ['Production']);
    await page.clock.fastForward(pastWarningMs);
    await expect(idleWarning(page)).toBeVisible();

    await page.clock.fastForward(60_000);

    await expect(page).toHaveURL(/\/sign-in\?ended=idle$/);
    await expect(idleSignOutMessage(page)).toBeVisible();
    await expect(idleWarning(page)).toHaveCount(0);
    await signInOnScreen(page, user);
    await expect(page).toHaveURL(/\/stock$/);
  });

  // Decision #216: a computer asleep for 15 minutes or more is signed out as soon as it wakes, with no warning first.
  test('decision #216: 15 minutes or more asleep signs out at once, with no warning', async ({ page, request }) => {
    await page.clock.install();
    await signInAs(page, request, ['Seller']);
    // Counts every warning that ever opens. A MutationObserver, set up in the page, is told of each change to it and
    // reports a warning to the test through a function `exposeFunction` makes callable from the page; the count lives
    // here in the test, so it survives the page being replaced by the sign-in screen.
    let warningsSeen = 0;
    await page.exposeFunction('reportIdleWarning', () => {
      warningsSeen += 1;
    });
    await page.evaluate(() => {
      const report = (window as unknown as { reportIdleWarning: () => void }).reportIdleWarning;
      new MutationObserver(() => {
        if (document.querySelector('[role="alertdialog"]') !== null) {
          report();
        }
      }).observe(document.body, { childList: true, subtree: true });
    });

    await page.clock.fastForward(20 * 60 * 1000);

    await expect(page).toHaveURL(/\/sign-in\?ended=idle$/);
    await expect(idleSignOutMessage(page)).toBeVisible();
    expect(warningsSeen).toBe(0);
  });

  // Decision #217, design 12.3, 13 and 20.5: on a phone the warning opens above the open menu panel, as a centred box
  // rather than a full screen; Escape closes the warning only, and the panel behind is as it was.
  test('decision #217: above the open menu panel on a phone; Escape closes only the warning', async ({ page, request }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 360, height: 640 });
    await signInAs(page, request, ['Manager']);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const closeMenu = page.getByRole('button', { name: 'Close menu' });
    await expect(closeMenu).toBeFocused();

    await page.clock.fastForward(pastWarningMs);

    const warning = idleWarning(page);
    await expect(warning).toBeVisible();
    // Design 20.5, decision #218: a centred box 16 px from the screen edges, not the full screen of other dialogs.
    const box = await warning.boundingBox();
    expect(box?.x).toBe(16);
    expect(box?.width).toBe(328);
    expect(box?.height ?? 640).toBeLessThan(640);
    await page.keyboard.press('Escape');

    await expect(warning).toHaveCount(0);
    await expect(closeMenu).toBeVisible();
    await expect(closeMenu).toBeFocused();
  });

  // Design 12.3: "The warning never shows on the sign-in screen, where there is no session."
  test('design 12.3: no warning and no sign-out on the sign-in screen', async ({ page }) => {
    await page.clock.install();
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await page.clock.fastForward(20 * 60 * 1000);

    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});

test.describe('A press on "Stay signed in" stays on the warning (decision #217, T-046 review)', () => {
  // A phone with a touch screen, where the open menu panel puts a menu link right under the warning's button.
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true });

  // Decision #217: staying signed in loses nothing, and nothing behind the warning changes. Pressing the button is
  // itself activity, which closes the warning before the press is over; the click that ends the press must not then
  // land on the menu link that was under the button (it would open another screen and lose what was typed). The
  // presses use Playwright's raw mouse and touch screen: its `click()` and `tap()` check what is under the pointer and
  // retry, which would hide exactly this.
  for (const press of ['a tap', 'a mouse move, then a click'] as const) {
    test(`decision #217: ${press} on "Stay signed in" does not reach the menu link behind it`, async ({
      page,
      request,
    }) => {
      await page.clock.install();
      await signInAs(page, request, ['Manager']);
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const closeMenu = page.getByRole('button', { name: 'Close menu' });
      await expect(closeMenu).toBeFocused();
      await page.clock.fastForward(pastWarningMs);
      const stay = idleWarning(page).getByRole('button', { name: 'Stay signed in' });
      await expect(stay).toBeFocused();
      const box = await stay.boundingBox();
      const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
      const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
      // The precondition that makes the test mean something: a menu link is under the button's centre. Found by its
      // box, because hit-testing skips the page behind a modal dialog while the dialog is open.
      const linkBehind = await page.evaluate(([px = 0, py = 0]) => {
        const links = Array.from(document.querySelectorAll('nav a'));
        const under = links.find((link) => {
          const r = link.getBoundingClientRect();
          return px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
        });
        return under?.textContent;
      }, [x, y]);
      expect(linkBehind, 'a menu link under "Stay signed in"').toBeTruthy();

      if (press === 'a tap') {
        await page.touchscreen.tap(x, y);
      } else {
        await page.mouse.move(x, y);
        await expect(idleWarning(page)).toHaveCount(0);
        await page.mouse.click(x, y);
      }

      await expect(idleWarning(page)).toHaveCount(0);
      // Give a wrongly delivered click time to navigate before checking that nothing did.
      await page.waitForTimeout(500);
      await expect(page).toHaveURL(/\/stock$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible();
      await expect(closeMenu).toBeVisible();
      await expect(closeMenu).toBeFocused();
    });
  }
});
