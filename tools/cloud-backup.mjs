import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual, parseEnv } from "node:util";
import { samePair } from "../packages/contracts/src/recommendations.ts";
import { backupSite, checksum } from "./site-backup.mjs";
import { readPrivate } from "./installer-database.mjs";
import { sha256 } from "./site-package-verify.mjs";
import { verifyRestore } from "./cloud-restore.mjs";

export async function privateBucket(account, bucket, token, request) {
  if (
    !token ||
    !/^[a-f0-9]{32}$/.test(account) ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)
  )
    throw Error("Check backup configuration");
  async function domains(kind) {
    const res = await request(
      "https://api.cloudflare.com/client/v4/accounts/" +
        account +
        "/r2/buckets/" +
        bucket +
        "/domains/" +
        kind,
      {
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: "Bearer " + token },
      },
    );
    const body = await res.json();
    if (!res.ok || !body.success) throw Error("Cannot check backup bucket");
    return body.result;
  }
  const managed = await domains("managed"),
    custom = await domains("custom");
  if (
    managed.enabled !== false ||
    !Array.isArray(custom.domains) ||
    custom.domains.length
  )
    throw Error("Expected a private R2 bucket");
}

// Only the single-use maintenance process receives these credentials.
// Retain the PG session lock until we have checked the serving version.
export function cloudBackup({
  home,
  tmp,
  site,
  settings,
  state,
  apply,
  request,
  run,
  progress,
  deployToken,
}) {
  const { record } = site;
  const { live, worker } = state;
  if (
    !live ||
    state.agentOnly ||
    !record.site_upgrade_from?.some((p) => samePair(p, live)) ||
    !samePair({ ...live, agent: record.agent }, live)
  )
    throw Error("No reviewed cloud path");
  const account = settings.CLOUDFLARE_ACCOUNT_ID;
  function config() {
    const { SITE_BACKUP_BUCKET: bucket, SITE_BACKUP_TOKEN: token } = parseEnv(
      readPrivate(join(home, "backup.env")),
    );
    const secret = readPrivate(join(home, "backup.key")).trim();
    if (
      !/^[a-f0-9]{64}$/.test(secret) ||
      !bucket ||
      token === deployToken ||
      token === secret ||
      deployToken === secret
    )
      throw Error("Check backup configuration");
    return { secret, bucket, token };
  }
  const initial = config();
  const { bucket, secret, token } = initial;
  async function check() {
    if (!isDeepStrictEqual(config(), initial))
      throw Error("Backup configuration changed");
    await privateBucket(account, bucket, token, request);
  }
  const store = (method, object, file) =>
    run(
      tmp,
      ["r2", "object", method, object, "--remote", "--file", file],
      token,
      account,
    );
  let connection, inspectCurrent, digest, id;
  return {
    async prepare({ db, source, before, inspect }) {
      progress("Check private backup bucket and source / 核对私有备份桶与原库");
      await check();
      const { rpc, ledger } = before;
      if (!rpc.restricted || !rpc.exclusive || rpc.owner !== "postgres")
        throw Error("Unexpected RPC permissions");
      const plan = {
        settings,
        worker,
        source: live.panel.version,
        target: record.deployment_commit,
        package: sha256(JSON.stringify(site.manifest)),
        bucket,
        ledger,
      };
      const approval = sha256(JSON.stringify([plan, secret, rpc]));
      if (!apply) {
        progress(
          "Review the site, backup bucket and migration ledger / 核对站点、备份桶与迁移账本",
        );
        console.log(
          "R2",
          bucket,
          "·",
          ledger.length,
          "→",
          Object.keys(site.manifest.files).filter((k) =>
            k.startsWith("packages/database/postgres/migrations/"),
          ).length,
        );
        console.log(
          "Manual approval only / 仅限人工确认后追加 --apply",
          approval,
        );
        return approval;
      }
      if (approval !== apply) throw Error("Cloud approval changed");
      const lock = await db.transaction((tx) =>
        tx.first(
          "SELECT pg_try_advisory_lock(hashtextextended('palsproxy:cloud-upgrade',0)) AS acquired",
        ),
      );
      if (!lock.acquired) throw Error("Another cloud upgrade is running");
      connection = db;
      inspectCurrent = inspect;
      id = randomUUID();
      progress(
        "Upload encrypted archive and read it back / 上传并回读独立加密备份",
      );
      digest = await backupSite(
        { ...source, schema: "palsproxy", bucket, secret, id, rpc, plan },
        store,
        (dir, meta) => {
          progress(
            "Restore into isolated PostgreSQL and test the RPC / 隔离恢复并验证账本和 RPC",
          );
          verifyRestore(dir, meta);
        },
      );
      console.log("Recovery point / 请在站点外保留恢复点", id + ".bin", digest);
      await check();
    },
    async confirm(final) {
      if (
        !digest ||
        !final ||
        !final.rpc.exclusive ||
        final.rpc.owner !== "postgres"
      )
        throw Error("Missing verified database");
      progress(
        "Recheck recovery point and database / 切流前复核恢复点、账本和 RPC",
      );
      await check();
      const path = join(tmp, "recovery.bin");
      await store("get", bucket + "/site-upgrades/" + id + ".bin", path);
      if (
        (await checksum(path)) !== digest ||
        !isDeepStrictEqual(await inspectCurrent(), final)
      )
        throw Error("Recovery point or database changed");
    },
    retained: (db) => connection === db,
    close: async () => connection?.dispose(),
  };
}
