import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { invitationPreviewSchema } from "@palsproxy/contracts";

test("invitation previews are read-only, sanitized and distinguish expiration, consumption and revoked creators", async (t) => {
  const f = await circleFixture(t);
  const created = await (
    await f.request("/invitations", "owner", "POST", {
      email: "invitee@example.invalid",
    })
  ).json();
  const token = new URL(created.url).hash.split("invite=")[1];
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.ok(new URL(created.url).hash.startsWith("#/join?"));
  const inspect = () =>
    f.request("/auth/invitations/inspect", "anonymous", "POST", {
      invitation: token,
    });
  let preview = invitationPreviewSchema.parse(await (await inspect()).json());
  assert.deepEqual(preview, {
    site_name: "Test",
    status: "valid",
    expires_at: created.expires_at,
  });
  assert.ok(!JSON.stringify(preview).includes("invitee"));
  assert.ok(!JSON.stringify(preview).includes(token));
  assert.equal(
    (await f.db
      .prepare("SELECT consumed_at FROM invitations WHERE id=?")
      .bind(created.id)
      .first())!.consumed_at,
    null,
  );
  await f.db
    .prepare("UPDATE invitations SET expires_at=1 WHERE id=?")
    .bind(created.id)
    .run();
  assert.equal((await (await inspect()).json()).status, "expired");
  await f.db
    .prepare("UPDATE invitations SET consumed_at=2 WHERE id=?")
    .bind(created.id)
    .run();
  assert.equal((await (await inspect()).json()).status, "consumed");
  await f.db
    .prepare("UPDATE invitations SET revoked_at=3 WHERE id=?")
    .bind(created.id)
    .run();
  assert.equal((await (await inspect()).json()).status, "revoked");
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.owner)
    .run();
  assert.deepEqual(await (await inspect()).json(), {
    site_name: "Test",
    status: "unavailable",
    expires_at: null,
  });
  const unknown = await f.request(
    "/auth/invitations/inspect",
    "anonymous",
    "POST",
    { invitation: "f".repeat(64) },
  );
  assert.equal((await unknown.json()).status, "unavailable");
  assert.equal(
    (
      await f.request("/auth/invitations/inspect", "anonymous", "POST", {
        invitation: "short",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request(
        "/auth/invitations/inspect",
        "anonymous",
        "POST",
        { invitation: token },
        { Origin: "https://other.example.test" },
      )
    ).status,
    403,
  );
});
