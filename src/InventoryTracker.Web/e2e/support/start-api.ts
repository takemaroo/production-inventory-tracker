/**
 * Starts a throwaway copy of the API for the end-to-end tests (T-044). Playwright runs this file as its `webServer`
 * command (playwright.config.ts): `node e2e/support/start-api.ts`. Node.js 24 runs a TypeScript file directly: it
 * removes the types and runs the JavaScript that is left, which is why this file uses only "erasable" TypeScript.
 *
 * **What it starts.** The Release build of the API (`InventoryTracker.Api.dll`, made by `npm run build` plus
 * `dotnet build --configuration Release`, which scripts\build.ps1 and CI both do), serving the front end that
 * `npm run build` wrote into the API's `wwwroot`. So the tests see the product as the owner runs it: the same page,
 * the same Content-Security-Policy and headers (A-1, A-2), the same API. It listens on 127.0.0.1 only, on the port the
 * runner chose (never 5133, the owner's).
 *
 * **Why it can never touch the owner's data.** Each guarantee is made here, in code, not left to the machine's setup:
 *
 * 1. *A temporary database.* `ConnectionStrings__Default` points at a new file inside the run's temporary folder.
 *    That setting decides which file the API opens (src/InventoryTracker.Api/Data/DatabaseSetup.cs), so the owner's
 *    databases (the one scripts\run.ps1 uses, and any in the API's project folder) are never opened.
 * 2. *A clean environment.* The API does not inherit this machine's environment variables. It gets only the short
 *    list in {@link passedThrough} (what Windows and `dotnet` need to start a program) plus the values set below. So a
 *    JWT_SIGNING_KEY, ADMIN_PASSWORD, ConnectionStrings__Default, Kestrel__ or ASPNETCORE_ setting saved for the
 *    owner's Windows user never reaches it.
 * 3. *Production, and no user-secrets.* The API runs in the Production environment (`--environment Production` on the
 *    command line, which wins over any variable). ASP.NET Core reads user-secrets only in Development, so they are
 *    never loaded. Two more locks on the same door: APPDATA, where user-secrets live
 *    (%APPDATA%\Microsoft\UserSecrets), points at an empty temporary folder; and the content root is a temporary
 *    folder holding only appsettings.json and appsettings.Production.json, so appsettings.Development.json is not
 *    even there to read.
 * 4. *Temporary APPDATA and LOCALAPPDATA.* Anything the API or .NET writes under them lands in the run's folder.
 *    One known limit (docs/00-status.md, practice note; architecture 21): on Windows, ASP.NET Core's DataProtection
 *    finds its key folder through Windows itself, not through LOCALAPPDATA, so it still reads the key ring in the
 *    owner's %LOCALAPPDATA%\ASP.NET\DataProtection-Keys at start-up, exactly as every `dotnet test` run does. v1.2 does
 *    not use those keys (decision #235).
 * 5. *Throwaway secrets.* A new JWT_SIGNING_KEY is made from random bytes each run, given only to the API process, and
 *    never written to a file or printed. The first Manager's email and password come from the runner
 *    (e2e/support/testRun.ts), also made up for this run.
 * 6. *Deleted afterwards.* The runner deletes the whole temporary folder when the run ends (testRun.ts).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRunFolder, ownersPort, requiredVariable, runVariables } from './runSettings.ts';

/**
 * The only variables of this machine's environment that the API gets (guarantee 2). Each is something Windows or
 * the `dotnet` program needs to start at all; none is a setting the API reads:
 * - SystemRoot, windir, SystemDrive, ComSpec, OS, PROCESSOR_ARCHITECTURE, NUMBER_OF_PROCESSORS, ProgramFiles and
 *   friends, ProgramData, USERNAME, USERPROFILE, HOMEDRIVE, HOMEPATH: Windows itself (network sockets, for example,
 *   do not work without SystemRoot);
 * - PATH and PATHEXT: to find `dotnet`;
 * - DOTNET_ROOT and its variants: where .NET is installed when it is not in the usual folder (CI's setup-dotnet).
 */
const passedThrough = [
  'SystemRoot',
  'windir',
  'SystemDrive',
  'ComSpec',
  'OS',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'CommonProgramFiles',
  'CommonProgramFiles(x86)',
  'CommonProgramW6432',
  'ProgramData',
  'USERNAME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'PATH',
  'PATHEXT',
  'DOTNET_ROOT',
  'DOTNET_ROOT_X64',
  'DOTNET_ROOT(x86)',
] as const;

/** Stops the launcher with a message for the person running the tests (Playwright shows what goes to stderr). */
function fail(message: string): never {
  process.stderr.write(`End-to-end API not started: ${message}\n`);
  process.exit(1);
}

/** The folders and settings of this run, read from what the runner passed (e2e/support/runSettings.ts). */
function readRun() {
  const port = Number(requiredVariable(runVariables.port));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === ownersPort) {
    fail(`the port ${port} is not allowed (it must be a free port from 1024 to 65535, never ${ownersPort}).`);
  }
  const runFolder = requiredVariable(runVariables.runFolder);
  // Guarantee 1 and 6 rely on the folder being the harness's own temporary folder, so it is checked, not trusted.
  if (!isRunFolder(runFolder) || !existsSync(runFolder)) {
    fail(`${runFolder} is not a run folder the harness made.`);
  }
  return {
    port,
    runFolder,
    adminEmail: requiredVariable(runVariables.adminEmail),
    adminPassword: requiredVariable(runVariables.adminPassword),
  };
}

// src/InventoryTracker.Api, found from this file's own place (e2e/support/ in src/InventoryTracker.Web), so the
// launcher works whatever folder it is started from. `import.meta.url` is this file's address as a file:// URL.
const apiProject = fileURLToPath(new URL('../../../InventoryTracker.Api/', import.meta.url));

const run = readRun();

// The Release build. scripts\test.ps1 passes another place when the build used -ArtifactsPath.
const apiAssembly =
  process.env[runVariables.apiAssembly] ?? path.join(apiProject, 'bin', 'Release', 'net10.0', 'InventoryTracker.Api.dll');
if (!existsSync(apiAssembly)) {
  fail(
    `there is no Release build of the API at ${apiAssembly}. Build it first: ` +
      'powershell -NoProfile -ExecutionPolicy Bypass -File scripts\\build.ps1 (from the repository root).',
  );
}

// The front end the API serves (A-1): what `npm run build` wrote. Without it the tests would only see the API.
const webRoot = path.join(apiProject, 'wwwroot');
if (!existsSync(path.join(webRoot, 'index.html'))) {
  fail(`the front end is not built (no ${path.join(webRoot, 'index.html')}). Run "npm run build" first.`);
}

// Guarantees 1, 3 and 4: every place the API may read or write, inside the run's temporary folder.
const folders = {
  contentRoot: path.join(run.runFolder, 'content-root'),
  database: path.join(run.runFolder, 'database'),
  appData: path.join(run.runFolder, 'appdata-roaming'),
  localAppData: path.join(run.runFolder, 'appdata-local'),
  temp: path.join(run.runFolder, 'temp'),
  home: path.join(run.runFolder, 'home'),
};
for (const folder of Object.values(folders)) {
  mkdirSync(folder, { recursive: true });
}

// Guarantee 3: the content root holds the API's settings for Production and nothing else. The API's own folder also
// has appsettings.Development.json, which is deliberately not copied.
for (const settingsFile of ['appsettings.json', 'appsettings.Production.json']) {
  copyFileSync(path.join(path.dirname(apiAssembly), settingsFile), path.join(folders.contentRoot, settingsFile));
}

// Guarantee 5: 48 random bytes from the operating system's secure generator, as 64 Base64 characters, the same shape
// as scripts\new-signing-key.ps1 makes. It lives only in this process's memory and the API's environment.
const signingKey = randomBytes(48).toString('base64');

// Guarantee 2: start from nothing and add only what is listed. On Windows, `process.env` finds a name in any letter
// case ("Path" or "PATH"), so each listed name is found however this machine spells it.
const apiEnvironment: Record<string, string> = {};
for (const name of passedThrough) {
  const value = process.env[name];
  if (value !== undefined) {
    apiEnvironment[name] = value;
  }
}
Object.assign(apiEnvironment, {
  // Guarantee 3. (The command line below says it too; the variables keep any child process in step.)
  ASPNETCORE_ENVIRONMENT: 'Production',
  DOTNET_ENVIRONMENT: 'Production',
  // Guarantee 4. HOME is what .NET uses instead of LOCALAPPDATA on Linux and macOS; set too, so the same holds there.
  APPDATA: folders.appData,
  LOCALAPPDATA: folders.localAppData,
  TEMP: folders.temp,
  TMP: folders.temp,
  HOME: folders.home,
  // Guarantee 1. A double underscore stands for the ":" of ConnectionStrings:Default (scripts\common.ps1 explains it).
  ConnectionStrings__Default: `Data Source=${path.join(folders.database, 'inventory.db')}`,
  // Guarantee 5, and the first Manager the tests sign in as (US-02: created at the first start, when no user exists).
  JWT_SIGNING_KEY: signingKey,
  ADMIN_EMAIL: run.adminEmail,
  ADMIN_PASSWORD: run.adminPassword,
  // The console logger writes Warning and worse to stderr, which Playwright shows; the rest (stdout) it hides. So a
  // start-up check that stops the API ("Start-up stopped: ...", logged as Critical) is shown to whoever runs the tests.
  Logging__Console__LogToStandardErrorThreshold: 'Warning',
  // The API in Production redirects to HTTPS when it knows an HTTPS port; like scripts\run.ps1 it has none here, and
  // ASP.NET Core says so with one warning on the first request. Expected, so it is not shown.
  'Logging__LogLevel__Microsoft.AspNetCore.HttpsPolicy.HttpsRedirectionMiddleware': 'Error',
  DOTNET_NOLOGO: '1',
  DOTNET_CLI_TELEMETRY_OPTOUT: '1',
});

// Command-line settings win over every other source of configuration, so these three cannot be changed from outside.
// --webroot points at the built front end, because the content root (where the web root would otherwise be) is the
// temporary folder.
const api = spawn(
  'dotnet',
  [
    apiAssembly,
    '--environment',
    'Production',
    '--contentRoot',
    folders.contentRoot,
    '--webroot',
    webRoot,
    '--urls',
    `http://127.0.0.1:${run.port}`,
  ],
  { env: apiEnvironment, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true },
);

api.on('error', (error) => fail(`dotnet could not be started (${error.message}). Is the .NET 10 SDK installed?`));

// When the API stops, the launcher stops with its exit code, so Playwright sees a failed start as a failure.
api.on('exit', (code) => process.exit(code ?? 1));

// Playwright keeps a pipe open to this process's input for as long as the run lasts. If the runner itself goes away
// without stopping us (it crashed, say), the pipe closes: stop the API then too, so no copy is left running.
process.stdin.on('end', () => api.kill());
process.stdin.resume();
