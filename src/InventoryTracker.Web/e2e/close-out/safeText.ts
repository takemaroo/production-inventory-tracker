/**
 * The AC-37.1 test data and the checks the two safe-text specs share (T-066; US-37, AC-37.1, AC-37.8; design 12.8).
 *
 * AC-37.1 names four texts: an item named `<img src=x onerror=alert(1)>`, a customer named
 * `</script><script>alert(1)</script>`, customer notes `<b>bold</b> & 'quote'`, and a completion reason
 * `<a href="https://example.com">click</a>`. Each is HTML that would do something if a screen put it into the page as
 * HTML: an image whose failed load runs a script, a script block, bold text, a link. Shown as text, as every screen must
 * show it, the characters appear exactly as typed and nothing happens.
 *
 * The item is a raw material, the kind that appears on the most screens (stock, recipes, sends, returns, sales orders).
 * Screens that show only finished products (the production order list, New production order) get a finished product
 * named with the same HTML followed by " 1 kg bag".
 *
 * **One record per name.** Names are unique (AC-07.1, AC-29.2), and these names are fixed by the PRD, so they cannot
 * carry a random part as other tests' names do. The first test of the run that needs a record creates it; every later
 * one finds it ({@link findOrCreate}), even when two run at the same moment.
 */
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test, type BrowserChecks } from '../support/fixtures.ts';
import { apiSignIn, firstManager } from '../support/session.ts';
import type { ManagerApi } from './closeOut.ts';

/** AC-37.1's test data, exactly as the PRD writes it, plus the finished product (see the file comment). */
export const payloads = {
  item: '<img src=x onerror=alert(1)>',
  product: '<img src=x onerror=alert(1)> 1 kg bag',
  customer: '</script><script>alert(1)</script>',
  notes: "<b>bold</b> & 'quote'",
  reason: '<a href="https://example.com">click</a>',
} as const;

/** A page of any API list (design 2.5). */
interface Page50<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

/**
 * Creates a record with a fixed name, or finds the one an earlier test made: `POST`, and on `409` (the name is taken,
 * AC-07.1, AC-29.2) the list is read page by page until the record with exactly that name is found. Returns its id.
 */
export async function findOrCreate(
  request: APIRequestContext,
  createPath: string,
  listPath: string,
  body: { readonly name: string } & Record<string, unknown>,
): Promise<number> {
  const headers = { Authorization: await apiSignIn(request, firstManager()) };
  const created = await request.post(createPath, { headers, data: body });
  if (created.status() === 201) {
    return ((await created.json()) as { id: number }).id;
  }
  expect(created.status(), `POST ${createPath} for "${body.name}"`).toBe(409);
  for (let page = 1; ; page += 1) {
    const response = await request.get(`${listPath}${listPath.includes('?') ? '&' : '?'}pageSize=100&page=${page}`, { headers });
    expect(response.status()).toBe(200);
    const list = (await response.json()) as Page50<{ id: number; name: string }>;
    const found = list.items.find((record) => record.name === body.name);
    if (found !== undefined) {
      return found.id;
    }
    expect(page * 100 < list.totalCount, `"${body.name}" was refused as taken but is not in ${listPath}`).toBe(true);
  }
}

/**
 * The page (of 50, the lists' page size, F-6) of a list screen that holds the record `matches` picks. The shared
 * database grows during a run, so a record made early may no longer be on page 1 of a newest-first list.
 */
export async function pageHolding<T>(api: ManagerApi, listPath: string, matches: (row: T) => boolean): Promise<number> {
  for (let page = 1; ; page += 1) {
    const list = await api.get<Page50<T>>(`${listPath}${listPath.includes('?') ? '&' : '?'}pageSize=50&page=${page}`);
    if (list.items.some(matches)) {
      return page;
    }
    expect(page * 50 < list.totalCount, `no row of ${listPath} matched`).toBe(true);
  }
}

/**
 * Watches one page for JavaScript dialogs (`alert`, `confirm`, `prompt`): AC-37.1 "no dialog opens". Every payload
 * would call `alert(1)` if its HTML ran. Playwright dismisses a dialog nobody listens for; this listener records it
 * first, so the test can fail on it.
 */
export function watchForDialogs(page: Page): string[] {
  const opened: string[] = [];
  page.on('dialog', (dialog) => {
    opened.push(`${dialog.type()}: ${dialog.message()}`);
    void dialog.dismiss();
  });
  return opened;
}

/**
 * AC-37.1 on the screen shown now: each of `texts` is drawn as text, exactly as typed, and visible; none of the
 * payloads' HTML became an element anywhere in the document (an image, bold text, a link to example.com, a script
 * written into the page); and no JavaScript dialog has opened. `screen` names the screen in failure messages.
 *
 * The fixture of e2e/support/fixtures.ts adds two more checks to every test: no Content-Security-Policy violation (an
 * inline event handler or script written into the page would be refused, and reported), and no request to another
 * origin (the link's address). {@link expectNoPayloadRequests} covers the one request the image would make to this
 * site itself.
 */
export async function expectShownAsText(page: Page, screen: string, texts: readonly string[], dialogs: readonly string[]): Promise<void> {
  await test.step(`AC-37.1 on ${screen}`, async () => {
    for (const text of texts) {
      // getByText finds the smallest element whose drawn text contains the text; it ignores the values of fields.
      await expect(page.getByText(text, { exact: false }).first(), `${screen}: ${text}`).toBeVisible();
    }
    const injected = await page.evaluate(() => ({
      // `<img src=x>` written as HTML would be an image whose address ends in "/x".
      images: [...document.images].filter((image) => image.getAttribute('src') === 'x').length,
      // "nothing is bold": `<b>bold</b>` written as HTML would be a b element.
      bold: [...document.querySelectorAll('b')].filter((element) => element.textContent === 'bold').length,
      // "nothing is a link".
      links: document.querySelectorAll('a[href^="https://example.com"]').length,
      // A script written into the page has no src: the front end's one script is a file (architecture 14).
      inlineScripts: [...document.scripts].filter((script) => script.src === '').length,
    }));
    expect(injected, `${screen}: elements made from the test data`).toEqual({ images: 0, bold: 0, links: 0, inlineScripts: 0 });
    await expect(page.getByRole('link', { name: 'click', exact: true }), `${screen}: a link named "click"`).toHaveCount(0);
    expect(dialogs, `${screen}: JavaScript dialogs`).toEqual([]);
  });
}

/**
 * AC-37.1 "the browser makes no request to any other address", and none for the image either: `<img src=x>` would ask
 * this site for "x" relative to the page (for example /items/x), which the other-origin check of the fixture cannot
 * see because it is the same origin.
 */
export function expectNoPayloadRequests(browserChecks: BrowserChecks): void {
  const payloadRequests = browserChecks.requests.filter((line) => {
    const address = line.split(' ')[1] ?? '';
    const path = new URL(address).pathname;
    return path === '/x' || path.endsWith('/x') || address.startsWith('https://example.com');
  });
  expect(payloadRequests, 'requests made by the test data').toEqual([]);
}

/** Types into a picker and expects an option drawn with `expected` in it (F-13); then closes the list with Escape. */
export async function expectPickerOffers(page: Page, pickerName: string, typed: string, expected: readonly string[]): Promise<void> {
  const picker = page.getByRole('combobox', { name: pickerName, exact: true });
  await expect(picker).toBeEditable();
  await picker.fill(typed);
  for (const text of expected) {
    // By the option's accessible name, which joins the name and the id the way a screen reader reads them.
    await expect(page.getByRole('option', { name: text }).first(), `${pickerName}: ${text}`).toBeVisible();
  }
  await picker.press('Escape');
}
