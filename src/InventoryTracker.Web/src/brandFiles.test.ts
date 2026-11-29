/// <reference types="node" />
// The line above is a TypeScript "triple-slash directive": it adds Node.js's type declarations for this check, because
// tsconfig.json otherwise gives the front end only the browser's and Vite's ("types": ["vite/client"]). The test needs
// node:fs to read files as raw bytes, which Vite's "?raw" import cannot do for a binary .ico. Vitest runs every test in
// Node.js (even with the simulated page, jsdom), so node:fs is there at run time; the directive only tells TypeScript.
// (Checked when this file was added: today Node's types already reach the check indirectly, because tsconfig.json
// also covers vite.config.ts, whose Vite and Vitest imports bring them along. The directive states the need here, so
// this file does not depend on that.) The front end's own code still never uses Node.js: Vite builds it for the
// browser, where node:fs does not exist.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A path written from this file's folder (src/InventoryTracker.Web/src), as a file-system path. `import.meta.url` is
 * this file's own file:// address, so it works whatever folder the run started in.
 */
function pathFromHere(relative: string): string {
  return fileURLToPath(new URL(relative, import.meta.url));
}

/** Vite's public folder (vite.config.ts, publicDir) and the brand kit's web folder, the one source of the icons. */
const publicFolder = '../public/';
const brandWebFolder = '../../../design/brand/web/';

/** The only files public/ may hold: the two browser-tab icons (decision #297). */
const tabIcons = ['favicon.ico', 'favicon.svg'];

// Decision #297: design/brand/web/ is the one source of the tab icons. public/ holds copies only because Vite needs the
// files there to put them, under fixed names, at the site's top (/favicon.ico, /favicon.svg). This guard keeps the two
// in step on every `npm test`, without building or starting anything: a copy that differs by one byte, a missing
// copy, or any other file dropped into public/ fails here. To change the icons, change design/brand/web/ and copy the
// two files over again. (What the running product sends is checked in a real browser by e2e/logo.spec.ts.)
describe('decision #297: public/ holds exactly the brand kit\'s two tab icons', () => {
  it('holds favicon.ico and favicon.svg and nothing else', () => {
    expect(readdirSync(pathFromHere(publicFolder)).sort()).toEqual([...tabIcons].sort());
  });

  it.each(tabIcons)('public/%s is byte for byte the same file as in design/brand/web/', (name) => {
    const copy = readFileSync(pathFromHere(publicFolder + name));
    const source = readFileSync(pathFromHere(brandWebFolder + name));
    // A Buffer is Node.js's array of raw bytes; equals() compares length and every byte.
    expect(copy.length).toBeGreaterThan(0);
    expect(copy.equals(source), `public/${name} differs from design/brand/web/${name}`).toBe(true);
  });
});
