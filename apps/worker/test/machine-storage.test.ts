import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

test("machine credentials remain distinct and allow only one active identity per machine", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE members(id TEXT PRIMARY KEY); INSERT INTO members VALUES('owner');");
    db.exec(readFileSync(new URL("../../../packages/database/migrations/0013_machines.sql", import.meta.url), "utf8"));
    db.exec("INSERT INTO machines(id,owner_id,name,created_at) VALUES('machine','owner','Test','2026-10-31T00:00:00Z')");
    const credential = db.prepare("INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,'machine',?,100)");
    credential.run("first", "digest-one");
    assert.throws(() => credential.run("second", "digest-two"));
    db.exec("UPDATE machine_credentials SET revoked_at=101 WHERE id='first'");
    credential.run("second", "digest-two");
    assert.throws(() => db.exec("INSERT INTO machine_enrollments(id,machine_id,token_hash,created_at,expires_at) VALUES('e','machine','digest-e',100,99)"));
    db.exec("DELETE FROM machines WHERE id='machine'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM machine_credentials").get()!.n, 0);
  } finally { db.close(); }
});
