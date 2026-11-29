/**
 * The product's logo in a real browser (decisions #283, #296 and #297; docs/brand.md section 7): the browser-tab icon
 * is served by the product itself, and the logo's symbol shows in the header (design 12.2) and on the sign-in screen
 * (design 16.1). Each test names the decision or design rule it proves.
 *
 * Like every end-to-end test, each also runs the browser checks of e2e/support/fixtures.ts, which since the logo task
 * allow no console error at all: a 404 for /favicon.ico, once allowed by decision #272, now fails the test. So simply
 * opening a page here also proves the icon loads without a 404 or a Content-Security-Policy violation.
 *
 * That public/ holds exactly the brand kit's two icons is checked without the API, by Vitest (src/brandFiles.test.ts);
 * the tests here check what the running product actually sends.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { signInAs } from './support/session.ts';

/**
 * A file of the repository, read as bytes. `import.meta.url` is this spec file's own file:// address, so the paths
 * work whatever folder the run started in: '..' is src/InventoryTracker.Web, '../../..' the repository's top.
 */
function repositoryFile(relativeToThisFolder: string): Buffer {
  return readFileSync(fileURLToPath(new URL(relativeToThisFolder, import.meta.url)));
}

/** The brand kit's browser-tab icons (design/brand/web/, the one source) and the type the API must send for each. */
const tabIcons = [
  { name: 'favicon.ico', contentType: 'image/x-icon' },
  { name: 'favicon.svg', contentType: 'image/svg+xml' },
] as const;

/**
 * Checks the logo's symbol inside `container`: one image, decorative (empty alt), drawn at 20 by 20 px, actually
 * decoded by the browser (a broken or refused image rejects `decode()`), from the site's own address, and with the
 * brand kit's exact bytes (design/brand/symbol-small.svg; brand 7.5: the small cut from 16 to 31 px).
 */
async function expectBrandMark(page: Page, container: string): Promise<void> {
  const mark = page.locator(`${container} img.mark`);
  await expect(mark).toHaveCount(1);
  await expect(mark).toHaveAttribute('alt', '');
  await expect(mark).toBeVisible();
  // decode() runs in the page: it waits until the picture is loaded and readable, and fails if it cannot be.
  await mark.evaluate((image: HTMLImageElement) => image.decode());
  const box = await mark.boundingBox();
  expect(box === null ? null : [box.width, box.height]).toEqual([20, 20]);

  const address = new URL(await mark.evaluate((image: HTMLImageElement) => image.currentSrc), page.url());
  expect(address.origin, 'the symbol comes from the site itself (img-src self)').toBe(new URL(page.url()).origin);
  expect(address.pathname).toMatch(/^\/assets\/symbol-small-[^/]+\.svg$/);
  const served = await page.request.get(address.href);
  expect(served.status()).toBe(200);
  expect(served.headers()['content-type']).toBe('image/svg+xml');
  // Architecture 13: a file under /assets/ has a content hash in its name, so it may be kept for a year, unasked.
  expect(served.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(Buffer.compare(await served.body(), repositoryFile('../../../design/brand/symbol-small.svg'))).toBe(0);
}

test.describe('the logo and the browser-tab icon', () => {
  // Decision #297 and architecture 13: /favicon.ico and /favicon.svg are files of the site's top folder, so each
  // answers 200 with its own type, the "no-cache" of a file outside /assets/, and exactly the brand kit's bytes. The
  // byte check covers the whole way from design/brand/web/ through public/ and the build to what the browser gets.
  for (const icon of tabIcons) {
    test(`Decision #297: /${icon.name} answers 200 as ${icon.contentType}, with the brand kit's bytes`, async ({ request }) => {
      const response = await request.get(`/${icon.name}`);

      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toBe(icon.contentType);
      expect(response.headers()['cache-control']).toBe('no-cache');
      expect(Buffer.compare(await response.body(), repositoryFile(`../../../design/brand/web/${icon.name}`))).toBe(0);
    });
  }

  // Decisions #283 and #296: the browser itself asks for the tab icon and gets it. The page names both files
  // (index.html); Edge and Chrome pick one, and whichever it is must answer 200. The fixture's checks then confirm
  // there was no 404 in the console and no CSP violation (img-src 'self').
  test('Decisions #283 and #296: the browser loads the tab icon from the site, with no 404', async ({ page }) => {
    const isTabIcon = (address: string) => /\/favicon\.(ico|svg)$/.test(new URL(address).pathname);
    const iconAnswer = page.waitForResponse((response) => isTabIcon(response.url()));
    await page.goto('/sign-in');

    const answer = await iconAnswer;
    expect(answer.status()).toBe(200);
    expect(new URL(answer.url()).origin).toBe(new URL(page.url()).origin);
    await expect(page.locator('head link[rel="icon"]')).toHaveCount(2);
  });

  // Design 16.1 and 12.2, decisions #283, #296: the symbol at 20 px beside the live name, on the sign-in card and in
  // the header, at the desktop width (1280) and the phone width (360) of F-15. Below 640 px the header hides the name
  // from sight but keeps it as the link's name (decision #220), so the link is still found by that name.
  for (const width of [1280, 360]) {
    test(`Design 16.1 and 12.2: the logo symbol shows at 20 px on the sign-in screen and in the header at ${width} px`, async ({
      page,
      request,
    }) => {
      await page.setViewportSize({ width, height: width === 360 ? 640 : 720 });

      await page.goto('/sign-in');
      await expectBrandMark(page, '.signin__brand');
      await expect(page.locator('.signin__brand')).toHaveText('Production & Inventory Tracker');

      await signInAs(page, request, ['Warehouse']);
      const home = page.getByRole('banner').getByRole('link', { name: 'Production & Inventory Tracker' });
      await expect(home).toHaveAttribute('href', '/stock');
      await expectBrandMark(page, 'header .brand');
    });
  }
});
