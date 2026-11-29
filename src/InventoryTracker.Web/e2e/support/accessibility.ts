/**
 * The accessibility check of architecture 18 (T-044; decision #240; PRD section 18; F-15), run on a screen at the four
 * window sizes. Every screen task's `e2e/<area>.spec.ts` calls {@link expectAccessibleAtEverySize}.
 *
 * **axe** (axe-core, by Deque Systems) is the automated accessibility checker the tech lead chose (PRD section 18,
 * row 75). It runs inside the page and tests the page as the browser has laid it out against rules taken from WCAG,
 * the Web Content Accessibility Guidelines: every field has a label, every image a text alternative, text has enough
 * contrast with its background (4.5 to 1), touch targets are at least 24 by 24 pixels, the page has a language, ARIA
 * roles are used correctly, ids are unique, and so on. Each finding has an impact: minor, moderate, serious or
 * critical. `@axe-core/playwright` is the small package that injects axe into a Playwright page and runs it.
 *
 * axe needs a real browser: jsdom (the Vitest tests' simulated page) has no layout, so it cannot judge contrast, sizes
 * or what is hidden. And axe cannot judge everything (whether a label makes sense, whether the focus order is
 * logical): it is the floor, not the whole of PRD section 18.
 *
 * **The rules used** are those tagged wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa: WCAG 2.0, 2.1 and 2.2 at levels
 * A and AA, which is what the PRD's accessibility list amounts to. The check fails on any **critical** or **serious**
 * finding (decision #240). Moderate and minor ones are listed in the test's report as notes, so they are seen without
 * failing the run.
 *
 * The axe rules (by their ids) behind each item of PRD section 18's accessibility list that axe can judge:
 * - "every field has a visible label tied to it": `label`, `select-name`, `button-name`, `link-name`;
 * - "text contrast is at least 4.5 to 1": `color-contrast`;
 * - "touch targets are at least 24 by 24 CSS pixels": `target-size` (WCAG 2.2, tagged wcag22aa);
 * - "each screen has its own page title": `document-title`;
 * - "the page declares English as its language": `html-has-lang`, `html-lang-valid`;
 * - "every action can be done with the keyboard alone": `scrollable-region-focusable` (the table's scrolling frame
 *   must take focus, design 19), `nested-interactive`;
 * - the ARIA the design adds (table roles for phone tables, the menu's `aria-expanded`): `aria-allowed-attr`,
 *   `aria-required-children`, `aria-required-parent`, `aria-roles`, `aria-valid-attr-value`;
 * - and the page's structure: `list`, `listitem`, `duplicate-id-aria`, `td-headers-attr`, `th-has-data-cells`.
 *
 * What the rest of that list asks (a logical keyboard order, visible focus, messages announced and tied to their
 * fields, status in words) needs the component tests and a person's review as well.
 *
 * **The four sizes** (F-15; design 19, 20): 360 by 640 (a phone), 768 by 1024 (a tablet), 1280 by 720 (a desktop),
 * and 640 by 360, which is how a 1280 by 720 window looks at 200% browser zoom: the browser lays the page out as if
 * the window were half as wide and half as tall. The layout changes at 640 and 1024 pixels (design 20), so these
 * sizes see all three layouts.
 *
 * At each size it also checks one rule of F-15 that axe does not: the page itself never needs sideways scrolling (a
 * wide table may scroll inside its own frame, which does not widen the page).
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

/** One window size of F-15 and design 19. */
export interface WindowSize {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

/** F-15 and design 19: the four sizes every screen is checked at, the desktop size last. */
export const windowSizes: readonly WindowSize[] = [
  { name: 'phone, 360 by 640', width: 360, height: 640 },
  { name: 'tablet, 768 by 1024', width: 768, height: 1024 },
  { name: '200% zoom of 1280 by 720 (640 by 360)', width: 640, height: 360 },
  { name: 'desktop, 1280 by 720', width: 1280, height: 720 },
];

/** Decision #240: WCAG 2.0, 2.1 and 2.2, levels A and AA. */
export const axeTags: readonly string[] = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** The impacts that fail the check (decision #240). */
const failingImpacts: ReadonlySet<string> = new Set(['critical', 'serious']);

/** What the check found on a screen, at all the sizes it was run at. */
export interface AccessibilityReport {
  /** Critical and serious axe findings, and sideways page scrolling: each fails the check. */
  readonly problems: readonly string[];
  /** Moderate and minor axe findings: shown, not failing. */
  readonly notes: readonly string[];
}

/** Options for {@link checkAccessibility}. */
export interface AccessibilityOptions {
  /** The sizes to check at; all four unless given. */
  readonly sizes?: readonly WindowSize[];
  /**
   * Runs after each size is set and before axe, to put the screen in the state to check (open the menu panel, for
   * example). Return false to skip a size where the state does not exist (there is no menu panel at 1024 px and up).
   */
  readonly prepare?: (size: WindowSize) => Promise<boolean | void>;
}

/**
 * Runs axe and the sideways-scrolling check at each size and returns what it found, without failing. The window is
 * put back to the desktop size afterwards. {@link expectAccessibleAtEverySize} is the usual way to call it; the
 * harness's self-test (e2e/harness.spec.ts) calls this directly, to prove it finds a planted problem.
 */
export async function checkAccessibility(page: Page, options: AccessibilityOptions = {}): Promise<AccessibilityReport> {
  const problems: string[] = [];
  const notes: string[] = [];
  const original = page.viewportSize();

  for (const size of options.sizes ?? windowSizes) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await waitForStillPage(page);
    if ((await options.prepare?.(size)) === false) {
      continue;
    }
    await waitForStillPage(page);

    const results = await new AxeBuilder({ page }).withTags([...axeTags]).analyze();
    for (const violation of results.violations) {
      // Each finding names its axe rule id (for example "color-contrast"), what it means, and the elements it was
      // found on, as CSS selectors, so the screen task can find them. https://dequeuniversity.com/rules/axe/ explains
      // every rule.
      const elements = violation.nodes.map((node) => node.target.join(' ')).join('; ');
      const line = `${size.name}: ${violation.id} (${violation.impact ?? 'no impact'}): ${violation.help} [${elements}]`;
      (failingImpacts.has(violation.impact ?? '') ? problems : notes).push(line);
    }

    // F-15: the page's own width fits the window. `scrollWidth` is how wide the page's content is, `clientWidth` how
    // wide the window shows it; more content than window means sideways scrolling.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (overflow > 0) {
      problems.push(`${size.name}: the page scrolls sideways by ${overflow} px (F-15)`);
    }
  }

  await page.setViewportSize(original ?? { width: 1280, height: 720 });
  return { problems, notes };
}

/**
 * Waits until the page has stopped moving. A new window size can switch layouts (design 20), and the menu panel fades
 * and slides when it opens or closes (design 13 and 17.4, decision #265 c). Checked in the middle of such a
 * transition, a half-transparent menu entry fails the contrast rule, or a sliding panel widens the page, though
 * neither is true once it settles. `document.getAnimations()` lists the CSS transitions and animations running in the
 * page; each has a `finished` promise. Two animation frames after that, the browser has also drawn the final state.
 *
 * Two limits (code review of T-044):
 * - An animation that repeats for ever (the busy spinner, `spin`, design 12.4) never finishes, so it is not waited
 *   for. Its `effect.getComputedTiming().iterations` is `Infinity`; it does not change the layout either.
 * - The wait stops after {@link stillPageLimitMs} whatever happens, so an unexpectedly long animation slows the check
 *   down but can never hang it. The design's transitions last at most 200 ms (design 17.4).
 */
export async function waitForStillPage(page: Page): Promise<void> {
  await page.evaluate(async (limitMs) => {
    // This runs in the browser.
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([
      Promise.all(finite.map((animation) => animation.finished.catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, limitMs)),
    ]);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, stillPageLimitMs);
}

/** The longest {@link waitForStillPage} waits for animations to end, in milliseconds. */
export const stillPageLimitMs = 2_000;

/**
 * The accessibility check of architecture 18 on the screen the page shows now: no critical or serious axe finding,
 * and no sideways page scrolling, at each of the four sizes. Fails the test with every problem listed. `screen` names
 * the screen and its state in the messages ("Stock, with the menu panel open").
 */
export async function expectAccessibleAtEverySize(
  page: Page,
  screen: string,
  options: AccessibilityOptions = {},
): Promise<void> {
  const report = await checkAccessibility(page, options);
  for (const note of report.notes) {
    // Shown in the test report under the test's name, as a note rather than a failure.
    test.info().annotations.push({ type: `axe note: ${screen}`, description: note });
  }
  expect(report.problems, `Accessibility problems on ${screen}`).toEqual([]);
}
