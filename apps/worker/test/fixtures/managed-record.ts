import { NodeConfigService } from "../../src/services/node-configs.ts";
import { digest } from "../../src/services/setup.ts";
import type { circleFixture } from "./circle.ts";

export async function sharedManagedSource(
  f: Awaited<ReturnType<typeof circleFixture>>,
) {
  const machine = await (
    await f.request("/machines", "alice", "POST", { name: "Travel server" })
  ).json();
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine.id)
    .run();
  const actor = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  await new NodeConfigService(f.env, actor).create(machine.id, 1, {
    name: "Travel node",
    settings: {
      protocol: "trojan",
      listen: "127.0.0.1",
      port: 8443,
      server: "example.invalid",
      server_port: 443,
      server_name: "example.invalid",
      certificate_ref: "main",
    },
    member_ids: [actor.id],
  });
  const proposal = {
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    distribution: null,
  };
  const preview = await (
    await f.request(
      `/sources/${machine.id}/sharing/preview`,
      "alice",
      "POST",
      proposal,
    )
  ).json();
  const response = await f.request(
    `/sources/${machine.id}/sharing`,
    "alice",
    "PUT",
    { ...proposal, preview_token: preview.preview_token },
    { "If-Match": `"${preview.revision}"` },
  );
  if (response.status !== 200) throw new Error(await response.text());
  return machine.id as string;
}
