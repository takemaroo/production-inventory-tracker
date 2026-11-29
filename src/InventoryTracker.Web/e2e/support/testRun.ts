/**
 * Prepares one end-to-end run (T-044): the free port, the temporary folder and the made-up first Manager that the test
 * API uses, and the clean-up that deletes the folder when the run ends. playwright.config.ts calls
 * {@link prepareTestRun} while it is read.
 *
 * **Why this runs in the config file.** Playwright reads playwright.config.ts first in the runner (the main process,
 * which starts the `webServer` and the workers) and then once more in every test worker (a separate Node.js process
 * that runs spec files). The runner decides everything once and puts it in environment variables
 * (e2e/support/runSettings.ts); a worker is started with a copy of the runner's environment, so it reads the same
 * values instead of choosing new ones.
 *
 * **Why the clean-up is an `exit` listener.** Playwright stops the `webServer` at the very end, after the last test
 * and after any global teardown, and on Windows it does so by ending the whole process tree at once (`taskkill /F`),
 * which gives the launcher no chance to tidy up. And while the API runs, Windows will not delete its open database
 * file. So the folder is deleted by the runner itself, in its `exit` event, which Node.js fires as the process ends,
 * after Playwright has stopped the API. It also runs after a failed run or Ctrl+C.
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { isRunFolder, ownersPort, requiredVariable, runFolderPrefix, runVariables } from './runSettings.ts';

/** What playwright.config.ts needs to know about the run. */
export interface TestRun {
  /** The test API's address, for example "http://127.0.0.1:53817", where the front end and the API are served. */
  readonly baseURL: string;
}

// A mark on Node.js's global object: set once the runner has prepared the run, so reading the config a second time in
// the same process reuses that run instead of making another folder. `globalThis` is the object every module shares.
const preparedMark = Symbol.for('inventory-tracker.e2e.prepared');

/**
 * Returns the run's settings, preparing them first when this is the runner (see the file comment). In a test worker
 * it only reads what the runner set.
 */
export async function prepareTestRun(): Promise<TestRun> {
  // Playwright gives each worker a TEST_WORKER_INDEX; the runner has none.
  const inWorker = process.env.TEST_WORKER_INDEX !== undefined;
  const alreadyPrepared = (globalThis as Record<symbol, unknown>)[preparedMark] === true;
  if (!inWorker && !alreadyPrepared) {
    await prepareInRunner();
    (globalThis as Record<symbol, unknown>)[preparedMark] = true;
  }
  return { baseURL: `http://127.0.0.1:${requiredVariable(runVariables.port)}` };
}

/** The runner's half: choose, create and remember; and arrange the clean-up. */
async function prepareInRunner(): Promise<void> {
  removeOldRunFolders();
  const port = await freeLocalPort();

  // mkdtemp makes a new, empty folder with a random end to its name ("inventory-tracker-e2e-a1B2c3") inside the
  // operating system's temporary folder (%TEMP%), so two runs never share one.
  const runFolder = mkdtempSync(path.join(os.tmpdir(), runFolderPrefix));
  process.once('exit', () => removeRunFolder(runFolder));

  // The first Manager of the throwaway database (US-02). The password meets the API's policy (at least 8 characters,
  // an upper-case letter, a lower-case letter and a digit) whatever the random part holds.
  const adminPassword = `E2e-${randomBytes(18).toString('base64url')}-Aa1`;

  process.env[runVariables.port] = String(port);
  process.env[runVariables.runFolder] = runFolder;
  process.env[runVariables.adminEmail] = 'first.manager@example.com';
  process.env[runVariables.adminPassword] = adminPassword;

  // Shown once at the start, so whoever runs the tests knows where the throwaway API lives. No secret is printed: the
  // signing key is made inside the launcher, and the password is never shown. On stderr, so a report written to stdout
  // (`--reporter=json`) stays clean.
  process.stderr.write(
    `End-to-end API: the Release build on http://127.0.0.1:${port}, using the temporary folder ${runFolder} ` +
      '(deleted when the run ends).\n',
  );
}

/**
 * Asks the operating system for a free port on 127.0.0.1: listening on port 0 means "any free port", and the server
 * says which one it got. It is closed again at once, so the API can take it a moment later. The owner's port is
 * never used (it is not in the range Windows hands out, but the check makes that certain).
 */
async function freeLocalPort(): Promise<number> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const port = await new Promise<number>((resolve, reject) => {
      const server = createServer();
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const chosen = typeof address === 'object' && address !== null ? address.port : 0;
        server.close(() => resolve(chosen));
      });
    });
    if (port !== 0 && port !== ownersPort) {
      return port;
    }
  }
  throw new Error('No free local port was found for the end-to-end API.');
}

/**
 * Deletes run folders left behind by earlier runs that were ended by force (a closed window, a killed process), which
 * the `exit` clean-up never saw. Only folders that pass {@link isRunFolder} (directly in %TEMP%, named
 * "inventory-tracker-e2e-...") and were last changed more than a day ago, so a run going on at the same moment is never
 * touched. A folder that cannot be deleted (still in use) is left for next time.
 */
function removeOldRunFolders(): void {
  const temp = os.tmpdir();
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  let names: string[];
  try {
    names = readdirSync(temp).filter((name) => name.startsWith(runFolderPrefix));
  } catch {
    return;
  }
  for (const name of names) {
    const folder = path.join(temp, name);
    try {
      const info = statSync(folder);
      if (info.isDirectory() && info.mtimeMs < dayAgo && isRunFolder(folder)) {
        rmSync(folder, { recursive: true, force: true });
      }
    } catch {
      // Still in use or already gone: nothing to do now.
    }
  }
}

/**
 * Deletes the run's temporary folder (database, content root, APPDATA, LOCALAPPDATA). Only a folder the harness made
 * is ever deleted ({@link isRunFolder}). It runs inside the `exit` event, where only synchronous code runs, so it uses
 * `rmSync`; `maxRetries` waits and tries again while Windows is still closing the API's files.
 */
function removeRunFolder(runFolder: string): void {
  if (!isRunFolder(runFolder)) {
    return;
  }
  try {
    rmSync(runFolder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  } catch (error) {
    // Nothing more can be done while the process ends; say where it is, so it can be deleted by hand.
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Could not delete the end-to-end run folder ${runFolder}: ${reason}\n`);
  }
}
