import { createTestWorker } from "./fixtures/miniflare.ts";
import { parse } from "yaml";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readdir,
  mkdir,
  readFile,
  writeFile,
  stat,
} from "node:fs/promises";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import type { D1Database } from "@cloudflare/workers-types";
import { circleFixture } from "./fixtures/circle.ts";
import app from "../src/index.ts";
import {
  backupLocalDatabase,
  restoreLocalDatabase,
} from "../tools/local-backup.ts";
import { rm } from "node:fs/promises";
async function databaseFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) results.push(...(await databaseFiles(path)));
    else if (item.name.endsWith(".sqlite") && item.name !== "metadata.sqlite")
      results.push(path);
  }
  return results;
}
test("local D1 backup restores encrypted templates, plugin credentials and Surge links while retaining revocations", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-backup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const original = join(dir, "original");
  const f = await circleFixture(t, {
    persistPath: original,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  const source = (await (
    await f.request("/sources", "alice", "POST", {
      name: "Restore source",
      kind: "manual",
      nodes: [
        {
          name: "Restore",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic-restore-password",
          plugin_password: "synthetic-restore-plugin-password",
          plugin: { type: "shadow-tls", version: 3, host: "mask.example.invalid" },
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json()) as any;
  const plainSourceResponse = await f.request("/sources", "alice", "POST", {
    name: "Restore Surge source", kind: "manual", nodes: [{name:"Surge restore",protocol:"ss",server:"surge.example.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic-restore-surge-password"}],
  });
  assert.equal(plainSourceResponse.status, 201);
  const plainSource = await plainSourceResponse.json() as any;
  const surgeResponse = await f.request("/subscriptions", "alice", "POST", {
    name:"Restore Surge",target:"surge",inputs:[{source_id:plainSource.id,required:true,selector:{mode:"all"}}],
  });
  assert.equal(surgeResponse.status,201);
  const surgeSubscription = await surgeResponse.json() as any;
  const surgeLink = await (await f.request(`/subscriptions/${surgeSubscription.id}/link`, "alice")).json() as any;
  const template = await readFile(
    new URL(
      "../../../packages/subscriptions/examples/template.json",
      import.meta.url,
    ),
    "utf8",
  );
  const uploaded = await f.request("/recipes", "alice", "POST", {
    name: "Restore template",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: { kind: "template", format: "json", source: template },
    },
  });
  assert.equal(uploaded.status, 201);
  const recipe = (await uploaded.json()) as any;
  const created = await f.request("/subscriptions", "alice", "POST", {
    name: "Restore subscription",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
    template: { recipe_id: recipe.id, version: 1 },
  });
  assert.equal(created.status, 201);
  const subscription = (await created.json()) as any;
  const oldLink = (await (
    await f.request(`/subscriptions/${subscription.id}/link`, "alice")
  ).json()) as any;
  assert.equal(
    (
      await f.request(
        `/subscriptions/${subscription.id}/credentials/reset`,
        "alice",
        "POST",
        {},
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const activeLink = (await (
    await f.request(`/subscriptions/${subscription.id}/link`, "alice")
  ).json()) as any;
  const key = await f.createKey("owner");
  assert.equal(
    (await f.request(`/api-keys/${key.key.id}/revoke`, "owner", "POST", {}))
      .status,
    200,
  );
  assert.equal(
    (await f.request("/auth/logout", "bob", "POST", {})).status,
    200,
  );
  const files = await databaseFiles(original);
  assert.equal(files.length, 1);
  const archive = join(dir, "archive");
  const backupCommand = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../tools/database-backup.ts", import.meta.url)),
      "backup",
      files[0],
      archive,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  assert.equal(backupCommand.status, 0, backupCommand.stderr);
  assert.deepEqual(JSON.parse(backupCommand.stdout), {
    operation: "backup",
    status: "complete",
  });
  assert.equal(
    (await stat(join(archive, "database.sqlite"))).mode & 0o777,
    0o600,
  );
  assert(
    !(await readFile(join(archive, "database.sqlite"))).includes(
      Buffer.from("synthetic-restore-password"),
    ),
  );
  const snapshotBytes = await readFile(join(archive,"database.sqlite"));
  const manifestText = await readFile(join(archive,"manifest.json"),"utf8");
  for(const secret of ["synthetic-restore-plugin-password","synthetic-restore-surge-password"]){
    assert(!snapshotBytes.includes(Buffer.from(secret)));
    assert(!manifestText.includes(secret));
  }
  await assert.rejects(backupLocalDatabase(files[0], archive), {
    code: "EEXIST",
  });
  const restoredRoot = join(dir, "restored"),
    target = join(restoredRoot, relative(original, files[0]));
  await mkdir(dirname(target), { recursive: true });
  const restoreCommand = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../tools/database-backup.ts", import.meta.url)),
      "restore",
      archive,
      target,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  assert.equal(restoreCommand.status, 0, restoreCommand.stderr);
  assert.deepEqual(JSON.parse(restoreCommand.stdout), {
    operation: "restore",
    status: "complete",
  });
  await assert.rejects(restoreLocalDatabase(archive, target), {
    code: "EEXIST",
  });
  const mf = createTestWorker({
    modules: true,
    script: 'export default {fetch(){return new Response("test")}}',
    compatibilityDate: "2026-08-06",
    d1Databases: { DB: "circle-test" },
    resourcePersistencePath: restoredRoot,
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const env = { ...f.env, DB: db as unknown as D1Database };
  const request = (path: string, who = "alice", token?: string) =>
    app.request(
      "http://127.0.0.1:8788/api/v1" + path,
      {
        headers: token
          ? { Authorization: "Bearer " + token }
          : { Cookie: f.cookies[who] ?? "" },
      },
      env,
    );
  assert.equal((await request("/sources/" + source.id)).status, 200);
  const recovered = await request(`/recipes/${recipe.id}/versions/1`);
  assert.equal(recovered.status, 200);
  assert.equal(
    ((await recovered.json()) as any).bundle.payload.source,
    template,
  );
  assert.equal((await request("/members", "owner", key.token)).status, 401);
  assert.equal((await request("/members", "bob")).status, 401);
  assert.equal(
    (
      await request(
        new URL(oldLink.url).pathname.replace("/api/v1", ""),
        "none",
      )
    ).status,
    404,
  );
  const downloaded = await request(
    new URL(activeLink.url).pathname.replace("/api/v1", ""),
    "none",
  );
  assert.equal(downloaded.status, 200);
  const proxies = parse(await downloaded.text()).proxies;
  assert.equal(proxies[0].password,"synthetic-restore-password");
  assert.equal(proxies[0].plugin,"shadow-tls");
  assert.equal(proxies[0]["plugin-opts"].password,"synthetic-restore-plugin-password");
  assert.equal(proxies[0]["plugin-opts"].version,3);
  const settingsResponse = await request(`/sources/${source.id}/nodes/${source.nodes[0].id}`);
  assert.equal(settingsResponse.status,200);
  const settingsText = await settingsResponse.text();
  assert(!settingsText.includes("synthetic-restore-password"));
  assert(!settingsText.includes("synthetic-restore-plugin-password"));
  assert.equal(JSON.parse(settingsText).plugin_password_configured,true);
  const surgeDetail = await request(`/subscriptions/${surgeSubscription.id}`);
  assert.equal(surgeDetail.status,200);
  assert.equal((await surgeDetail.json() as any).target,"surge");
  const surgeDownload = await request(new URL(surgeLink.url).pathname.replace("/api/v1",""),"none");
  assert.equal(surgeDownload.status,200);
  const surgeConfiguration = await surgeDownload.text();
  assert(surgeConfiguration.includes("[Proxy]"));
  assert(surgeConfiguration.includes("synthetic-restore-surge-password"));
  assert(!surgeConfiguration.includes("synthetic-restore-plugin-password"));
  const manifest = JSON.parse(
    await readFile(join(archive, "manifest.json"), "utf8"),
  );
  manifest.sha256 = "0".repeat(64);
  await writeFile(join(archive, "manifest.json"), JSON.stringify(manifest));
  await assert.rejects(
    restoreLocalDatabase(archive, join(dir, "tampered.sqlite")),
    { message: "backup_checksum_mismatch" },
  );
});


test("backup failures preserve existing paths and remove only newly reserved outputs",async t=>{
 const directory=await mkdtemp(join(tmpdir(),"palsproxy-backup-failure-"));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const source=join(directory,"source.sqlite"),foreign=join(directory,"foreign.sqlite");
 for(const [path,table] of [[source,"instance_state"],[foreign,"other_application"]]){
  const db=new DatabaseSync(path);
  db.exec("CREATE TABLE "+table+" (id INTEGER PRIMARY KEY); INSERT INTO "+table+" VALUES (1)");
  db.close();
 }
 const existing=join(directory,"existing");
 await mkdir(existing);await writeFile(join(existing,"keep.txt"),"keep existing files");
 await assert.rejects(backupLocalDatabase(source,existing),{code:"EEXIST"});
 assert.equal(await readFile(join(existing,"keep.txt"),"utf8"),"keep existing files");
 const failed=join(directory,"failed-backup");
 await assert.rejects(backupLocalDatabase(foreign,failed),{message:"backup_not_palsproxy"});
 await assert.rejects(stat(failed),{code:"ENOENT"});
 const archive=join(directory,"archive");await backupLocalDatabase(source,archive);
 const occupied=join(directory,"occupied.sqlite");await writeFile(occupied,"preserve existing target");
 await assert.rejects(restoreLocalDatabase(archive,occupied),{code:"EEXIST"});
 assert.equal(await readFile(occupied,"utf8"),"preserve existing target");
 // Matching checksums cannot replace validation of the database itself.
 const bytes=await readFile(foreign);await writeFile(join(archive,"database.sqlite"),bytes);
 const manifestPath=join(archive,"manifest.json"),manifest=JSON.parse(await readFile(manifestPath,"utf8"));
 manifest.sha256=createHash("sha256").update(bytes).digest("hex");
 await writeFile(manifestPath,JSON.stringify(manifest));
 const target=join(directory,"failed-restore.sqlite");
 await assert.rejects(restoreLocalDatabase(archive,target),{message:"backup_not_palsproxy"});
 await assert.rejects(stat(target),{code:"ENOENT"});
 assert.equal(await readFile(occupied,"utf8"),"preserve existing target");
});
