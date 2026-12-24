import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  appendFileSync,
  openSync,
  closeSync,
  readSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { execFileSync } from "node:child_process";

const options = { stdio: ["ignore", "pipe", "pipe"], timeout: 120000 };
function key(hex) {
  if (!/^[a-f0-9]{64}$/.test(hex ?? ""))
    throw Error("Missing off-site backup key");
  return Buffer.from(hex, "hex");
}
export async function checksum(path) {
  const sha = createHash("sha256");
  for await (const chunk of createReadStream(path)) sha.update(chunk);
  return sha.digest("hex");
}
export async function unpackBackup(file, dir, secret, expected) {
  if (!expected || (await checksum(file)) !== expected)
    throw Error("Backup digest mismatch");
  const iv = Buffer.alloc(12),
    tag = Buffer.alloc(16),
    n = statSync(file).size;
  const fd = openSync(file, "r");
  try {
    readSync(fd, iv, 0, 12, 0);
    readSync(fd, tag, 0, 16, n - 16);
  } finally {
    closeSync(fd);
  }
  const cipher = createDecipheriv("aes-256-gcm", key(secret), iv);
  cipher.setAuthTag(tag);
  const tar = join(dir, "restore.tar");
  await pipeline(
    createReadStream(file, { start: 12, end: n - 17 }),
    cipher,
    createWriteStream(tar, { mode: 0o600, flags: "wx" }),
  );
  execFileSync(
    "tar",
    ["-xf", tar, "-C", dir, "schema.dump", "metadata.json"],
    options,
  );
  const meta = JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8"));
  const dump = join(dir, "schema.dump");
  const toc = execFileSync("pg_restore", ["--list", dump], options).toString();
  if (
    !toc.includes("TABLE DATA " + meta.schema + " palsproxy_migrations ") ||
    !meta.rpc.definition ||
    !meta.rpc.acl ||
    !meta.rpc.marker
  )
    throw Error("Incomplete backup");
  return meta;
}

export async function backupSite(
  { url, ca, schema, secret, bucket, plan, id, rpc },
  store,
  rehearse,
) {
  key(secret);
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket ?? ""))
    throw Error("Missing private backup bucket");
  const dir = mkdtempSync(join(tmpdir(), "pp-backup-"));
  try {
    const db = new URL(url),
      root = join(dir, "ca.crt");
    writeFileSync(root, ca, { mode: 0o600 });
    execFileSync(
      "pg_dump",
      [
        "--no-password",
        "--format=custom",
        "--no-owner",
        "--schema=" + schema,
        "--file=schema.dump",
      ],
      {
        ...options,
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          PGHOST: db.hostname,
          PGPORT: db.port || "5432",
          PGUSER: decodeURIComponent(db.username),
          PGPASSWORD: decodeURIComponent(db.password),
          PGDATABASE: db.pathname.slice(1),
          PGSSLROOTCERT: root,
          PGSSLMODE: "verify-full",
          PGCONNECT_TIMEOUT: "15",
        },
      },
    );
    writeFileSync(
      join(dir, "metadata.json"),
      JSON.stringify({ schema, rpc, plan, id }),
      { mode: 0o600 },
    );
    execFileSync("tar", ["-cf", "backup.tar", "schema.dump", "metadata.json"], {
      ...options,
      cwd: dir,
    });
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key(secret), iv);
    const file = join(dir, "backup.bin"),
      copy = join(dir, "readback.bin");
    writeFileSync(file, iv, { mode: 0o600 });
    await pipeline(
      createReadStream(join(dir, "backup.tar")),
      cipher,
      createWriteStream(file, { flags: "a" }),
    );
    appendFileSync(file, cipher.getAuthTag());
    const digest = await checksum(file);
    const object = bucket + "/site-upgrades/" + id + ".bin";
    await store("put", object, file);
    await store("get", object, copy);
    const verify = mkdtempSync(join(dir, "check-"));
    const recovered = await unpackBackup(copy, verify, secret, digest);
    if (recovered.id !== id) throw Error("Wrong backup");
    if (rehearse) await rehearse(verify, recovered);
    return digest;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  process.umask(0o077);
  const [file, sha] = process.argv.slice(2);
  let dir;
  try {
    dir = mkdtempSync("restore-");
    await unpackBackup(file, dir, process.env.SITE_BACKUP_KEY, sha);
    console.log(
      "Verified files in " + dir + ". Restore to a separate database only.",
    );
  } catch {
    if (dir) rmSync(dir, { recursive: true, force: true });
    console.error("Cannot verify backup. No database was changed.");
    process.exitCode = 1;
  }
}
