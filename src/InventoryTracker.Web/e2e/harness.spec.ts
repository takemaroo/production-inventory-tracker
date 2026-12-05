/**
 * Self-tests of the end-to-end harness (T-044). A check that never fails proves nothing, so each check of
 * e2e/support/ is shown here to catch a problem planted on purpose, the way src/guards.test.ts proves each of its
 * patterns finds a sample (decision #241). And the launcher's safety checks, which keep the test API away from the
 * owner's port and folders, are shown to refuse what they must.
 *
 * Each planted finding is taken out of the browser checks once seen (`takeFindings`), so the fixture's own check at
 * the end of the test passes.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAccessibility, stillPageLimitMs, waitForStillPage, windowSizes } from './support/accessibility.ts';
import { expect, test, type BrowserChecks, type BrowserFinding } from './support/fixtures.ts';
import { isRunFolder, ownersPort, requiredVariable, runFolderPrefix, runVariables } from './support/runSettings.ts';

/** Waits until findings of every listed kind have arrived, takes them all, and returns them. */
async function takeUntilSeen(checks: BrowserChecks, kinds: readonly BrowserFinding['kind'][]): Promise<BrowserFinding[]> {
  const taken: BrowserFinding[] = [];
  await expect
    .poll(() => {
      taken.push(...checks.takeFindings());
      return taken.map((finding) => finding.kind);
    })
    .toEqual(expect.arrayContaining([...kinds]));
  return taken;
}

test.describe('harness self-tests', () => {
  // The console check behind every test (fixtures.ts, check 2).
  test('T-044 harness: the console check catches an error written to the console and an uncaught error in the page', async ({
    page,
    browserChecks,
  }) => {
    await page.goto('/sign-in');
    await page.evaluate(() => {
      // This runs in the browser and plants the two problems on purpose.
      console.error('planted by the harness self-test');
      setTimeout(() => {
        throw new Error('planted uncaught error');
      }, 0);
    });

    const taken = await takeUntilSeen(browserChecks, ['console-error', 'page-error']);
    expect(taken.map((finding) => finding.detail).join('\n')).toContain('planted by the harness self-test');
    expect(taken.map((finding) => finding.detail).join('\n')).toContain('planted uncaught error');
  });

  // A file of this site that does not exist answers 404 (architecture 13), and the browser logs that as an error, which
  // must fail the test. Decision #272 once let one such 404 pass, for /favicon.ico; the logo task served the icon and
  // deleted that allowance (decision #297). So no missing same-site file is allowed any more, and this proves it with
  // an image address that will never exist.
  test('Decision #297 harness: a 404 for a missing file of this site is a console error, with no allowance left', async ({
    page,
    browserChecks,
  }) => {
    await page.goto('/sign-in');
    await page.evaluate(() => {
      // Runs in the browser: asks for an image that does not exist on this site, which the API answers 404.
      const image = new Image();
      image.src = '/missing.png';
    });

    const taken = await takeUntilSeen(browserChecks, ['console-error']);
    const details = taken.map((finding) => finding.detail).join('\n');
    expect(details).toContain('/missing.png');
    expect(details).toContain('404');
  });

  // fixtures.ts, expectRefusalLogged (decision #303): a screen spec names the browser's own console line for a refusal
  // it expects. The helper must take out exactly that many lines for exactly that address and status, and leave every
  // other finding in place, so an unrelated console error (or a refusal from another address) still fails the test.
  test('Decision #303 harness: expectRefusalLogged removes only the named refusal lines; anything else still fails', async ({
    page,
    browserChecks,
  }) => {
    await page.goto('/sign-in');
    const statuses = await page.evaluate(async () => {
      // Runs in the browser: two refused requests to one API address that does not exist, one to another, and an
      // unrelated console error. The API answers each with a status of 400 or more.
      const named = [await fetch('/api/v1/harness-refusal'), await fetch('/api/v1/harness-refusal')];
      const other = await fetch('/api/v1/harness-other');
      console.error('planted unrelated error');
      return { named: named.map((response) => response.status), other: other.status };
    });
    const status = statuses.named[0] ?? 0;
    expect(status).toBeGreaterThanOrEqual(400);
    expect(statuses.named).toEqual([status, status]);

    await browserChecks.expectRefusalLogged('/api/v1/harness-refusal', status, 2);

    // What is left still fails the end-of-test check: the unrelated error, and the other address's line.
    await expect
      .poll(() => {
        try {
          browserChecks.expectNothingFound();
          return 'nothing left';
        } catch (error) {
          return String(error);
        }
      })
      .toContain('planted unrelated error');
    const left: string[] = [];
    await expect
      .poll(() => {
        left.push(...browserChecks.takeFindings().map((finding) => finding.detail));
        return left.length;
      })
      .toBe(2);
    expect(left.filter((detail) => detail.includes('planted unrelated error'))).toHaveLength(1);
    const otherLine = `the server responded with a status of ${statuses.other}`;
    expect(left.filter((detail) => detail.includes(otherLine) && detail.includes('/api/v1/harness-other'))).toHaveLength(1);
    expect(left.filter((detail) => detail.includes('/api/v1/harness-refusal'))).toEqual([]);
  });

  // The network check behind every test (fixtures.ts, check 3; AC-37.8). The other origin is answered by Playwright
  // itself (`route.fulfill`), so nothing leaves the machine; the browser still makes, and reports, the request.
  test('the network check catches a request to another origin (AC-37.8)', async ({ page, browserChecks }) => {
    await page.route('http://other-origin.invalid/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: 'a stand-in for another site' }),
    );
    await page.goto('http://other-origin.invalid/planted');

    const taken = await takeUntilSeen(browserChecks, ['other-origin-request']);
    expect(taken.map((finding) => finding.detail)).toContain('GET http://other-origin.invalid/planted');
  });

  // The CSP check behind every test (fixtures.ts, check 1; AC-37.5), here with Trusted Types (architecture 14): the
  // browser itself refuses HTML written into the page as a string, which is what makes AC-37.2 a browser rule and not
  // only a review rule.
  test('the CSP check catches a Trusted Types refusal: the browser will not take HTML as a string (AC-37.5, AC-37.2)', async ({
    page,
    browserChecks,
  }) => {
    await page.goto('/sign-in');
    const outcome = await page.evaluate(() => {
      try {
        document.body.insertAdjacentHTML('beforeend', '<b>planted</b>');
        return 'accepted';
      } catch (error) {
        return error instanceof TypeError ? 'refused' : 'other error';
      }
    });
    expect(outcome).toBe('refused');

    const taken = await takeUntilSeen(browserChecks, ['csp-violation']);
    expect(taken.map((finding) => finding.detail).join('\n')).toContain('require-trusted-types-for');
  });

  // The accessibility check of architecture 18 (accessibility.ts): a page with a field that has no label (axe rule
  // "label", critical), no language (rule "html-has-lang", serious) and a box wider than the phone window. The page is
  // written straight into the browser (`setContent`), so it loads nothing.
  test('the accessibility check finds critical and serious axe findings and sideways scrolling (architecture 18, F-15)', async ({
    page,
  }) => {
    await page.setContent('<html><body><main><input type="text"><p class="wide">wide</p></main></body></html>');
    await page.locator('.wide').evaluate((element) => {
      // A box wider than the phone window. Set through the style object, which needs no inline style text.
      (element as HTMLElement).style.width = '2000px';
    });
    const phone = windowSizes.filter((size) => size.width === 360);

    const report = await checkAccessibility(page, { sizes: phone });

    const problems = report.problems.join('\n');
    expect(problems).toContain('label (critical)');
    expect(problems).toContain('html-has-lang (serious)');
    expect(problems).toContain('the page scrolls sideways');
  });

  // accessibility.ts, waitForStillPage: it waits for an animation that ends (a panel sliding in) but not for one that
  // repeats for ever (the busy spinner, T-045), which would otherwise hang every accessibility check on a busy screen.
  // The page is written straight into the browser (`setContent`, no site and so no CSP), with a 600 ms animation and an
  // endless one.
  test('T-044 harness: the accessibility check waits for animations that end, not for endless ones (architecture 18)', async ({
    page,
  }) => {
    await page.setContent(
      '<html lang="en"><head><title>Animations</title><style>' +
        '@keyframes turn { to { transform: rotate(1turn); } } @keyframes fade { from { opacity: 0; } }' +
        '.endless { animation: turn 1s linear infinite; } .ending { animation: fade 600ms linear; }' +
        '</style></head><body><main><p class="endless">endless</p><p class="ending">ending</p></main></body></html>',
    );

    const started = Date.now();
    await waitForStillPage(page);
    const waited = Date.now() - started;

    // Not stopped by the time limit, so the endless animation was skipped rather than waited for...
    expect(waited).toBeLessThan(stillPageLimitMs);
    // ...and the animation that ends was waited for: it has finished, while the endless one still runs.
    const states = await page.evaluate(() => document.getAnimations().map((animation) => animation.playState));
    expect(states).toEqual(['running']);
  });

  // e2e/support/runSettings.ts: the test API's folder must be a run folder the harness made, inside the temporary
  // folder; nothing else is ever used or deleted. Only made-up paths are checked: the rule reads no folder.
  test("T-044 data safety: the run-folder rule accepts only the harness's own folders in the temporary folder", () => {
    const temp = os.tmpdir();
    expect(isRunFolder(path.join(temp, `${runFolderPrefix}abc123`))).toBe(true);
    expect(isRunFolder(requiredVariable(runVariables.runFolder))).toBe(true);
    // Not directly inside the temporary folder, not the harness's prefix, or not in the temporary folder at all.
    expect(isRunFolder(path.join(temp, `${runFolderPrefix}abc123`, 'database'))).toBe(false);
    expect(isRunFolder(path.join(temp, 'something-else'))).toBe(false);
    expect(isRunFolder(path.join(os.homedir(), `${runFolderPrefix}abc123`))).toBe(false);
  });

  // e2e/support/start-api.ts refuses to start on the owner's port, or with a folder that is not a run folder, before
  // it creates or starts anything. Run as a separate process, as Playwright runs it.
  //
  // Made safe even if a refusal ever broke (code review of T-044): everything it is given lives in one scratch run
  // folder, deleted afterwards. The "foreign" folder is a folder inside that scratch folder (a run folder must sit
  // directly in the temporary folder), and the API build it is pointed at does not exist. So a broken refusal ends at
  // the launcher's next check, "no Release build", before any folder is made or any API is started.
  test("T-044 data safety: the API launcher refuses the owner's port 5133 and any folder that is not a run folder", () => {
    const scratch = mkdtempSync(path.join(os.tmpdir(), runFolderPrefix));
    // This spec file's own folder, from its file:// address, so the launcher is found whatever folder the run started in.
    const launcher = fileURLToPath(new URL('./support/start-api.ts', import.meta.url));
    try {
      const launch = (port: string, runFolder: string) =>
        spawnSync(process.execPath, [launcher], {
          env: {
            ...process.env,
            [runVariables.port]: port,
            [runVariables.runFolder]: runFolder,
            [runVariables.adminEmail]: 'nobody@example.com',
            [runVariables.adminPassword]: 'Unused-Password-1',
            [runVariables.apiAssembly]: path.join(scratch, 'no-build-here', 'InventoryTracker.Api.dll'),
          },
          encoding: 'utf8',
          timeout: 30_000,
        });

      const ownersPortRun = launch(String(ownersPort), scratch);
      expect(ownersPortRun.status).toBe(1);
      expect(ownersPortRun.stderr).toContain(`never ${ownersPort}`);

      const foreignFolderRun = launch('5999', path.join(scratch, 'nested'));
      expect(foreignFolderRun.status).toBe(1);
      expect(foreignFolderRun.stderr).toContain('is not a run folder the harness made');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
