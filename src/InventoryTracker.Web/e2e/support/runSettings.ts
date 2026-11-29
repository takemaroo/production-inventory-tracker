/**
 * Names and limits that the end-to-end harness shares between its processes (T-044).
 *
 * One `npm run e2e` starts several programs, and each starts with nothing but its environment variables:
 *
 * 1. the Playwright runner, which reads playwright.config.ts, prepares the run (e2e/support/testRun.ts) and starts
 *    the API through its `webServer` setting;
 * 2. the API launcher, e2e/support/start-api.ts, which starts the Release build of the API on a temporary database;
 * 3. the test workers, which run the spec files and need the address and the first Manager's sign-in.
 *
 * The runner hands values to the other two through the environment variables named here. Everything that starts with
 * `INVENTORY_E2E_` belongs to the harness, so it can never be mistaken for one of the API's own settings.
 *
 * This file is plain "erasable" TypeScript (types only, no enums), because the launcher runs it straight in Node.js,
 * which removes the types and runs what is left (e2e/tsconfig.json, `erasableSyntaxOnly`).
 *
 * `node:os` and `node:path` are modules built into Node.js (the "node:" prefix says so): the operating system's
 * folders, and joining and comparing file paths in the way Windows writes them.
 */
import os from 'node:os';
import path from 'node:path';

/** The environment variables the harness passes between its processes (see the file comment). */
export const runVariables = {
  /** The free local port the test API listens on, chosen once per run by the runner. */
  port: 'INVENTORY_E2E_PORT',
  /** The run's temporary folder: the API's database, content root, APPDATA and LOCALAPPDATA live inside it. */
  runFolder: 'INVENTORY_E2E_RUN_FOLDER',
  /** The first Manager's email and password, made up for this run only (the API's ADMIN_EMAIL, ADMIN_PASSWORD). */
  adminEmail: 'INVENTORY_E2E_ADMIN_EMAIL',
  adminPassword: 'INVENTORY_E2E_ADMIN_PASSWORD',
  /**
   * Optional: the API's built InventoryTracker.Api.dll, when it is not in the usual Release folder. scripts\test.ps1
   * sets it when it is given -ArtifactsPath, because the build then writes somewhere else.
   */
  apiAssembly: 'INVENTORY_E2E_API_DLL',
} as const;

/**
 * The owner's own API port (scripts\run.ps1, the launch profile, the Vite dev proxy). The test API never uses it, so a
 * test can never reach the owner's running API and its real data, even by mistake.
 */
export const ownersPort = 5133;

/**
 * Every run folder's name starts with this, inside the operating system's temporary folder. The clean-up deletes only
 * a folder that has this prefix there, so a wrong value can never make it delete anything else.
 */
export const runFolderPrefix = 'inventory-tracker-e2e-';

/**
 * True only for a folder the harness itself makes: directly inside the operating system's temporary folder, with
 * {@link runFolderPrefix} at the start of its name. Checked before anything is created in it or deleted, so a wrong
 * or stale value (from a shell, say) can never point the API or the clean-up at the owner's folders.
 */
export function isRunFolder(folder: string): boolean {
  const resolved = path.resolve(folder);
  return (
    path.dirname(resolved).toLowerCase() === path.resolve(os.tmpdir()).toLowerCase() &&
    path.basename(resolved).startsWith(runFolderPrefix)
  );
}

/** Reads one of the harness's variables, or stops with a clear message when it is missing. */
export function requiredVariable(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(
      `${name} is not set. The end-to-end tests must be started with "npm run e2e" (playwright.config.ts sets it).`,
    );
  }
  return value;
}
