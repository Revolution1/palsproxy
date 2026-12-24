import { execFileSync } from "node:child_process";
import { sha256 } from "../../../../tools/site-package-verify.mjs";
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { postgresDatabase } from "../../src/adapters/postgres-driver.ts";
import { migratePostgres } from "../../src/database/postgres-migrations.ts";
import { installSupabaseIdentity } from "../../src/database/supabase-identity-install.ts";
import { prepareLocalDatabase } from "../../../../tools/installer-database.mjs";
import { runSite } from "../../../../tools/site-installer.mjs";

// Disposable TLS PostgreSQL, real pg_dump and isolated Docker restore.
// Only Cloudflare APIs, R2 transport and the final upload are simulated.
export async function rehearseCloud({
  source,
  site,
  home,
  tmp,
  request,
  run,
  settings,
  bundle,
}) {
  const test = new URL(source.url);
  assert.equal(test.hostname, "127.0.0.1");
  test.pathname = "/cloud_test";
  const target = { ...source, url: test.href };
  const db = postgresDatabase({
    ...target,
    schema: "palsproxy",
    connectTimeoutMs: 10000,
    statementTimeoutMs: 30000,
    lockTimeoutMs: 5000,
  });
  const migrations = Object.entries(site.manifest.files)
    .filter(([key]) => key.startsWith("packages/database/postgres/migrations/"))
    .sort()
    .map(([key, { sha256 }], i) => ({
      version: i + 1,
      name: key.split("/").at(-1),
      sql: readFileSync(join(site.dir, key), "utf8"),
      sha256,
    }));
  const stored = join(tmp, "r2.bin");
  let fail,
    reads = 0,
    writes = 0,
    name;
  const approved = {
    ...site,
    record: { ...site.record, site_upgrade_from: [site.record.from] },
  };
  const execute = (apply) =>
    runSite({
      site: approved,
      home,
      tmp: mkdtempSync(join(tmp, "cloud-")),
      install: false,
      cloud: true,
      apply,
      token: "deployment",
      request,
      run(cwd, args, token, account) {
        // The enclosing installer test has already run Wrangler against this package.
        if (args[0] === "--version") return site.manifest.wrangler;
        if (args.includes("--dry-run")) return;
        if (args[0] !== "r2") {
          run(cwd, args);
          throw Error("Simulated lost publish response");
        }
        assert.equal(token, "backup-only");
        assert.equal(account, settings.CLOUDFLARE_ACCOUNT_ID);
        assert.match(
          args[3],
          /^synthetic-bucket\/site-upgrades\/[a-f0-9-]+\.bin$/,
        );
        const file = args.at(-1);
        if (args[2] === "put") {
          name = args[3].split("/").at(-1);
          writes++;
          reads = 0;
          copyFileSync(file, stored);
        } else {
          reads++;
          if (fail === reads) writeFileSync(file, "corrupt");
          else copyFileSync(stored, file);
        }
      },
      database: (options) =>
        prepareLocalDatabase({ ...options, source: target }),
    });
  try {
    await migratePostgres(db, migrations.slice(0, 113));
    await installSupabaseIdentity(db);
    await db.transaction(async (tx) => {
      await tx.query(
        "INSERT INTO instance_state(id,site_name,setup_key,setup_request_hash,initialized_at) VALUES (1,'Example','example','example','2026-01-01')",
      );
      await tx.query(
        "INSERT INTO members(id,display_name,normalized_email,role,status,created_at) VALUES ('example','Example','owner@example.invalid','owner','active','2026-01-01')",
      );
    });
    const version = async () =>
      db.transaction(
        async (tx) =>
          (
            await tx.first(
              "SELECT max(version) AS version FROM palsproxy_migrations",
            )
          ).version,
        true,
      );
    writeFileSync(
      join(home, "backup.env"),
      "SITE_BACKUP_BUCKET=synthetic-bucket\nSITE_BACKUP_TOKEN=backup-only\n",
      { mode: 0o600 },
    );
    const approval = await execute();
    assert.match(approval, /^[a-f0-9]{64}$/);
    await assert.rejects(execute("0".repeat(64)), /approval changed/);
    await db.transaction((tx) =>
      tx.query(
        "SELECT pg_advisory_lock(hashtextextended('palsproxy:cloud-upgrade',0))",
      ),
    );
    await assert.rejects(execute(approval), /Another cloud upgrade/);
    await db.transaction((tx) =>
      tx.query(
        "SELECT pg_advisory_unlock(hashtextextended('palsproxy:cloud-upgrade',0))",
      ),
    );
    assert.equal(writes, 0);
    fail = 1;
    await assert.rejects(execute(approval), /digest mismatch/);
    assert.equal(await version(), 113);
    // The receipt is valid, but a backup with no active owner cannot be accepted.
    await db.transaction((tx) =>
      tx.query("UPDATE members SET status='suspended' WHERE role='owner'"),
    );
    fail = 0;
    await assert.rejects(execute(approval), /Isolated recovery failed/);
    assert.equal(await version(), 113);
    await db.transaction((tx) =>
      tx.query("UPDATE members SET status='active' WHERE role='owner'"),
    );
    fail = 2;
    await assert.rejects(
      execute(approval),
      /Recovery point or database changed/,
    );
    assert.equal(await version(), migrations.length);
    await assert.rejects(execute(approval), /approval changed/);
    fail = 0;
    await execute(await execute());
    assert.equal(reads, 2);
    copyFileSync(stored, join(home, name));
    writeFileSync(join(home, name + ".sha256"), sha256(readFileSync(stored)), {
      mode: 0o600,
    });
    const result = execFileSync(
      process.execPath,
      [bundle, "rehearse", home, name],
      {
        env: { PATH: process.env.PATH, HOME: process.env.HOME },
        encoding: "utf8",
        stdio: "pipe",
        timeout: 300000,
      },
    );
    assert.match(result, /Isolated restore verified/);
    console.log(
      "Verified cloud backup, isolated restore, migration, loss before cutover and fresh approval",
    );
  } finally {
    await db.dispose();
  }
}
