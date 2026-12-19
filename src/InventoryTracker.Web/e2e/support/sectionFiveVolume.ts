/**
 * The PRD section 5 data set, for the front end's performance check (T-066; PRD section 18 "Performance"; decision
 * #346): 100,000 movements, 1,000 production orders, 500 items, 500 customers and 5,000 sales orders of 1 to 10 lines,
 * written **through the API**, the way a client would, on an API of its own.
 *
 * **Why an API of its own.** Every other end-to-end test shares the run's one throwaway database
 * (e2e/support/start-api.ts). A hundred thousand extra records there would push other tests' records off page 1 of the
 * lists they read, fill their pickers, and slow every stock read of the run. So the volume lives in a second throwaway
 * API: the same launcher (`node e2e/support/start-api.ts`), started with its own free port and its own run folder,
 * which gives it every guarantee that file lists (a temporary database, a clean environment, Production, throwaway
 * secrets). Its first Manager is the run's (the launcher reads the same `INVENTORY_E2E_ADMIN_*` variables), so
 * `firstManager()` signs in there too.
 *
 * **Seeded once per run.** The performance test runs in Edge and in Chrome, in two worker processes. The first to
 * arrive takes a lock (making a folder is atomic: only one process can create it), seeds an API, stops it, and leaves
 * the database in the run's folder with a "ready" mark. The other waits for the mark. Each then copies the database
 * into an API of its own, so the two browsers measure the same data without sharing a server. Everything lives in
 * temporary run folders, deleted when the test (or the run) ends. A worker that is killed instead (a fixture timeout,
 * or Ctrl+C) cannot clean up: its `inventory-tracker-e2e-volume-*` folder stays in %TEMP% until a later run's
 * e2e/support/testRun.ts sweeps run folders more than a day old.
 *
 * **Why it is slow, and opt-in.** Through the API every movement costs one database write: about 7 to 10 ms each on the
 * owner's machine, whichever request writes it (a receipt, a line of a send or a completion, a line of a shipment;
 * measured on 2026-12-19, decision #346). A hundred thousand of them take 10 to 15 minutes. So the performance test runs
 * only when {@link performanceVariable} is set to 1, and is skipped otherwise; scripts\test.ps1 and CI skip it unless
 * the variable is set in their window.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRunFolder, ownersPort, requiredVariable, runFolderPrefix, runVariables } from './runSettings.ts';

/**
 * Set to 1 to run the performance check (`$env:INVENTORY_E2E_PERFORMANCE = '1'` in PowerShell, before `npm run e2e` or
 * scripts\test.ps1). Named with the harness's prefix, like every variable in e2e/support/runSettings.ts.
 */
export const performanceVariable = 'INVENTORY_E2E_PERFORMANCE';

/** PRD section 5: the sizes of the data set. */
export const sectionFive = {
  rawMaterials: 450,
  finishedProducts: 50,
  customers: 500,
  productionOrders: 1_000,
  salesOrders: 5_000,
  movements: 100_000,
} as const;

/** Names the performance test types into pickers, so it knows how many records each text matches. */
export const volumeNames = {
  rawMaterial: (index: number) => `Material ${String(index + 1).padStart(3, '0')}`,
  finishedProduct: (index: number) => `Product ${String(index + 1).padStart(2, '0')}`,
  customer: (index: number) => `Customer ${String(index + 1).padStart(3, '0')}`,
} as const;

/** What the performance test needs to know about the seeded records: which addresses to open. */
export interface VolumeFacts {
  /** The finished product whose recipe holds all 450 raw materials (16.28 and 16.29 with 450 lines). */
  readonly bigProductId: number;
  /** A small finished product (16.28 with a short recipe). */
  readonly smallProductId: number;
  /** A Completed order of the big product, 450 lines with every figure (16.7). */
  readonly bigCompletedOrder: number;
  /** A Completed order of a small product (16.7). */
  readonly smallCompletedOrder: number;
  /** A Created order of the big product: Send materials with 450 lines (16.8). */
  readonly bigCreatedOrder: number;
  /** A Created order of a small product: Send materials with a few lines (16.8). */
  readonly smallCreatedOrder: number;
  /** The one InProduction order, of the big product: Complete order and Request extra material with 450 lines. */
  readonly inProductionOrder: number;
  /** A customer with sales orders (16.19). */
  readonly customerId: number;
  /** A Shipped sales order with 10 lines (16.23). */
  readonly shippedSalesOrder: number;
  /** A Created sales order with 5 lines (16.23, the Ship dialog). */
  readonly createdSalesOrder: number;
  /** A raw material (16.28 without a recipe). */
  readonly rawMaterialId: number;
  /** The first unit (16.25). */
  readonly unitId: number;
  /** Counted through the API after seeding, for the report. */
  readonly counts: {
    readonly movements: number;
    readonly productionOrders: number;
    readonly salesOrders: number;
    readonly items: number;
    readonly customers: number;
  };
  /** How long the seeding took, in seconds, and how many requests it sent. */
  readonly seedSeconds: number;
  readonly seedRequests: number;
}

/** A running API on a copy of the seeded database. {@link VolumeApi.stop} stops it and deletes its folder. */
export interface VolumeApi {
  readonly baseURL: string;
  readonly facts: VolumeFacts;
  /** True for the worker that seeded (and so waited longest); for the report. */
  readonly seededHere: boolean;
  stop(): Promise<void>;
}

// The launcher, found from this file's place (both are in e2e/support/).
const launcher = fileURLToPath(new URL('./start-api.ts', import.meta.url));

/** The longest a second worker waits for the first to finish seeding. */
const seedWaitLimitMs = 40 * 60 * 1000;

/**
 * Returns an API on the section 5 data set, seeding it first if no other worker of this run has (see the file
 * comment). Call {@link VolumeApi.stop} when done, in a `finally`, so the API never outlives the test.
 */
export async function openSectionFiveVolume(): Promise<VolumeApi> {
  const runFolder = requiredVariable(runVariables.runFolder);
  // The shared copy lives inside the run's own folder, which the runner deletes when the run ends (testRun.ts).
  const shared = path.join(runFolder, 'section-5-volume');
  const lock = `${shared}.lock`;

  let seededHere = false;
  try {
    mkdirSync(lock);
    seededHere = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error;
    }
  }

  if (seededHere) {
    try {
      await seedSharedDatabase(shared);
    } catch (error) {
      // Tell a waiting worker at once, rather than letting it wait for the whole limit.
      mkdirSync(shared, { recursive: true });
      writeFileSync(path.join(shared, 'failed'), error instanceof Error ? error.message : String(error));
      throw error;
    }
  } else {
    await waitForSharedDatabase(shared);
  }

  const facts = JSON.parse(readFileSync(path.join(shared, 'facts.json'), 'utf8')) as VolumeFacts;
  const api = await startApi((databaseFolder) => {
    // A copy, so each browser's API has its own file and nothing one does can change what the other measures.
    for (const name of readdirSync(path.join(shared, 'database'))) {
      copyFileSync(path.join(shared, 'database', name), path.join(databaseFolder, name));
    }
  });
  return { baseURL: api.baseURL, facts, seededHere, stop: () => api.stop() };
}

/** Seeds a new API, stops it, and moves its database into `shared` with the facts and the "ready" mark. */
async function seedSharedDatabase(shared: string): Promise<void> {
  const api = await startApi(() => undefined);
  let facts: VolumeFacts;
  try {
    facts = await seed(api.baseURL);
  } catch (error) {
    // A half-seeded database is of no use: stop the API and delete its folder (disk space), then report.
    await api.stop();
    // The API's warnings and errors (its stderr) usually say why a request failed; add them to the failure.
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${reason}\nThe section 5 API wrote:\n${api.log().slice(-4000)}`);
  }
  // Stopped before the move: Windows does not let an open database file be moved.
  await api.stop({ keepDatabase: true });
  mkdirSync(shared, { recursive: true });
  // A rename within %TEMP% moves the files without copying them (both folders are on the same drive).
  renameSync(api.databaseFolder, path.join(shared, 'database'));
  rmSync(api.runFolder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  writeFileSync(path.join(shared, 'facts.json'), JSON.stringify(facts));
  writeFileSync(path.join(shared, 'ready'), 'ready');
}

/** Waits until the seeding worker has left the "ready" (or "failed") mark. */
async function waitForSharedDatabase(shared: string): Promise<void> {
  const deadline = Date.now() + seedWaitLimitMs;
  while (Date.now() < deadline) {
    if (existsSync(path.join(shared, 'ready'))) {
      return;
    }
    if (existsSync(path.join(shared, 'failed'))) {
      const reason = readFileSync(path.join(shared, 'failed'), 'utf8');
      throw new Error(`Seeding the section 5 volume failed in the other worker: ${reason}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error('The section 5 volume was not seeded within 40 minutes by the other worker.');
}

/** One API started by {@link startApi}. */
interface StartedApi {
  readonly baseURL: string;
  readonly runFolder: string;
  readonly databaseFolder: string;
  /** What the API wrote to stderr so far: its warnings and errors. */
  log(): string;
  stop(options?: { keepDatabase?: boolean }): Promise<void>;
}

/**
 * Starts the launcher on a new run folder and a free port, waits until `/health` answers, and returns it.
 * `prepareDatabase` may put a database into the folder first (the launcher's API opens `database/inventory.db`).
 */
async function startApi(prepareDatabase: (databaseFolder: string) => void): Promise<StartedApi> {
  // A run folder the launcher accepts: directly in %TEMP%, named with the harness's prefix (runSettings.ts,
  // isRunFolder). The launcher refuses any other folder, so its guarantees hold here too.
  const runFolder = mkdtempSync(path.join(os.tmpdir(), `${runFolderPrefix}volume-`));
  if (!isRunFolder(runFolder)) {
    throw new Error(`${runFolder} is not a harness run folder.`);
  }
  const databaseFolder = path.join(runFolder, 'database');
  mkdirSync(databaseFolder, { recursive: true });
  prepareDatabase(databaseFolder);

  const port = await freeLocalPort();
  const baseURL = `http://127.0.0.1:${port}`;
  // The child gets this worker's environment (the first Manager's made-up email and password, and the optional API
  // build path that scripts\test.ps1 may set), with this API's own port and folder in place of the run's.
  const child = spawn(process.execPath, [launcher], {
    env: { ...process.env, [runVariables.port]: String(port), [runVariables.runFolder]: runFolder },
    // stdin stays open: the launcher stops its API when that pipe closes, which is how stop() below ends it.
    stdio: ['pipe', 'ignore', 'pipe'],
    windowsHide: true,
  });
  let errors = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));

  let stopped = false;
  const stop = async (options: { keepDatabase?: boolean } = {}) => {
    if (!stopped) {
      stopped = true;
      await stopLauncher(child, exited);
    }
    if (!options.keepDatabase) {
      // Disk space: the copy is tens of megabytes; delete it as soon as the API has let go of it.
      rmSync(runFolder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    }
  };

  // The API's first start migrates the database; a copied database starts faster.
  const deadline = Date.now() + 120_000;
  while (true) {
    if (child.exitCode !== null) {
      await stop();
      throw new Error(`The section 5 API stopped while starting: ${errors.trim()}`);
    }
    try {
      const response = await fetch(`${baseURL}/health`);
      if (response.status === 200) {
        break;
      }
    } catch {
      // Not listening yet.
    }
    if (Date.now() > deadline) {
      await stop();
      throw new Error(`The section 5 API did not answer /health within 2 minutes. ${errors.trim()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { baseURL, runFolder, databaseFolder, log: () => errors, stop };
}

/** Closes the launcher's input, which makes it stop its API and exit; forces it after 20 seconds. */
async function stopLauncher(child: ChildProcess, exited: Promise<void>): Promise<void> {
  if (child.exitCode !== null) {
    return;
  }
  child.stdin?.end();
  const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 20_000));
  if ((await Promise.race([exited, timeout])) === 'timeout') {
    child.kill();
    await exited;
  }
}

/** A free port on 127.0.0.1, never the owner's (the same rule as testRun.ts, whose helper is private). */
async function freeLocalPort(): Promise<number> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const port = await new Promise<number>((resolve, reject) => {
      const server = createServer();
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        server.close(() => resolve(typeof address === 'object' && address !== null ? address.port : 0));
      });
    });
    if (port !== 0 && port !== ownersPort) {
      return port;
    }
  }
  throw new Error('No free local port was found for the section 5 API.');
}

/** A small JSON client for one API, as the first Manager, counting its requests. */
class VolumeClient {
  readonly #baseURL: string;
  #authorization = '';
  requests = 0;

  constructor(baseURL: string) {
    this.#baseURL = baseURL;
  }

  async signIn(): Promise<void> {
    const body = await this.call<{ accessToken: string }>('POST', '/auth/sign-in', 200, {
      email: requiredVariable(runVariables.adminEmail),
      password: requiredVariable(runVariables.adminPassword),
    });
    this.#authorization = `Bearer ${body.accessToken}`;
  }

  /** Sends one request under /api/v1 and fails with the API's own message unless the status is `expected`. */
  async call<T>(method: string, apiPath: string, expected: number, body?: unknown): Promise<T> {
    this.requests += 1;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.#authorization !== '') {
      headers.Authorization = this.#authorization;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    // Node.js's built-in fetch, the same as a browser's. Its connections are kept open and reused between requests.
    const response = await fetch(`${this.#baseURL}/api/v1${apiPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (response.status !== expected) {
      throw new Error(`${method} ${apiPath} answered ${response.status}, expected ${expected}: ${text.slice(0, 500)}`);
    }
    return (text === '' ? undefined : JSON.parse(text)) as T;
  }
}

/**
 * Runs `work` for every value, at most `lanes` at a time, and waits for all of them.
 *
 * Only short writes go in parallel. The API takes SQLite's one write lock for each changing request and waits up to 30
 * seconds for it (src/InventoryTracker.Api/Data/WriteTransaction.cs). With several requests that each hold it for about
 * half a second (a 450-line order), one of them can keep losing the race for the lock and give up after 30 seconds
 * with a 500 "database is locked" (seen on 2026-12-19 creating orders four at a time; reported, decision #346). So
 * orders are created, sent and completed one at a time.
 */
async function inParallel<T>(values: readonly T[], work: (value: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < values.length) {
      const index = next;
      next += 1;
      await work(values[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, values.length) }, lane));
}

/** Short writes go four at a time: SQLite writes one at a time anyway, so more would only queue in the API. */
const lanes = 4;

/** Numbers 0 to `count - 1`, for the loops below. */
const upTo = (count: number) => Array.from({ length: count }, (_, index) => index);

/** The parts of a production order detail the seed reads (design 5.7). */
interface OrderDetail {
  readonly number: number;
  readonly lines: readonly { readonly itemId: number; readonly estimate: { readonly nominalSend: number } | null }[];
}

/** One line of progress on the worker's output, so a long seed shows where it is. */
function progress(started: number, what: string): void {
  process.stdout.write(`Section 5 volume, ${Math.round((Date.now() - started) / 1000)} s: ${what}\n`);
}

/**
 * Writes the data set and returns its facts. The plan, in the order written:
 *
 * 1. units kg, Bag and L; 450 raw materials and 50 finished products; 1,000,000 of each raw material received;
 * 2. recipes: Product 01 uses all 450 materials at 0.001 per unit; each other product uses 1 to 10 materials at 0.5;
 * 3. 500 customers, every fifth with notes;
 * 4. 1,000 production orders, one at a time: 2 of Product 01 and 598 small ones sent and completed (every tenth small
 *    one 5% over the ordered quantity, which makes variance notifications), 100 cancelled while Created, 299 left
 *    Created (5 of them of Product 01), and one of Product 01 left InProduction at the very end;
 * 5. 5,000 sales orders of 1 to 10 lines of either item type; 4,500 shipped, 250 cancelled, 250 left Created; then
 *    every tenth customer deactivated;
 * 6. receipts of 1 unit, spread over the raw materials, until the movements reach 100,000.
 *
 * The PRD's sales orders are spread over a year; through the API they are all dated now, which no screen measured here
 * depends on.
 */
async function seed(baseURL: string): Promise<VolumeFacts> {
  const started = Date.now();
  const api = new VolumeClient(baseURL);
  await api.signIn();
  // A receipt may not be dated later than today in UTC (AC-09.2); yesterday is always allowed.
  const receiptDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // 1. Units, items, receipts.
  const units: number[] = [];
  for (const name of ['kg', 'Bag', 'L']) {
    units.push((await api.call<{ id: number }>('POST', '/units', 201, { name })).id);
  }
  const rawIds = new Array<number>(sectionFive.rawMaterials);
  await inParallel(upTo(sectionFive.rawMaterials), async (index) => {
    const item = await api.call<{ id: number }>('POST', '/items', 201, {
      name: volumeNames.rawMaterial(index),
      type: 'RawMaterial',
      unitId: units[index % units.length],
    });
    rawIds[index] = item.id;
    await api.call('POST', '/receipts', 201, { itemId: item.id, quantity: 1_000_000, receiptDate });
  });
  const productIds = new Array<number>(sectionFive.finishedProducts);
  await inParallel(upTo(sectionFive.finishedProducts), async (index) => {
    const product = await api.call<{ id: number }>('POST', '/items', 201, {
      name: volumeNames.finishedProduct(index),
      type: 'FinishedProduct',
      unitId: units[1],
    });
    productIds[index] = product.id;
  });

  // 2. Recipes. 37 has no factor in common with 450, so the 1 to 10 materials of a small recipe are all different.
  const bigProduct = productIds[0] as number;
  const smallProducts = productIds.slice(1);
  await api.call('PUT', `/items/${bigProduct}/recipe`, 200, {
    lines: rawIds.map((itemId) => ({ itemId, amountPerUnit: 0.001 })),
  });
  await inParallel(smallProducts, async (productId, index) => {
    const lines = upTo(1 + (index % 10)).map((k) => ({
      itemId: rawIds[(index * 7 + k * 37) % rawIds.length] as number,
      amountPerUnit: 0.5,
    }));
    await api.call('PUT', `/items/${productId}/recipe`, 200, { lines });
  });

  // 3. Customers.
  const customerIds = new Array<number>(sectionFive.customers);
  await inParallel(upTo(sectionFive.customers), async (index) => {
    const customer = await api.call<{ id: number }>('POST', '/customers', 201, {
      name: volumeNames.customer(index),
      notes: index % 5 === 0 ? `Deliveries before 10:00.\nAsk for receiving, dock ${index % 7}.` : null,
    });
    customerIds[index] = customer.id;
  });
  progress(started, 'items, receipts, recipes and customers written');

  // 4. Production orders, one at a time (see inParallel). Every completion leaves nothing in production storage, so
  //    each order's estimate is the plan, and the nominal send of each line is inside its accepted range (AC-15.2).
  type Fate = 'complete' | 'cancel' | 'created';
  const plan: { productId: number; fate: Fate }[] = [
    ...upTo(2).map(() => ({ productId: bigProduct, fate: 'complete' as Fate })),
    ...upTo(598).map((index) => ({ productId: smallProducts[index % smallProducts.length] as number, fate: 'complete' as Fate })),
    ...upTo(100).map((index) => ({ productId: smallProducts[index % smallProducts.length] as number, fate: 'cancel' as Fate })),
    ...upTo(299).map((index) => ({
      productId: index % 60 === 0 ? bigProduct : (smallProducts[index % smallProducts.length] as number),
      fate: 'created' as Fate,
    })),
  ];
  const orders: OrderDetail[] = [];
  let smallCompleted = 0;
  const sendNominal = (order: OrderDetail) =>
    api.call('POST', `/production-orders/${order.number}/send`, 200, {
      lines: order.lines.map((line) => ({ itemId: line.itemId, quantity: line.estimate?.nominalSend ?? 0 })),
    });
  for (const step of plan) {
    const order = await api.call<OrderDetail>('POST', '/production-orders', 201, { finishedProductId: step.productId, orderedQuantity: 1000 });
    orders.push(order);
    if (step.fate === 'complete') {
      await sendNominal(order);
      const over = step.productId !== bigProduct && smallCompleted % 10 === 0;
      if (step.productId !== bigProduct) smallCompleted += 1;
      // AC-19.1: no leftover, so no reason is needed.
      await api.call('POST', `/production-orders/${order.number}/complete`, 200, {
        producedQuantity: over ? 1050 : 1000,
        lines: order.lines.map((line) => ({ itemId: line.itemId, leftover: 0 })),
      });
    } else if (step.fate === 'cancel') {
      await api.call('POST', `/production-orders/${order.number}/cancel`, 200, { reason: 'Plan changed.' });
    }
  }
  progress(started, '999 production orders written');

  // 5. Sales orders: 1 to 10 lines from all 500 items. 37 has no factor in common with 500, so a sales order never
  //    names an item twice. A sales order with index i has 1 + (i % 10) lines; it is cancelled when i % 20 is 3,
  //    left Created when i % 20 is 4, and shipped otherwise.
  const allItems = [...rawIds, ...productIds];
  const salesOrderNumbers = new Array<number>(sectionFive.salesOrders);
  await inParallel(upTo(sectionFive.salesOrders), async (index) => {
    const lines = upTo(1 + (index % 10)).map((k) => ({
      itemId: allItems[(index * 13 + k * 37) % allItems.length] as number,
      quantity: 1 + (k % 5),
    }));
    const salesOrder = await api.call<{ number: number }>('POST', '/sales-orders', 201, {
      customerId: customerIds[index % customerIds.length],
      customerReference: index % 3 === 0 ? `PO-${10_000 + index}` : null,
      lines,
    });
    salesOrderNumbers[index] = salesOrder.number;
  });
  progress(started, '5,000 sales orders written');
  await inParallel(salesOrderNumbers, async (number, index) => {
    if (index % 20 === 3) {
      await api.call('POST', `/sales-orders/${number}/cancel`, 200, { reason: 'Customer changed the order.' });
    } else if (index % 20 !== 4) {
      await api.call('POST', `/sales-orders/${number}/ship`, 200, { note: `Delivery note ${number}` });
    }
  });
  await inParallel(
    customerIds.filter((_, index) => index % 10 === 9),
    async (id) => {
      await api.call('POST', `/customers/${id}/deactivate`, 200);
    },
  );
  progress(started, 'shipments written');

  // The one order in production, last, so it blocked no other send (AC-15.10).
  const inProduction = await api.call<OrderDetail>('POST', '/production-orders', 201, { finishedProductId: bigProduct, orderedQuantity: 1000 });
  await sendNominal(inProduction);

  // 6. Receipts of 1 unit until the movements reach the PRD's 100,000.
  const total = async (listPath: string) =>
    (await api.call<{ totalCount: number }>('GET', `${listPath}?pageSize=1`, 200)).totalCount;
  const missing = sectionFive.movements - (await total('/movements'));
  await inParallel(upTo(Math.max(missing, 0)), async (index) => {
    await api.call('POST', '/receipts', 201, { itemId: rawIds[index % rawIds.length], quantity: 1, receiptDate });
    if (index % 10_000 === 9_999) progress(started, `${index + 1} of ${missing} receipts written`);
  });

  // Counted through the API, so the report quotes what the screens really have behind them.
  const counts = {
    movements: await total('/movements'),
    productionOrders: await total('/production-orders'),
    salesOrders: await total('/sales-orders'),
    items: await total('/items'),
    customers: await total('/customers'),
  };
  progress(started, `done: ${JSON.stringify(counts)}`);

  const first = (test: (step: (typeof plan)[number]) => boolean) => (orders[plan.findIndex(test)] as OrderDetail).number;
  return {
    bigProductId: bigProduct,
    smallProductId: smallProducts[9] as number,
    bigCompletedOrder: first((step) => step.fate === 'complete' && step.productId === bigProduct),
    smallCompletedOrder: first((step) => step.fate === 'complete' && step.productId !== bigProduct),
    bigCreatedOrder: first((step) => step.fate === 'created' && step.productId === bigProduct),
    smallCreatedOrder: first((step) => step.fate === 'created' && step.productId !== bigProduct),
    inProductionOrder: inProduction.number,
    customerId: customerIds[0] as number,
    // Index 9 has 10 lines and is shipped. A Created order has i % 20 === 4, so 5 lines (i % 10 === 4): index 4.
    shippedSalesOrder: salesOrderNumbers[9] as number,
    createdSalesOrder: salesOrderNumbers[4] as number,
    rawMaterialId: rawIds[0] as number,
    unitId: units[0] as number,
    counts,
    seedSeconds: Math.round((Date.now() - started) / 100) / 10,
    seedRequests: api.requests,
  };
}
