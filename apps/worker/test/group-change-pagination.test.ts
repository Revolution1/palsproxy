import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { manyGroupShares } from "./fixtures/group-impact-many.ts";
import { groupChangePreviewSchema } from "@palsproxy/contracts";

test("group impact pages cover every visible source and pin the same proposal and state", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const { group, sources, proposal } = await manyGroupShares(f);
  const preview = (cursor = "", token?: string, input = proposal) =>
    f.request(
      `/groups/${group.id}/preview` + (cursor ? "?cursor=" + cursor : ""),
      "owner",
      "POST",
      { ...input, ...(token ? { preview_token: token } : {}) },
      { "If-Match": '"2"' },
    );
  const firstResponse = await preview();
  assert.equal(firstResponse.status, 200, await firstResponse.clone().text());
  const first = groupChangePreviewSchema.parse(await firstResponse.json());
  assert.equal(first.sources.length, 50);
  assert.equal(first.total_sources, 52);
  assert.equal(first.next_cursor, first.sources.at(-1)!.id);
  assert.equal((await preview(first.next_cursor!)).status, 400);
  assert.equal((await preview("invalid", first.preview_token)).status, 400);
  assert.equal(
    (await preview(crypto.randomUUID(), first.preview_token)).status,
    400,
  );
  assert.equal(
    (
      await preview(first.next_cursor!, first.preview_token, {
        ...proposal,
        name: "Different proposal",
      })
    ).status,
    409,
  );
  const second = groupChangePreviewSchema.parse(
    await (await preview(first.next_cursor!, first.preview_token)).json(),
  );
  assert.equal(second.sources.length, 2);
  assert.equal(second.total_sources, 52);
  assert.equal(second.next_cursor, null);
  assert.equal(second.preview_token, first.preview_token);
  assert.deepEqual(
    [...first.sources, ...second.sources].map((s) => s.id),
    sources.map((s) => s.id),
  );
  assert.equal(
    [...first.sources, ...second.sources].every((s) => s.lost_count === 1),
    true,
  );
  const key = await f.createKey(
    "owner",
    ["groups:manage", "members:read", "sources:read"],
    {
      ...f.policy,
      groups: { existing_ids: [group.id], allow_create: false },
      sources: {
        existing_ids: sources.map((source) => source.id),
        allow_create: false,
      },
    },
  );
  const keyedPreview = (cursor = "", token?: string) =>
    f.request(
      `/groups/${group.id}/preview` + (cursor ? "?cursor=" + cursor : ""),
      "",
      "POST",
      { ...proposal, ...(token ? { preview_token: token } : {}) },
      { "If-Match": '"2"', Authorization: "Bearer " + key.token },
    );
  const keyFirst = groupChangePreviewSchema.parse(
    await (await keyedPreview()).json(),
  );
  const keySecond = groupChangePreviewSchema.parse(
    await (
      await keyedPreview(keyFirst.next_cursor!, keyFirst.preview_token)
    ).json(),
  );
  assert.deepEqual(
    [...keyFirst.sources, ...keySecond.sources],
    [...first.sources, ...second.sources],
  );
  assert.equal(
    (await keyedPreview(first.next_cursor!, first.preview_token)).status,
    409,
  );
  // Even an effect on the last page invalidates first-page confirmation and continuation.
  await f.db
    .prepare("UPDATE sources SET name='Changed after preview' WHERE id=?")
    .bind(second.sources[1].id)
    .run();
  assert.equal(
    (await preview(first.next_cursor!, first.preview_token)).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}`,
        "owner",
        "PATCH",
        { ...proposal, preview_token: first.preview_token },
        { "If-Match": '"2"' },
      )
    ).status,
    409,
  );
  const fresh = groupChangePreviewSchema.parse(await (await preview()).json());
  assert.notEqual(fresh.preview_token, first.preview_token);
  const freshLast = groupChangePreviewSchema.parse(
    await (await preview(fresh.next_cursor!, fresh.preview_token)).json(),
  );
  assert.equal(freshLast.sources[1].name, "Changed after preview");
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}`,
        "owner",
        "PATCH",
        { ...proposal, preview_token: fresh.preview_token },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  const spec = await (await f.request("/openapi.json", "")).json();
  assert.ok(
    spec.paths["/api/v1/groups/{id}/preview"].post.parameters.some(
      (p: any) => p.in === "query" && p.name === "cursor",
    ),
  );
});
