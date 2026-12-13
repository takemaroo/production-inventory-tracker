// Vite builds and serves the front end; Vitest (the test runner) reads the "test" part of the same file.
// See docs/03-architecture.md, part v1.2: "Front-end stack" and "How the API serves the front end".
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // The React plugin compiles JSX and, in `npm run dev`, refreshes a changed component without reloading the page.
  plugins: [react()],

  // Vite copies every file in this folder, unchanged and under its own name, to the top of the built site (and serves
  // it there in `npm run dev`). 'public' is Vite's default, written out so the folder's job is visible. It holds only
  // the browser-tab icons, favicon.ico and favicon.svg, which must keep fixed names at the site's top because browsers
  // ask for /favicon.ico by themselves. They are copies of design/brand/web/ (decision #297); src/brandFiles.test.ts
  // fails on every `npm test` if public/ holds anything else or a copy ever differs from the brand kit. Everything
  // else (the logo in the header, say) is imported from code instead, so Vite gives it a hashed name under /assets/.
  publicDir: 'public',

  build: {
    // A-1: the API serves the front end from its own web root (src/InventoryTracker.Api/wwwroot), so `dotnet publish`
    // copies the built files into the published folder by itself. The folder is generated and git-ignored: never put a
    // file there by hand, because every build empties it first.
    outDir: '../InventoryTracker.Api/wwwroot',
    emptyOutDir: true,
    // AC-37.5 (strict Content-Security-Policy): never inline a small image or font as a data: URL; every asset is a
    // file of its own, served from the same address.
    assetsInlineLimit: 0,
  },

  server: {
    // `npm run dev` serves on http://localhost:5173 and passes every /api and /health request on to the API running
    // from source on http://localhost:5133 (the launch profile). The browser sees one address, so there is no CORS.
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:5133',
      '/health': 'http://localhost:5133',
    },
  },

  test: {
    // jsdom is a browser page simulated in Node, so component tests can render and click without a real browser.
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // Run before every test file: Testing Library's waiting limit, raised once for the whole suite (src/testSetup.ts
    // explains why; T-053 review, decision #325).
    setupFiles: ['src/testSetup.ts'],
    // Each test may run 20 seconds (Vitest's default is 5). It must stay above that 10-second wait limit: otherwise a
    // findBy that never matches is cut off as "Test timed out in 5000ms", losing Testing Library's "Unable to find ..."
    // message and its page dump (T-053 re-review, decision #325).
    testTimeout: 20_000,
    restoreMocks: true,
    // Vitest gives every CSS file as empty text unless this pattern covers it, even when read with "?raw" (decision
    // #261 b). With it, the source guard (src/guards.test.ts) reads src/styles/app.css with its real text and checks it
    // for direction characters, and src/styles/app.css.test.ts can read the rules. The pattern has no "$" on purpose:
    // the file is asked for as "app.css?raw", and /\.css$/ would not match that.
    css: { include: [/\.css/] },
  },
});
