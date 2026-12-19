import { fixture } from "./certificate-task.ts";
import { AgentConfigService } from "../../src/services/agent-configs.ts";
import { AgentUsageRepository } from "../../src/repositories/agent-usage.ts";
import { digest } from "../../src/services/setup.ts";
export async function retainedFixture(
  t: Parameters<typeof fixture>[0],
  options: Parameters<typeof fixture>[2] = {},
) {
  const x = await fixture(t, !!options.runtime, options),
    db = x.f.db,
    cfg = await new AgentConfigService(x.f.env).read("Bearer " + x.token),
    node = cfg.nodes[0],
    now = Date.now(),
    month = Date.parse(
      new Date(now).toISOString().slice(0, 7) + "-01T00:00:00.000Z",
    ),
    old = month - 12 * 86400000;
  const body = (i: number, epoch = "old") => ({
    batch_id: epoch + "-" + i,
    node_id: node.node_id,
    epoch,
    revision: node.revision,
    sampled_at: new Date(old + i * 300000).toISOString(),
    members: Object.keys(node.access_owners!).map((member_id, index) => ({
      member_id,
      upload_bytes:
        index === 0 ? (9007199254740993n + BigInt(i) * 10n).toString() : "0",
      download_bytes: "0",
    })),
  });
  await db
    .prepare("INSERT INTO node_usage_epochs VALUES(?,?,?,?,?)")
    .bind(
      x.machine,
      node.node_id,
      "old",
      node.revision,
      new Date(old).toISOString(),
    )
    .run();
  for (let i = 0; i < 41; i++) {
    const b = body(i),
      payload = JSON.stringify(b);
    await db
      .prepare(
        "INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        x.machine,
        b.batch_id,
        node.node_id,
        "old",
        await digest(payload),
        payload,
        b.sampled_at,
        b.sampled_at,
        JSON.stringify(
          b.members.map((m, index) => ({
            ...m,
            upload_bytes: i === 0 ? m.upload_bytes : index === 0 ? "10" : "0",
          })),
        ),
      )
      .run();
  }
  const current = {
    ...body(0, "current"),
    sampled_at: new Date(now).toISOString(),
  };
  await new AgentUsageRepository(db).receive(
    x.hash,
    current,
    new Date(now).toISOString(),
  );
  await db
    .prepare(
      "UPDATE storage_retention_policy SET budget_bytes=1000000 WHERE id=1",
    )
    .run();
  return { ...x, node, body, old, now, current };
}
