/**
 * The `test` function every end-to-end spec imports instead of Playwright's own (T-044). It is Playwright's `test`
 * with one extra fixture, `browserChecks`, that watches every test for three things the browser itself reports and
 * fails the test if any happened:
 *
 * 1. **A Content-Security-Policy violation** (AC-37.5: "during the acceptance tests the browser reports no
 *    Content-Security-Policy violation"). The policy (architecture 14) is what makes injected script useless: the
 *    browser refuses any script, style, image or connection it does not allow, and Trusted Types make it refuse HTML
 *    written as a string. Each refusal is a violation. In a passing run there are none, so a violation means either
 *    the front end does something its own policy forbids (it would be broken for the owner too), or something tried
 *    to inject code. Either way the test must fail and say what was refused.
 * 2. **An error in the browser console, or an uncaught error in the page.** The front end never writes to the console
 *    (AC-34.5, the source guard), so anything there is the browser reporting a problem: a script error, a refused
 *    request, a resource that failed to load.
 * 3. **A request to another origin** (AC-37.8: "the browser's network log shows requests to the front end's own
 *    address only"). An origin is the scheme, host and port together (http://127.0.0.1:53817). The front end loads
 *    everything from the address that served it and sends nothing anywhere else: no CDN, no fonts, no analytics, no
 *    error reports. Any other address in the log is a leak of the user's activity, or code that came from someone
 *    else.
 *
 * **Fixtures.** A Playwright fixture is a piece of set-up a test asks for by name in its parameters
 * (`async ({ page, browserChecks }) => ...`). Playwright builds it before the test, hands it over, and runs the rest of
 * the fixture function after the test. `auto: true` makes this one run for every test, even one that does not name
 * it, so no test can forget the checks.
 */
import { test as base, expect, type BrowserContext } from '@playwright/test';

/** One thing the browser reported that fails the test. */
export interface BrowserFinding {
  readonly kind: 'csp-violation' | 'console-error' | 'page-error' | 'other-origin-request';
  /** What happened, in words, for the failure message. */
  readonly detail: string;
  /** For a console error: the console line exactly as the browser wrote it. */
  readonly text?: string;
  /** For a console error: the address the browser names as its source (for a failed request, that request's). */
  readonly location?: string;
}

/**
 * The line Edge and Chrome write to the console by themselves for an answer of 400 or more, for example "Failed to load
 * resource: the server responded with a status of 400 (Bad Request)". The words in brackets are the status's name.
 */
function refusalLinePattern(status: number): RegExp {
  // A regular expression literal cannot hold a variable, so the status is placed with `new RegExp`. The status is a
  // whole number (checked), so it adds no pattern characters of its own; the brackets are matched as brackets.
  if (!Number.isInteger(status)) {
    throw new TypeError('The status must be a whole number.');
  }
  return new RegExp(String.raw`^Failed to load resource: the server responded with a status of ${status} \(.+\)$`);
}

/** What the page script below reports for each Content-Security-Policy violation. */
interface ViolationReport {
  readonly directive: string;
  readonly blocked: string;
  readonly source: string;
  readonly line: number;
  readonly page: string;
}

// The name of the function the page calls to report a violation (see `exposeBinding` below). Long and specific, so it
// cannot clash with anything the front end defines.
const reportViolation = '__inventoryTrackerE2eReportCspViolation';

/**
 * Watches one or more browser contexts (a context is one browser profile: its own pages, cookies and storage) and
 * collects what they report. Tests get it as the `browserChecks` fixture. A test that opens a context of its own (a
 * restarted browser, say) passes it to {@link watch}, so that context is checked too.
 */
export class BrowserChecks {
  readonly #appOrigin: string;
  readonly #findings: BrowserFinding[] = [];
  readonly #requests: string[] = [];
  readonly #consoleTexts: string[] = [];

  /** @param appOrigin The front end's own origin, from the run's base address. */
  constructor(appOrigin: string) {
    this.#appOrigin = appOrigin;
  }

  /** Every request the watched contexts made, as "METHOD address" (AC-37.8). */
  get requests(): readonly string[] {
    return this.#requests;
  }

  /** Every line written to the console of a watched page, of any type (AC-34.5: no token there). */
  get consoleTexts(): readonly string[] {
    return this.#consoleTexts;
  }

  /** Starts watching a browser context. Call it before the context opens its first page. */
  async watch(context: BrowserContext): Promise<void> {
    // 1. CSP violations. When the browser refuses something under the policy it fires a "securitypolicyviolation"
    //    event in the page. A small script, added to every page the context opens before the page's own scripts run,
    //    listens for it and passes the details to `reportViolation`, a function that `exposeBinding` makes callable
    //    from the page but runs here, in the test. Playwright adds both through the browser's remote-control
    //    interface, not as part of the page, so the page's policy does not apply to them and they need no change to
    //    the product.
    await context.exposeBinding(reportViolation, (_source, report: ViolationReport) => {
      this.#findings.push({
        kind: 'csp-violation',
        detail: `on ${report.page}, ${report.directive} refused ${report.blocked || '(inline)'} (from ${report.source || 'the page'}, line ${report.line})`,
      });
    });
    await context.addInitScript((bindingName: string) => {
      // This function runs inside the page, in the browser, not here: Playwright sends its text to the browser.
      window.addEventListener(
        'securitypolicyviolation',
        (event) => {
          const report = (window as unknown as Record<string, (report: unknown) => void>)[bindingName];
          report?.({
            directive: event.effectiveDirective,
            blocked: event.blockedURI,
            source: event.sourceFile,
            line: event.lineNumber,
            page: window.location.pathname,
          });
        },
        true,
      );
    }, reportViolation);

    // 2. The console and uncaught errors, from every page of the context.
    context.on('console', (message) => {
      this.#consoleTexts.push(message.text());
      if (message.type() !== 'error') {
        return;
      }
      // No console error is allowed, not even the browser's own 404 for /favicon.ico. Decision #272 once allowed that
      // one, while the front end had no icon; the logo task gave it one (decisions #296, #297) and removed the
      // allowance, so a missing file of this site always fails the test (proven in e2e/harness.spec.ts).
      this.#findings.push({
        kind: 'console-error',
        detail: `${message.text()} (at ${message.location().url})`,
        text: message.text(),
        location: message.location().url,
      });
    });
    context.on('weberror', (webError) => {
      this.#findings.push({ kind: 'page-error', detail: String(webError.error()) });
    });

    // 3. Every request the context's pages make, the page itself, scripts, styles and API calls alike.
    context.on('request', (request) => {
      const address = request.url();
      this.#requests.push(`${request.method()} ${address}`);
      if (originOf(address) !== this.#appOrigin) {
        this.#findings.push({ kind: 'other-origin-request', detail: `${request.method()} ${address}` });
      }
    });
  }

  /**
   * Hands over everything found so far and forgets it. Used where a test plants a problem on purpose and must take it
   * out once seen: the self-tests of the harness (e2e/harness.spec.ts), which prove each check catches what it should,
   * and the CSP test of e2e/thin-slice.spec.ts, which plants a refused style. A refusal from the API, which a screen
   * shows as part of its normal path, is taken out with {@link expectRefusalLogged} instead, which removes only that
   * line.
   */
  takeFindings(): BrowserFinding[] {
    return this.#findings.splice(0, this.#findings.length);
  }

  /**
   * Waits for the browser's own console line for a refused request, and takes out exactly `count` of them, leaving
   * every other finding for the end-of-test check (decision #303).
   *
   * Edge and Chrome write "Failed to load resource: the server responded with a status of 400 (Bad Request)" to the
   * console for every answer of 400 or more, also when the page asked with `fetch` and shows the refusal itself. The
   * front end writes nothing there (AC-34.5). For a screen whose criterion is a refusal (AC-35.3, a wrong current
   * password), that line is expected, so the test names it here. A line counts only when its whole text is that
   * sentence with this `status`, and the address the browser gives as its source is exactly this site's origin plus
   * `path` (for example "/api/v1/auth/change-password"; no query). Any other console error, CSP violation or request
   * to another origin is left in place and still fails the test.
   *
   * Fails the test if fewer than `count` such lines arrive within the usual wait. Each removal is added to the test's
   * report as a "known issue (decision #303)" annotation.
   */
  async expectRefusalLogged(path: string, status: number, count = 1): Promise<void> {
    const pattern = refusalLinePattern(status);
    const address = `${this.#appOrigin}${path}`;
    const matches = (finding: BrowserFinding) =>
      finding.kind === 'console-error' && pattern.test(finding.text ?? '') && finding.location === address;

    await expect
      .poll(() => this.#findings.filter(matches).length, {
        message: `the browser's console line for the ${status} answer to ${path}`,
      })
      .toBeGreaterThanOrEqual(count);

    // Take out exactly `count` of them, the earliest first; everything else stays.
    let left = count;
    for (let index = 0; index < this.#findings.length && left > 0; ) {
      const finding = this.#findings[index];
      if (finding !== undefined && matches(finding)) {
        this.#findings.splice(index, 1);
        left -= 1;
      } else {
        index += 1;
      }
    }
    // `base.info()` is the running test's details (Playwright's own `test`, which `test` below extends).
    base.info().annotations.push({
      type: 'known issue (decision #303)',
      description:
        `the browser's own console line for ${count} refused request(s) to ${path} (status ${status}) ` +
        'was expected and removed',
    });
  }

  /** Fails the test when anything was found, listing every finding. */
  expectNothingFound(): void {
    const lines = this.#findings.map((finding) => `${finding.kind}: ${finding.detail}`);
    expect(lines, 'The browser reported CSP violations, console errors or requests to another origin').toEqual([]);
  }
}

/**
 * The origin of an address, or "(none)" when it has no usable one (a `data:` address, for example, which counts as
 * another origin). `URL` is the browser-standard address parser, built into Node.js.
 */
export function originOf(address: string): string {
  try {
    const origin = new URL(address).origin;
    return origin === 'null' ? '(none)' : origin;
  } catch {
    return '(none)';
  }
}

/**
 * Playwright's `test`, extended with the `browserChecks` fixture (see the file comment). `expect` is Playwright's own,
 * re-exported so a spec imports both from here.
 */
export const test = base.extend<{ browserChecks: BrowserChecks }>({
  browserChecks: [
    async ({ context, baseURL }, use) => {
      const checks = new BrowserChecks(originOf(baseURL ?? ''));
      await checks.watch(context);
      // The test runs here.
      await use(checks);
      // After the test: AC-37.5 and AC-37.8 hold for every test, whatever else it checked.
      checks.expectNothingFound();
    },
    { auto: true },
  ],
});

export { expect };
