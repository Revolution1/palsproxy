import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { circleFixture } from "./fixtures/circle.ts";

test("D1 seals node history atomically and rolls back a failed publication", async (t) => {
  const f = await circleFixture(t);
  await f.db.prepare("INSERT INTO machines(id,owner_id,name,created_at) VALUES('history-machine',?,'Test','now')").bind(f.ids.owner).run();
  await f.db.prepare("INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES('history-node','history-machine','Test','trojan','now')").run();
  await assert.rejects(() => f.db.batch([
    f.db.prepare("INSERT INTO node_config_versions VALUES('history-node','history-machine',1,'encrypted-fixture','now',0)"),
    f.db.prepare("UPDATE node_config_versions SET sealed=1 WHERE node_id='history-node'"),
    f.db.prepare("INSERT INTO node_version_members VALUES('history-node',1,?)").bind(f.ids.alice),
  ]));
  assert.equal(await f.db.prepare("SELECT count(*) AS n FROM node_config_versions").first("n"), 0);
  await f.db.batch([
    f.db.prepare("INSERT INTO node_config_versions VALUES('history-node','history-machine',1,'encrypted-fixture','now',0)"),
    f.db.prepare("INSERT INTO node_version_members VALUES('history-node',1,?)").bind(f.ids.alice),
    f.db.prepare("UPDATE node_config_versions SET sealed=1 WHERE node_id='history-node'"),
  ]);
  await assert.rejects(() => f.db.prepare("INSERT OR REPLACE INTO node_config_versions VALUES('history-node','history-machine',1,'replacement','now',0)").run());
  assert.equal(await f.db.prepare("SELECT count(*) AS n FROM node_version_members").first("n"), 1);
});

test("node history binds machines and seals historical member grants", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE members(id TEXT PRIMARY KEY); INSERT INTO members VALUES('owner'),('alice'),('bob');");
    for (const file of ["0013_machines.sql", "0018_node_history.sql"]) db.exec(readFileSync(new URL(`../../../packages/database/migrations/${file}`, import.meta.url), "utf8"));
    db.exec("INSERT INTO machines(id,owner_id,name,created_at) VALUES('m1','owner','one','now'),('m2','owner','two','now'); INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES('node','m1','Node','trojan','now')");
    assert.throws(() => db.exec("UPDATE node_instances SET machine_id='m2' WHERE id='node'"));
    const insert = db.prepare("INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES('node',?,?,'encrypted-fixture','now')");
    assert.throws(() => insert.run("m2", 1));
    insert.run("m1", 1);
    db.exec("INSERT INTO node_version_members VALUES('node',1,'alice'); UPDATE node_config_versions SET sealed=1 WHERE node_id='node' AND revision=1");
    for (const sql of [
      "INSERT INTO node_version_members VALUES('node',1,'bob')",
      "DELETE FROM node_version_members",
      "UPDATE node_version_members SET member_id='bob'",
      "UPDATE node_config_versions SET config_ciphertext='replacement'",
      "UPDATE node_config_versions SET sealed=0",
      "INSERT OR REPLACE INTO node_config_versions VALUES('node','m1',1,'replacement','now',0)",
      "DELETE FROM node_config_versions",
      "DELETE FROM node_instances",
    ]) assert.throws(() => db.exec(sql));
    insert.run("m1", 2);
    assert.throws(() => db.exec("INSERT INTO node_version_members VALUES('node',2,'missing')"));
    db.exec("INSERT INTO node_version_members VALUES('node',2,'bob'); UPDATE node_config_versions SET sealed=1 WHERE revision=2; UPDATE node_instances SET archived_at='later'");
    assert.deepEqual(db.prepare("SELECT revision,member_id FROM node_version_members ORDER BY revision").all().map((r) => [r.revision, r.member_id]), [[1,"alice"],[2,"bob"]]);
  } finally { db.close(); }
});
