import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { postgresDatabase } from "../apps/worker/src/adapters/postgres-driver.ts";
import { backupSite, unpackBackup } from "./site-backup.mjs";
import { databaseTarget, inspectRPC } from "./site-database.mjs";
import { sha256 } from "./site-package-verify.mjs";

const fn = "palsproxy_identity_v1";
const privateFile = { mode: 0o600, flag: "wx" };
export function readPrivate(path) {
  const s = lstatSync(path);
  if (!s.isFile() || s.mode & 0o077)
    throw Error("Expected a private regular file (chmod 600)");
  return readFileSync(path, "utf8");
}

export function connection(home, origin) {
  const { DATABASE_URL: url } = parseEnv(
    readPrivate(join(home, "migration.env")),
  );
  databaseTarget(origin, url);
  return { url, ca: readFileSync(join(home, "supabase-ca.crt"), "utf8") };
}

async function localBackup(home, source, plan, rpc) {
  const id = randomUUID(),
    key = join(home, "backup.key");
  if (!existsSync(key))
    writeFileSync(key, randomBytes(32).toString("hex"), privateFile);
  const archive = join(home, id + ".bin");
  const digest = await backupSite(
    {
      ...source,
      schema: "palsproxy",
      secret: readPrivate(key).trim(),
      bucket: "local",
      plan,
      id,
      rpc,
    },
    async (method, _, path) =>
      method === "put"
        ? copyFileSync(path, archive, constants.COPYFILE_EXCL)
        : copyFileSync(archive, path),
  );
  writeFileSync(archive + ".sha256", digest, privateFile);
  console.log("Verified encrypted backup / 加密备份已回读校验", id + ".bin");
}

export async function extractBackup(home, name, rehearse) {
  if (!/^[a-f0-9-]{36}\.bin$/.test(name)) throw Error("Invalid backup name");
  const file = join(home, name);
  const dest = rehearse
    ? mkdtempSync(join(tmpdir(), "pp-rehearse-"))
    : file + ".restore";
  if (!rehearse) mkdirSync(dest, { mode: 0o700 });
  try {
    const meta = await unpackBackup(
      file,
      dest,
      readPrivate(join(home, "backup.key")).trim(),
      readPrivate(file + ".sha256").trim(),
    );
    if (meta.id + ".bin" !== name) throw Error("Wrong backup");
    if (rehearse) {
      rehearse(dest, meta);
      console.log(
        "Isolated restore verified / 隔离恢复通过，账本版本",
        meta.plan.ledger.length,
      );
    }
  } catch (error) {
    if (!rehearse) rmSync(dest, { recursive: true, force: true });
    throw error;
  } finally {
    if (rehearse) rmSync(dest, { recursive: true, force: true });
  }
}

export async function prepareLocalDatabase({
  source,
  home,
  tmp,
  site,
  install,
  apply,
  recheck,
  identity,
  cloud,
  progress = console.log,
}) {
  const db = postgresDatabase({
    ...source,
    schema: "palsproxy",
    connectTimeoutMs: 15000,
    statementTimeoutMs: 8000,
    lockTimeoutMs: 3000,
  });
  const pending = join(home, "install.pending");
  const signature = "public." + fn + "(text,jsonb,text)";
  try {
    const migrations = Object.entries(site.manifest.files)
      .filter(([name]) =>
        /^packages\/database\/postgres\/migrations\/\d{4}_[a-z0-9_]+\.sql$/.test(
          name,
        ),
      )
      .sort(([a], [b]) => a.localeCompare(b));
    const inspect = () =>
      db.transaction(async (tx) => {
        const { present } = await tx.first(
          "SELECT to_regnamespace('palsproxy') IS NOT NULL AS present",
        );
        const rpc = await inspectRPC(tx, signature);
        if (!present && !rpc && install) return null;
        if (
          !present ||
          (rpc && rpc.marker !== "palsproxy identity v1 palsproxy") ||
          (!install && !rpc?.acl)
        )
          throw Error("Unexpected database or RPC owner");
        if (
          install &&
          (!existsSync(pending) ||
            readPrivate(pending) !== identity ||
            (await tx.first("SELECT 1 FROM instance_state LIMIT 1")))
        )
          throw Error("This project already has a site");
        const { rows } = await tx.query(
          "SELECT version,name,sha256 FROM palsproxy_migrations ORDER BY version",
        );
        if (
          !rows.length ||
          rows.some(
            (r, i) =>
              r.version !== i + 1 ||
              migrations[i]?.[0] !==
                "packages/database/postgres/migrations/" + r.name ||
              migrations[i][1].sha256 !== r.sha256,
          )
        )
          throw Error("Migration ledger mismatch");
        return { rpc, ledger: rows };
      }, true);
    const before = await inspect();
    if (!install) {
      for (const tool of ["pg_dump", "pg_restore"])
        execFileSync(tool, ["--version"], { stdio: "pipe", timeout: 10000 });
    }
    if (cloud && apply) await recheck();
    const review = await cloud?.prepare({ before, source, inspect, db });
    if (!apply) return review;
    if (install) {
      if (!existsSync(pending)) writeFileSync(pending, identity, privateFile);
      if (readPrivate(pending) !== identity)
        throw Error("Installation identity changed");
    } else if (!cloud) {
      progress("Create and verify encrypted backup / 生成并回读加密备份");
      await localBackup(home, source, site.record, before.rpc);
    }
    await recheck();
    if (JSON.stringify(await inspect()) !== JSON.stringify(before))
      throw Error("Database changed during preparation");
    const file = join(tmp, "database.env");
    writeFileSync(file, "DATABASE_URL=" + source.url + "\n", privateFile);
    writeFileSync(join(tmp, "supabase-ca.crt"), source.ca, privateFile);
    progress("Apply migrations and check RPC / 执行迁移并验证 RPC 权限");
    const result = JSON.parse(
      execFileSync(
        process.execPath,
        [
          "apps/worker/tools/postgres-migrate.mjs",
          "--env-file",
          file,
          "--supabase-identity-function",
          fn,
          "--apply",
        ],
        { cwd: site.dir, stdio: "pipe", env: { HOME: tmp }, timeout: 180000 },
      ),
    );
    const final = await inspect();
    if (
      !result.rpc_installed ||
      !final?.rpc?.restricted ||
      final.ledger.length !== migrations.length ||
      result.version !== migrations.length
    )
      throw Error("RPC permissions failed");
    await db.transaction(async (tx) => {
      await tx.query("SET LOCAL ROLE service_role");
      const row = await tx.first(
        "SELECT public.palsproxy_identity_v1('routing_rules_read','{}'::jsonb) AS value",
      );
      if (!Number.isSafeInteger(row?.value?.revision))
        throw Error("RPC check failed");
    }, true);
    return final;
  } finally {
    if (!cloud?.retained(db)) await db.dispose();
  }
}
