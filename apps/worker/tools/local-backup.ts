import { DatabaseSync, backup } from "node:sqlite";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

async function checksum(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
function verifyDatabase(db: DatabaseSync) {
  const result = db.prepare("PRAGMA quick_check").all();
  if (result.length !== 1 || result[0].quick_check !== "ok")
    throw Error("backup_integrity_failed");
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='instance_state'",
      )
      .get()
  )
    throw Error("backup_not_palsproxy");
  if (db.prepare("PRAGMA foreign_key_check").all().length)
    throw Error("backup_foreign_keys_invalid");
}
async function createSnapshot(source: string, target: string) {
  const reserved = await open(target, "wx", 0o600);
  await reserved.close();
  try {
    const db = new DatabaseSync(source, { readOnly: true });
    try {
      verifyDatabase(db);
      await backup(db, target);
    } finally {
      db.close();
    }
    const snapshot = new DatabaseSync(target);
    try {
      snapshot.exec("PRAGMA journal_mode=DELETE");
      verifyDatabase(snapshot);
    } finally {
      snapshot.close();
    }
  } catch (error) {
    await rm(target, { force: true });
    throw error;
  }
}
export async function backupLocalDatabase(database: string, directory: string) {
  await mkdir(directory, { mode: 0o700 });
  const snapshot = join(directory, "database.sqlite");
  try {
    await createSnapshot(database, snapshot);
    await writeFile(
      join(directory, "manifest.json"),
      JSON.stringify(
        {
          format: "palsproxy-local-sqlite",
          version: 1,
          created_at: new Date().toISOString(),
          sha256: await checksum(snapshot),
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
export async function restoreLocalDatabase(directory: string, target: string) {
  const manifest = JSON.parse(
    await readFile(join(directory, "manifest.json"), "utf8"),
  );
  if (
    manifest.format !== "palsproxy-local-sqlite" ||
    manifest.version !== 1 ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256)
  )
    throw Error("backup_manifest_invalid");
  const snapshot = join(directory, "database.sqlite");
  if ((await checksum(snapshot)) !== manifest.sha256)
    throw Error("backup_checksum_mismatch");
  await createSnapshot(snapshot, target);
}
