import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

test("usage aggregates enforce identity, time ordering and deletion without storing credentials", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE sources(id TEXT PRIMARY KEY); CREATE TABLE members(id TEXT PRIMARY KEY); INSERT INTO sources VALUES('source'); INSERT INTO members VALUES('member');");
    db.exec(readFileSync(new URL("../../../packages/database/migrations/0012_source_usage.sql", import.meta.url), "utf8"));
    const insert = db.prepare("INSERT INTO source_usage_summaries VALUES(?,?,?,?,?)");
    assert.throws(() => insert.run("unknown", "member", 10, 10, 1));
    assert.throws(() => insert.run("source", "unknown", 10, 10, 1));
    assert.throws(() => insert.run("source", "member", 10, 9, 1));
    assert.throws(() => insert.run("source", "member", 10, 10, 0));
    insert.run("source", "member", 10, 20, 2);
    assert.throws(() => insert.run("source", "member", 10, 20, 2));
    db.exec("DELETE FROM members WHERE id='member'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_usage_summaries").get()!.n, 0);
  } finally { db.close(); }
});
