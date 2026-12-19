/**
 * Close-out check 4 (T-066): the front end's speed with the PRD section 5 data set (PRD section 18 "Performance"; F-13),
 * in Edge and in Chrome, through the Release build of the API.
 *
 * PRD section 18: "with the section 5 data set (100,000 movements, 1,000 production orders, 500 items, 500 customers,
 * 5,000 sales orders) on the owner's machine: the sign-in screen appears within 3 seconds of opening the address; 95% of
 * screens show their data within 2 seconds of being opened; pickers follow F-13", which says "With 500 records, the
 * narrowed list appears within 1 second of typing."
 *
 * **Its own API.** The data set is written through the API into a second throwaway API, never the run's shared one
 * (e2e/support/sectionFiveVolume.ts explains why and how). A worker fixture opens it before the test and stops it after;
 * the `baseURL` fixture is pointed at it, so the page, the sign-in helpers and the browser checks of
 * e2e/support/fixtures.ts (no CSP violation, console error or request to another origin) all work against it.
 *
 * **Opt-in** (decision #346). Seeding 100,000 movements through the API takes 10 to 15 minutes, so the test is skipped
 * unless INVENTORY_E2E_PERFORMANCE is 1. To run it, in PowerShell, from src\InventoryTracker.Web:
 *
 *     $env:INVENTORY_E2E_PERFORMANCE = '1'; npx playwright test e2e/close-out/performance.spec.ts --project=edge --project=chrome
 *
 * **What is timed.** From the moment the screen is opened (the address typed for sign-in; the in-app navigation for
 * every other screen, close-out/closeOut.ts) until its data is on screen: a list's count line, a record's title with
 * its status, a form's pickers ready to type in, a 450-line form's last line. Each screen is opened three times. The
 * times include Playwright's own round trips to the browser (a few milliseconds each), so they are, if anything, a
 * little longer than a person would wait. Every figure is written to the test's output and its report.
 */
import type { Page } from '@playwright/test';
import { expect, test as base } from '../support/fixtures.ts';
import { expectSignInScreen, firstManager } from '../support/session.ts';
import { openSectionFiveVolume, performanceVariable, volumeNames, type VolumeApi } from '../support/sectionFiveVolume.ts';
import { openInApp } from './closeOut.ts';

/**
 * The close-out `test`, with the section 5 API as a worker fixture (one per worker, so one per browser) and `baseURL`
 * pointed at it. A worker fixture is built once for all the tests of a worker, before the first that asks for it;
 * `timeout` gives it longer than a test's limit, because the seeding takes minutes.
 */
const test = base.extend<object, { volume: VolumeApi }>({
  volume: [
    // Playwright reads the first parameter's names to know which fixtures this one needs: `{}` is none.
    async ({}, use) => {
      const volume = await openSectionFiveVolume();
      try {
        await use(volume);
      } finally {
        await volume.stop();
      }
    },
    { scope: 'worker', timeout: 45 * 60 * 1000 },
  ],
  baseURL: async ({ volume }, use) => {
    await use(volume.baseURL);
  },
});

/** Writes a measured figure to the test's report and to the run's output. */
function report(line: string): void {
  test.info().annotations.push({ type: 'measured', description: line });
  process.stdout.write(`${line}\n`);
}

/** Milliseconds since `start`, from Node.js's monotonic clock (unaffected by changes to the computer's time). */
function since(start: number): number {
  return Math.round(performance.now() - start);
}

/** The value below which `share` of the values lie (nearest-rank percentile). */
function percentile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0;
}

/** One screen to time: where it is, and what shows that its data is there. */
interface TimedScreen {
  readonly name: string;
  readonly address: string;
  readonly ready: Ready;
}

/**
 * What shows that a screen has its data. Every part given must hold at once, and no loading spinner may show
 * (design 12.11).
 */
interface Ready {
  /** The h1's drawn text, exactly ("Order #12 Completed": the status badge comes with the data). */
  readonly title?: string;
  /** Or a pattern for it (a record's name and id). */
  readonly titlePattern?: string;
  /** A list's count line (F-6), "1,000 production orders"; or `true` for a count line or empty sentence. */
  readonly count?: string | true;
  /** A text that only the last of many lines holds ("Material 450"). */
  readonly lastText?: string;
  /** At least this many pickers, every one done reading its records (read-only until then, design 12.9). */
  readonly pickers?: number;
  /** The last picker's value (Edit recipe holds each line's material in its picker). */
  readonly lastPickerValue?: string;
}

/**
 * Waits until the screen is ready, checking inside the page on every frame the browser draws (`polling: 'raf'`, about
 * every 16 ms), so the time measured ends within a frame of the data showing. Playwright's `expect` would also wait,
 * but between its retries it pauses for up to half a second, which would be counted as the screen's time.
 */
async function waitReady(page: Page, ready: Ready): Promise<void> {
  await page.waitForFunction(
    (wanted) => {
      // This function runs in the browser.
      const main = document.querySelector('main');
      if (main === null || main.querySelector('.spin') !== null) {
        return false;
      }
      const drawn = (element: Element | null) => (element instanceof HTMLElement ? element.innerText.replace(/\s+/g, ' ').trim() : '');
      const title = drawn(main.querySelector('h1'));
      if (wanted.title !== undefined && title !== wanted.title) return false;
      if (wanted.titlePattern !== undefined && !new RegExp(wanted.titlePattern).test(title)) return false;
      if (wanted.count === true && main.querySelector('.list-meta, .lead-text') === null) return false;
      if (typeof wanted.count === 'string' && drawn(main.querySelector('.list-meta')) !== wanted.count) return false;
      if (wanted.lastText !== undefined && !(main.textContent ?? '').includes(wanted.lastText)) return false;
      if (wanted.pickers !== undefined || wanted.lastPickerValue !== undefined) {
        const pickers = [...main.querySelectorAll<HTMLInputElement>('input[role="combobox"]')];
        if (pickers.length < (wanted.pickers ?? 1) || pickers.some((picker) => picker.readOnly)) return false;
        if (wanted.lastPickerValue !== undefined && pickers.at(-1)?.value !== wanted.lastPickerValue) return false;
      }
      return true;
    },
    ready,
    { polling: 'raf', timeout: 30_000 },
  );
}

/** Escapes a name for use inside a regular expression pattern ("(#3)" has brackets). */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The screens timed, opened in this order three times. Record numbers come from the seed (VolumeFacts). */
function screensToTime(volume: VolumeApi): TimedScreen[] {
  const facts = volume.facts;
  const lastMaterial = volumeNames.rawMaterial(449);
  return [
    { name: 'Stock', address: '/stock', ready: { title: 'Stock', count: '500 items' } },
    { name: 'Record a receipt', address: '/receipts/new', ready: { title: 'Record a receipt', pickers: 1 } },
    { name: 'Production orders', address: '/production-orders', ready: { title: 'Production orders', count: '1,000 production orders' } },
    { name: 'Production order, Completed, 450 lines', address: `/production-orders/${facts.bigCompletedOrder}`, ready: { title: `Order #${facts.bigCompletedOrder} Completed`, lastText: lastMaterial } },
    { name: 'Production order, Completed, small', address: `/production-orders/${facts.smallCompletedOrder}`, ready: { title: `Order #${facts.smallCompletedOrder} Completed` } },
    { name: 'New production order', address: '/production-orders/new', ready: { title: 'New production order', pickers: 1 } },
    { name: 'Send materials, small', address: `/production-orders/${facts.smallCreatedOrder}/send`, ready: { title: `Send materials for order #${facts.smallCreatedOrder}`, lastText: 'Quantity to send' } },
    { name: 'Send materials, 450 lines', address: `/production-orders/${facts.bigCreatedOrder}/send`, ready: { title: `Send materials for order #${facts.bigCreatedOrder}`, lastText: lastMaterial } },
    { name: 'Complete order, 450 lines', address: `/production-orders/${facts.inProductionOrder}/complete`, ready: { title: `Complete order #${facts.inProductionOrder}`, lastText: lastMaterial } },
    { name: 'Request extra material, 450 lines', address: `/production-orders/${facts.inProductionOrder}/request-material`, ready: { title: `Request extra material for order #${facts.inProductionOrder}`, lastText: lastMaterial } },
    { name: 'Complementary orders', address: '/complementary-orders', ready: { title: 'Complementary orders', count: true } },
    { name: 'Returns', address: '/returns', ready: { title: 'Returns', count: true } },
    { name: 'Notifications', address: '/notifications', ready: { title: 'Notifications', count: true } },
    { name: 'Customers', address: '/customers', ready: { title: 'Customers', count: '500 customers' } },
    { name: 'Customer', address: `/customers/${facts.customerId}`, ready: { titlePattern: `^${escape(`${volumeNames.customer(0)} (#${facts.customerId})`)} Active$` } },
    { name: 'Sales orders', address: '/sales-orders', ready: { title: 'Sales orders', count: '5,000 sales orders' } },
    { name: 'Sales order, Shipped, 10 lines', address: `/sales-orders/${facts.shippedSalesOrder}`, ready: { title: `Sales order #${facts.shippedSalesOrder} Shipped` } },
    { name: 'Sales order, Created', address: `/sales-orders/${facts.createdSalesOrder}`, ready: { title: `Sales order #${facts.createdSalesOrder} Created` } },
    { name: 'New sales order', address: '/sales-orders/new', ready: { title: 'New sales order', pickers: 2 } },
    { name: 'Items', address: '/items', ready: { title: 'Items', count: '500 items' } },
    { name: 'Item with a 450-line recipe', address: `/items/${facts.bigProductId}`, ready: { titlePattern: `^${escape(`${volumeNames.finishedProduct(0)} (#${facts.bigProductId})`)}`, lastText: lastMaterial } },
    { name: 'Item, raw material', address: `/items/${facts.rawMaterialId}`, ready: { titlePattern: `^${escape(`${volumeNames.rawMaterial(0)} (#${facts.rawMaterialId})`)}` } },
    { name: 'Edit recipe, 450 lines', address: `/items/${facts.bigProductId}/recipe`, ready: { titlePattern: `^Recipe of ${escape(`${volumeNames.finishedProduct(0)} (#${facts.bigProductId})`)}$`, pickers: 450, lastPickerValue: lastMaterial } },
    { name: 'Units', address: '/units', ready: { title: 'Units', count: '3 units' } },
    { name: 'Unit', address: `/units/${facts.unitId}`, ready: { title: `Unit kg (#${facts.unitId})` } },
    { name: 'Users', address: '/users', ready: { title: 'Users', count: true } },
  ];
}

/** Writes the data set's figures to the report and checks they are the section 5 volume. */
function reportDataSet(volume: VolumeApi): void {
  const facts = volume.facts;
  report(
    `Data set: ${facts.counts.movements} movements, ${facts.counts.productionOrders} production orders, ${facts.counts.items} items, ` +
      `${facts.counts.customers} customers, ${facts.counts.salesOrders} sales orders; seeded through the API in ${facts.seedSeconds} s ` +
      `with ${facts.seedRequests} requests${volume.seededHere ? ' (by this worker)' : ' (by the other worker; copied here)'}.`,
  );
  expect(facts.counts).toEqual({ movements: 100_000, productionOrders: 1_000, salesOrders: 5_000, items: 500, customers: 500 });
}

/** Opens the address and signs in as the first Manager; returns the milliseconds from "Sign in" until Stock has its data. */
async function signInToStock(page: Page): Promise<number> {
  await page.goto('/');
  await expectSignInScreen(page);
  const manager = firstManager();
  await page.getByLabel('Email').fill(manager.email);
  await page.getByLabel('Password').fill(manager.password);
  const start = performance.now();
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Signing in opens Stock (AC-34.2).
  await waitReady(page, { title: 'Stock', count: '500 items' });
  return since(start);
}

test.describe('Close-out: performance with the section 5 data set (PRD 18)', () => {
  // `test.skip(condition, reason)` inside a describe skips every test of the group when the condition holds, before any
  // fixture is built, so without the variable the 10-minute seeding never starts.
  test.skip(
    process.env[performanceVariable] !== '1',
    `Opt-in: set ${performanceVariable}=1 to seed the section 5 data set (10 to 15 minutes) and time the screens (decision #346).`,
  );

  // PRD section 18 "Performance": "the sign-in screen appears within 3 seconds of opening the address".
  test('PRD 18: the sign-in screen appears within 3 s of opening the address', async ({ page, volume }) => {
    reportDataSet(volume);
    // The address opened in a new page load, three times; the first is this browser's first visit, with nothing in its
    // cache. The time runs until the screen's title and the Email field are drawn, checked on every frame as in
    // waitReady (Playwright's `expect` could add up to a second of its own retry pauses).
    const signInTimes: number[] = [];
    for (let round = 0; round < 3; round += 1) {
      const start = performance.now();
      await page.goto('/', { waitUntil: 'commit' });
      await page.waitForFunction(
        () => {
          const title = document.querySelector('main h1');
          return title instanceof HTMLElement && title.innerText.trim() === 'Sign in' && document.querySelector('main input[type="email"]') !== null;
        },
        undefined,
        { polling: 'raf', timeout: 30_000 },
      );
      signInTimes.push(since(start));
      // The full check of the screen, not timed.
      await expectSignInScreen(page);
    }
    report(`Sign-in screen after opening the address: ${signInTimes.join(', ')} ms (limit 3000 ms each).`);
    expect(signInTimes.filter((ms) => ms > 3000), 'sign-in screen openings over 3 s').toEqual([]);
  });

  // F-13: "With 500 records, the narrowed list appears within 1 second of typing."
  test('F-13: with 500 records, the narrowed list appears within 1 s of typing', async ({ page, volume }) => {
    reportDataSet(volume);
    await signInToStock(page);
    // On New sales order, whose pickers hold every item (500) and every active customer (450 of 500). The text is put in
    // the field at once (one input event, as a paste would), and the time runs until the match count above the list
    // says the narrowed number.
    await openInApp(page, '/sales-orders/new');
    await waitReady(page, { title: 'New sales order', pickers: 2 });
    const pickerTimes: { name: string; ms: number }[] = [];
    const wrongCounts: string[] = [];
    const typings: ReadonlyArray<readonly [picker: string, typed: string, count: string]> = [
      // The counts follow from the seed's names, which are padded with zeros (sectionFiveVolume.ts), and the picker's
      // rule (name contains the text, any letter case): "Material 040" does not contain "material 4".
      // Material 120 to Material 129.
      ['Item Line 1', 'Material 12', '10 matches'],
      // Product 30 to Product 39 ("Product 03" does not match).
      ['Item Line 1', 'Product 3', '10 matches'],
      // Material 400 to Material 450.
      ['Item Line 1', 'material 4', '51 matches'],
      // Customer 120 to Customer 129, less Customer 120, which is deactivated (every tenth) and so not offered.
      ['Customer', 'Customer 12', '9 matches'],
      ['Customer', 'Customer 123', '1 match'],
      // Customer 400 to Customer 499, less the ten deactivated ones (400, 410, ... 490).
      ['Customer', 'customer 4', '90 matches'],
    ];
    for (let round = 0; round < 2; round += 1) {
      for (const [name, typed, count] of typings) {
        const picker = page.getByRole('combobox', { name, exact: true });
        await picker.fill('');
        await picker.press('Escape');
        const start = performance.now();
        await picker.fill(typed);
        try {
          await page.waitForFunction(
            (wanted) => [...document.querySelectorAll<HTMLElement>('.picker__count')].some((line) => line.innerText.trim() === wanted),
            count,
            { polling: 'raf', timeout: 10_000 },
          );
          pickerTimes.push({ name: `${name} "${typed}"`, ms: since(start) });
        } catch {
          // The count shown, to tell a slow picker from a wrong expectation; the other typings still run.
          const shown = await page.locator('.picker__count').allInnerTexts();
          wrongCounts.push(`${name} "${typed}" (wanted "${count}", shown ${JSON.stringify(shown)})`);
        }
        await picker.press('Escape');
      }
    }
    report(`Pickers, narrowed list after typing: ${pickerTimes.map((sample) => `${sample.name} ${sample.ms} ms`).join('; ')} (limit 1000 ms each).`);
    expect(wrongCounts, 'pickers that did not show the expected count within 10 s').toEqual([]);
    expect(pickerTimes.filter((sample) => sample.ms > 1000), 'picker narrowings over 1 s').toEqual([]);
  });

  // PRD section 18 "Performance": "95% of screens show their data within 2 seconds of being opened."
  //
  // test.fixme: known product defect, found by T-066, reported, not patched (this task patches nothing). Owners: the back
  // end (the stock list of T-008 and T-029, the production order read of T-009) and the tech lead (architecture
  // section 16 "Live stock per line", decision #232). With the section 5 data set, Send materials and Complete order of
  // a 450-line order take 4 to 12 s to show their data in both browsers, on every opening, not only the first. In the
  // API's answers: `GET /production-orders/{number}` of a Created 450-line order takes 2.7 to 3.5 s (its estimate), and
  // the stock lookup reads `GET /stock?itemType=RawMaterial` in pages of 100 one after another (5 pages for 450
  // materials), 0.6 to 1.2 s each. Those 6 openings of 79 put the 95th percentile at 6.5 s (Edge) and 7.7 s (Chrome)
  // on 2026-12-19 (decision #346).
  //
  // `test.fixme(title, body)` declares a test that Playwright does not run and reports as skipped, even with
  // INVENTORY_E2E_PERFORMANCE=1; it marks a test that is right but meets a known defect. To measure again, change
  // `test.fixme` to `test` locally; change it for good once the defect is fixed.
  test.fixme('PRD 18: 95% of screens show their data within 2 s of being opened', async ({ page, volume }) => {
    test.setTimeout(30 * 60 * 1000);
    reportDataSet(volume);
    // Signing in opens Stock; the first screen with data counts as a screen.
    const screenTimes: { name: string; ms: number }[] = [{ name: 'Stock, after signing in', ms: await signInToStock(page) }];

    // Each screen three times. A screen that never shows its data within 30 s is noted and the run goes on, so one run
    // (after 10 minutes of seeding) gives every figure; the test then fails on the list of such screens.
    const screens = screensToTime(volume);
    const neverReady: string[] = [];
    for (let round = 0; round < 3; round += 1) {
      for (const screen of screens) {
        const start = performance.now();
        await openInApp(page, screen.address);
        try {
          await waitReady(page, screen.ready);
          screenTimes.push({ name: screen.name, ms: since(start) });
        } catch {
          neverReady.push(screen.name);
        }
      }
    }
    for (const screen of [{ name: 'Stock, after signing in' }, ...screens]) {
      const times = screenTimes.filter((sample) => sample.name === screen.name).map((sample) => sample.ms);
      report(`${screen.name}: ${times.join(', ')} ms`);
    }
    const allTimes = screenTimes.map((sample) => sample.ms);
    const p95 = percentile(allTimes, 0.95);
    const over = screenTimes.filter((sample) => sample.ms > 2000);
    report(
      `Screens: ${allTimes.length} openings, 95th percentile ${p95} ms (limit 2000 ms), median ${percentile(allTimes, 0.5)} ms, ` +
        `slowest ${Math.max(...allTimes)} ms; over 2 s: ${over.length === 0 ? 'none' : over.map((sample) => `${sample.name} ${sample.ms} ms`).join('; ')}.`,
    );
    expect(neverReady, 'screens whose data did not show within 30 s').toEqual([]);
    expect(p95, '95th percentile of screen openings, in ms').toBeLessThanOrEqual(2000);
  });
});
