import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { createTestWorker } from "./miniflare.ts";
import { migrationStatements } from "./migration-statements.ts";

const migrations = new URL(
  "../../../../packages/database/migrations/",
  import.meta.url,
);
const database = { DB: "circle-test" };
const minimal = {
  modules: true,
  script: 'export default {fetch(){return new Response("fixture")}}',
  compatibilityDate: "2026-08-06",
} as const;

type Worker = ReturnType<typeof createTestWorker>;
type Database = Awaited<ReturnType<Worker["getD1Database"]>>;

async function files() {
  return (await readdir(migrations)).filter((n) => n.endsWith(".sql")).sort();
}

async function install(db: Database, names: string[]) {
  for (const name of names) {
    // One transaction per migration, including triggers with internal semicolons.
    const sql = migrationStatements(
      await readFile(new URL(name, migrations), "utf8"),
    );
    if (sql.length) await db.batch(sql.map((s) => db.prepare(s)));
  }
}

const temporary = () => mkdtemp(join(tmpdir(), "pp-test-d1-"));
const cleanup = (path: string) => rm(path, { recursive: true, force: true });
let template: string | undefined;

// Node invokes this once per test runner. Only publish a closed, empty database.
// The parent owns the temporary directory. No persisted state crosses test runs.
export async function globalSetup() {
  template = await temporary();
  try {
    const mf = createTestWorker({
      ...minimal,
      d1Databases: database,
      resourcePersistencePath: template,
    });
    try {
      await install(await mf.getD1Database("DB"), await files());
    } finally {
      await mf.dispose();
    }
    process.env.PALSPROXY_TEST_D1_TEMPLATE = template;
  } catch (error) {
    await globalTeardown();
    throw error;
  }
}

export async function globalTeardown() {
  if (template) await cleanup(template);
  delete process.env.PALSPROXY_TEST_D1_TEMPLATE;
}

export async function testDatabase(
  t: TestContext,
  options: {
    migrationsThrough?: string;
    extraMigrations?: string[];
    persistPath?: string;
  } = {},
  worker: Parameters<typeof createTestWorker>[0] = minimal,
) {
  const seed =
    !options.migrationsThrough &&
    !options.extraMigrations &&
    !options.persistPath
      ? process.env.PALSPROXY_TEST_D1_TEMPLATE
      : undefined;
  const copy = seed ? await temporary() : undefined;
  let mf: Worker | undefined;
  t.after(async () => {
    try {
      await mf?.dispose();
    } finally {
      if (copy) await cleanup(copy);
    }
  });
  if (seed && copy) await cp(seed, copy, { recursive: true });
  mf = createTestWorker({
    ...worker,
    d1Databases: database,
    resourcePersistencePath: copy ?? options.persistPath,
  });
  const db = await mf.getD1Database("DB");
  // Standalone tests, historical upgrades and backup tests run the actual files.
  const all = seed ? [] : await files();
  const through = options.migrationsThrough;
  const initial = through ? all.filter((name) => name <= through) : all;
  await install(db, [...initial, ...(options.extraMigrations ?? [])]);
  return { mf, db, upgrade: () => install(db, all.slice(initial.length)) };
}
