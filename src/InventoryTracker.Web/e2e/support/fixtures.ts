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
  readonly #knownIssues = new Set<string>();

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
      const detail = `${message.text()} (at ${message.location().url})`;
      if (this.#isMissingFavicon(message.text(), message.location().url)) {
        this.#knownIssues.add(detail);
        return;
      }
      this.#findings.push({ kind: 'console-error', detail });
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
   * Decision #272, the one known console error: the front end has no icon, so the browser asks for /favicon.ico by
   * itself, the API answers 404 (architecture 13, "a missing file is 404"), and the browser logs that as an error. It
   * is not caused by the front end's code and carries no data, but it is a real, reported gap (a favicon would end
   * it), so it is allowed only in exactly this form, and each test lists it as a note ({@link knownIssues}). Once the
   * front end has an icon the request succeeds, this never matches, and it can be deleted.
   */
  #isMissingFavicon(text: string, address: string): boolean {
    return (
      address === `${this.#appOrigin}/favicon.ico` &&
      text === 'Failed to load resource: the server responded with a status of 404 (Not Found)'
    );
  }

  /** Known, reported issues that were seen but do not fail the test (see #isMissingFavicon). */
  get knownIssues(): readonly string[] {
    return [...this.#knownIssues];
  }

  /**
   * Hands over what has been found so far and forgets it. Only the self-tests of the harness use this
   * (e2e/harness.spec.ts), to prove each check really catches what it should, and then to leave the test clean.
   */
  takeFindings(): BrowserFinding[] {
    return this.#findings.splice(0, this.#findings.length);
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
    async ({ context, baseURL }, use, testInfo) => {
      const checks = new BrowserChecks(originOf(baseURL ?? ''));
      await checks.watch(context);
      // The test runs here.
      await use(checks);
      // After the test: AC-37.5 and AC-37.8 hold for every test, whatever else it checked.
      for (const issue of checks.knownIssues) {
        testInfo.annotations.push({ type: 'known issue (decision #272)', description: issue });
      }
      checks.expectNothingFound();
    },
    { auto: true },
  ],
});

export { expect };
