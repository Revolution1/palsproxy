import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { configurationPreviewSchema, membersResponseSchema, publicMemberSchema, sourceSchema, sourcesResponseSchema, sourceSharingPreviewSchema, subscriptionSchema, subscriptionsResponseSchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";

test("a member's existing API key follows source sharing, exclusion, withdrawal and key revocation", async (t) => {
  const f = await circleFixture(t, { origin: "http://127.0.0.1:8788", ipMode: "local" });
  const key = await f.createKey("bob");

  const directory = await f.request("/members?q=alice", key.token);
  assert.equal(directory.status, 200, "find the contributor with the existing key");
  const members = membersResponseSchema.parse(await directory.json()).items;
  assert.deepEqual(members.map(member => member.id), [f.ids.alice]);
  assert.equal((await f.request("/admin/members", key.token)).status, 403);

  async function createSource(name: string) {
    const response = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: [{
        name: name + " node", protocol: "ss", server: "edge.example.invalid", port: 443,
        cipher: "aes-128-gcm", password: "synthetic-node-password",
      }],
    });
    assert.equal(response.status, 201);
    return sourceSchema.parse(await response.json()).id;
  }
  const shared = await createSource("Sometimes shared");
  const privateSource = await createSource("Always private");

  const inputs = [
    { source_id: shared, required: true, selector: { mode: "all" } },
    { source_id: privateSource, required: false, selector: { mode: "all" } },
  ];

  async function checkBuiltinPreview(who: string, visible: boolean, message: string) {
    const response = await f.request("/subscriptions/preview", who, "POST", { inputs });
    const body = await response.text();
    assert.doesNotMatch(body, /synthetic-node-password|edge\.example\.invalid|Always private node/, message);
    assert.equal(response.status, visible ? 200 : 409, message + " built-in preview");
    if (!visible) {
      assert.doesNotMatch(body, /Sometimes shared node/, message);
      assert.equal(JSON.parse(body).error.code, "subscription_required_source");
      return;
    }
    const result = configurationPreviewSchema.parse(JSON.parse(body));
    assert.deepEqual(result.nodes.map(node => node.name), ["Sometimes shared node"], message);
    assert.deepEqual(result.omitted, [{ source_id: privateSource, reason: "source_unavailable" }], message);
    assert.equal(result.distribution_checked, false);
  }

  async function setSharing(visibility: "circle" | "private", excluded: string[] = []) {
    const path = `/sources/${shared}/sharing`;
    const preview = await f.request(path + "/preview", "alice", "POST", {
      sharing: { visibility, groups: [], excluded_member_ids: excluded },
      distribution: null,
    });
    assert.equal(preview.status, 200);
    const { proposal, preview_token, revision } = sourceSharingPreviewSchema.parse(await preview.json());
    const saved = await f.request(path, "alice", "PUT", { ...proposal, preview_token }, {
      "If-Match": `"${revision}"`,
    });
    assert.equal(saved.status, 200);
  }

  async function checkAccess(visible: boolean, phase: string) {
    for (const [label, who] of [["session", "bob"], ["key", key.token]]) {
      const message = phase + " (" + label + ")";
      const listed = await f.request("/sources", who);
      assert.equal(listed.status, 200, message + " list");
      const listBody = await listed.text();
      assert.doesNotMatch(listBody, /synthetic-node-password|edge\.example\.invalid/, message + " listed credentials");
      const { items } = sourcesResponseSchema.parse(JSON.parse(listBody));
      assert.deepEqual(items.map(item => item.id), visible ? [shared] : [], message + " listed sources");
      const profile = await f.request("/members/" + f.ids.alice, who);
      assert.equal(profile.status, 200, message + " profile");
      const member = publicMemberSchema.parse(await profile.json());
      assert.equal(member.visible_share_count, items.length, message + " profile share count");
      const detail = await f.request("/sources/" + shared, who);
      assert.equal(detail.status, visible ? 200 : 404, message + " shared detail");
      if (visible) {
        const detailBody = await detail.text();
        assert.doesNotMatch(detailBody, /synthetic-node-password|edge\.example\.invalid/, message + " detail credentials");
        assert.equal(sourceSchema.parse(JSON.parse(detailBody)).id, shared);
      }
      assert.equal((await f.request("/sources/" + privateSource, who)).status, 404, message + " private detail");
      await checkBuiltinPreview(who, visible, message);
    }
  }

  await setSharing("circle");
  await checkAccess(true, "shared after key issuance");

  const template = await readFile(new URL("../../../packages/subscriptions/examples/template.json", import.meta.url), "utf8");
  const asset = await f.request("/recipes", "alice", "POST", {
    name: "Alice private template",
    bundle: { sdk_version: "1", target: "clash-meta", payload: { kind: "template", format: "json", source: template } },
  });
  assert.equal(asset.status, 201);
  const assetPath = `/recipes/${(await asset.json()).id}/versions/1/preview`;
  const assetInput = { inputs: [inputs[0]] };
  assert.equal((await f.request(assetPath, "alice", "POST", assetInput)).status, 200);
  const ownDetail = await (await f.request("/sources/" + shared, "alice")).json();
  for (const who of ["bob", key.token]) {
    const preview = await f.request(assetPath, who, "POST", assetInput);
    assert.ok([403, 404].includes(preview.status), "private template preview denied");
    const edit = await f.request("/sources/" + shared, who, "PATCH", {
      name: "Blocked rename", sharing: ownDetail.sharing, status: "active",
    }, { "If-Match": `"${ownDetail.revision}"` });
    assert.ok([403, 404].includes(edit.status), "contributor-only source edit denied");
  }
  assert.equal((await (await f.request("/sources/" + shared, "alice")).json()).name, ownDetail.name);

  await setSharing("circle", [f.ids.bob]);
  await checkAccess(false, "member excluded");
  await setSharing("circle");
  await checkAccess(true, "exclusion lifted");
  await setSharing("private");
  await checkAccess(false, "sharing withdrawn");
  await setSharing("circle");
  await checkAccess(true, "shared before key revocation");
  for (const table of ["source_ip_issues", "subscriptions"]) {
    assert.equal(await f.db.prepare(`SELECT count(*) FROM ${table}`).first("count(*)"), 0);
  }
  const subscriptionInput = { name: "Bob daily", target: "clash-meta", inputs: [inputs[0]] };
  const create = await f.request("/subscriptions", key.token, "POST", subscriptionInput);
  assert.equal(create.status, 201, "existing member key creates a subscription using the new share");
  const subscription = subscriptionSchema.parse(await create.json());
  const path = "/subscriptions/" + subscription.id;
  for (const who of ["bob", key.token]) {
    const list = await f.request("/subscriptions", who);
    assert.equal(list.status, 200, "subscriber lists own subscriptions");
    const { items } = subscriptionsResponseSchema.parse(await list.json());
    assert.deepEqual(items.map(item => item.id), [subscription.id]);
    const detail = await f.request(path, who);
    assert.equal(detail.status, 200, "subscriber opens own subscription");
    assert.equal(subscriptionSchema.parse(await detail.json()).id, subscription.id);
  }

  const link = await f.request(path + "/link", key.token);
  assert.equal(link.status, 200, "creator key retrieves the default link");
  const url = new URL((await link.json()).url);
  const downloadPath = url.pathname.replace("/api/v1", "");
  const download = await f.request(downloadPath, "none");
  assert.equal(download.status, 200);
  const config = await download.text();
  assert.ok(config.includes("Sometimes shared node"), "actual download contains the selected node");
  assert.ok(config.includes("edge.example.invalid"), "actual download contains the synthetic connection");
  assert.ok(!config.includes("Always private node"), "actual download omits other private sources");

  const contributorKey = await f.createKey("alice");
  for (const who of ["alice", contributorKey.token]) {
    const otherList = await f.request("/subscriptions", who);
    assert.equal(otherList.status, 200);
    assert.deepEqual(subscriptionsResponseSchema.parse(await otherList.json()).items, []);
    assert.equal((await f.request(path, who)).status, 404);
    assert.equal((await f.request(path + "/link", who)).status, 404);
    const update = await f.request(path, who, "PUT", subscriptionInput, {
      "If-Match": `"${subscription.revision}"`,
    });
    assert.ok([403, 404].includes(update.status), "source contribution does not grant subscription edit access");
  }
  await setSharing("private");
  const withdrawn = await f.request(downloadPath, "none");
  assert.equal(withdrawn.status, 409, "withdrawn required source blocks the original link");
  const withdrawnBody = await withdrawn.text();
  assert.ok(!/Sometimes shared node|synthetic-node-password|edge\.example\.invalid/.test(withdrawnBody), "withdrawn source cannot be downloaded");
  assert.equal(JSON.parse(withdrawnBody).error.code, "subscription_required_source");
  assert.equal((await f.request(`/api-keys/${key.key.id}/revoke`, "bob", "POST", {})).status, 200);
  assert.equal((await f.request("/subscriptions/preview", key.token, "POST", { inputs })).status, 401);
  for (const [route, sessionStatus] of [["/sources", 200], ["/sources/" + shared, 404]] as const) {
    assert.equal((await f.request(route, key.token)).status, 401);
    assert.equal((await f.request(route, "bob")).status, sessionStatus);
  }
});

test("a default API key manages its own links, copies and history with the member's live access", async (t) => {
  const f = await circleFixture(t, { runtime: true, origin: "http://127.0.0.1:8788", ipMode: "local" });

  async function issue(who: string) {
    const response = await f.request("/api-keys", who, "POST", { name: "Personal key", expires_in_days: 7 });
    assert.equal(response.status, 201);
    return response.json() as Promise<{ token: string; key: { id: string } }>;
  }
  const subscriber = await issue("admin");
  const contributor = await issue("alice");
  const created = await f.request("/sources", "alice", "POST", {
    name: "Contributor source", kind: "manual",
    nodes: [{ name: "Shared test node", protocol: "ss", server: "shared.example.invalid",
      port: 443, cipher: "aes-128-gcm", password: "synthetic-test-password" }],
  });
  assert.equal(created.status, 201);
  const source = sourceSchema.parse(await created.json());
  async function share(visibility: "circle" | "private") {
    const path = "/sources/" + source.id + "/sharing";
    const preview = await f.request(path + "/preview", "alice", "POST", {
      sharing: { visibility, groups: [], excluded_member_ids: [] }, distribution: null,
    });
    assert.equal(preview.status, 200);
    const { proposal, preview_token, revision } = sourceSharingPreviewSchema.parse(await preview.json());
    assert.equal((await f.request(path, "alice", "PUT", { ...proposal, preview_token }, {
      "If-Match": '"' + revision + '"',
    })).status, 200);
  }
  await share("circle");
  const input = { name: "Original", target: "clash-meta", inputs: [
    { source_id: source.id, required: true, selector: { mode: "all" } },
  ] };
  const createdSub = await f.request("/subscriptions", subscriber.token, "POST", input);
  assert.equal(createdSub.status, 201);
  const original = subscriptionSchema.parse(await createdSub.json());
  const path = "/subscriptions/" + original.id;
  const get = async (suffix: string, who = subscriber.token) => {
    const response = await f.request(path + suffix, who);
    assert.equal(response.status, 200, suffix + " should be accessible");
    return response.json();
  };
  const history = (await get("/history")).items[0];
  const record = "/history/" + history.id;
  const revision = async () => ({ "If-Match": '"' + (await get("")).revision + '"' });
  const write = async (suffix: string, method: string, body: unknown, who = subscriber.token) =>
    f.request(path + suffix, who, method, body, await revision());
  const addLink = await write("/links", "POST", { label: "Phone" });
  assert.equal(addLink.status, 201);
  const named = (await addLink.json()).link;
  assert.equal((await get("/links", "admin")).items.find((link: { id: string }) => link.id === named.id).label, "Phone");
  const secret = "/links/" + named.id + "/secret";
  const namedUrl = (await get(secret)).url;
  const clone = await write("/clone", "POST", { name: "Copy" });
  assert.equal(clone.status, 201);
  const copy = subscriptionSchema.parse(await clone.json());
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(copy.inputs, original.inputs);
  const copyLink = await f.request("/subscriptions/" + copy.id + "/link", subscriber.token);
  assert.equal(copyLink.status, 200);
  const copyUrl = (await copyLink.json()).url;
  assert.ok(copyUrl !== namedUrl, "the copy has its own credential");

  const download = (url: string) => f.dispatch(url, { method: "GET", headers: {} });
  for (const url of [namedUrl, copyUrl]) {
    const response = await download(url);
    assert.equal(response.status, 200);
    assert.ok((await response.text()).includes("shared.example.invalid"), "download includes the selected test node");
  }
  assert.equal((await write("", "PUT", { ...input, name: "Changed" })).status, 200);
  const preview = async () => {
    const response = await f.request(path + record + "/restore-preview", subscriber.token, "POST", {});
    assert.equal(response.status, 200);
    return response.json();
  };
  const proposed = await preview();
  assert.ok(proposed.preview_token);
  for (const who of ["alice", contributor.token]) {
    assert.equal((await f.request(path + secret, who)).status, 404);
    assert.equal((await write("/clone", "POST", { name: "Someone else's subscription" }, who)).status, 404);
    assert.equal((await write(record + "/restore", "POST", { preview_token: proposed.preview_token }, who)).status, 404);
  }
  const restored = await write(record + "/restore", "POST", { preview_token: proposed.preview_token });
  assert.equal(restored.status, 200);
  assert.equal((await get("", "admin")).name, "Original");
  assert.equal((await get("/history")).items[0].restored_from, history.id);
  assert.ok((await get(secret)).url === namedUrl, "restoring preserves the existing named link");

  const personalAccess = async () => {
    const response = await f.request("/me/access", subscriber.token);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await personalAccess()).can_invite, true);
  const demote = await f.request("/admin/members/" + f.ids.admin, "owner", "PATCH",
    { role: "member", status: "active" }, { "If-Match": '"1"' });
  assert.equal(demote.status, 200);
  assert.equal((await personalAccess()).can_invite, false);
  assert.equal((await f.request("/admin/members", subscriber.token)).status, 403);
  assert.equal((await get("/links")).items.length, 2);
  assert.equal((await write("", "PUT", { ...input, name: "Current" })).status, 200);
  const beforeWithdrawal = await preview();
  assert.ok(beforeWithdrawal.preview_token);
  await share("private");
  assert.equal((await write(record + "/restore", "POST", { preview_token: beforeWithdrawal.preview_token })).status, 409);
  const blocked = await preview();
  assert.equal(blocked.validation.status, "blocked");
  assert.equal(blocked.preview_token, null);
  for (const url of [namedUrl, copyUrl]) {
    const response = await download(url);
    assert.equal(response.status, 409);
    const body = await response.text();
    assert.equal(JSON.parse(body).error.code, "subscription_required_source");
    assert.ok(!body.includes("shared.example.invalid") && !body.includes("synthetic-test-password"));
  }

  assert.equal((await f.request("/api-keys/" + subscriber.key.id + "/revoke", "admin", "POST", {})).status, 200);
  const finalRevision = { "If-Match": '"' + (await get("", "admin")).revision + '"' };
  for (const [suffix, method, body] of [
    [secret, "GET", undefined], ["/clone", "POST", { name: "Revoked" }],
    [record + "/restore", "POST", { preview_token: beforeWithdrawal.preview_token }],
  ] as const) {
    assert.equal((await f.request(path + suffix, subscriber.token, method, body, finalRevision)).status, 401);
  }
  assert.equal((await get("/links", "admin")).items.length, 2);
});
