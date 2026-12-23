import { z, egressChangeSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";

// Only the site DO can submit these events. Replay uses the immutable event
// identity and the original actor, never a session or API key.
export type EgressAudit = {
  id: string;
  actor_id: string;
  request_id: string;
  resource_id: string;
  action: string;
  created_at: string;
  egress_change: z.infer<typeof egressChangeSchema>;
};
export async function deliverEgressAudit(env: Bindings, event: EgressAudit) {
  if (env.DATABASE_PROVIDER === "postgres") {
    const ack = z.object({ ok: z.literal(true) });
    if (env.PG_IDENTITY_RPC) {
      await env.PG_IDENTITY_RPC.call(
        "audit_egress",
        event,
        ack,
        event.request_id,
      );
    } else if (env.PG) {
      await env.PG.transaction(async (tx) => {
        const row = await tx.first<{ result: unknown }>(
          "SELECT audit_v1('audit_egress',$1::jsonb,$2) AS result",
          [JSON.stringify(event), event.request_id],
        );
        ack.parse(row?.result);
      });
    } else throw Error("storage_unavailable");
    return;
  }
  if (!env.DB) throw Error("storage_unavailable");
  const result = await env.DB.prepare(
    "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,egress_change) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
  )
    .bind(
      event.id,
      event.actor_id,
      event.action,
      event.resource_id,
      event.created_at,
      event.request_id,
      JSON.stringify(event.egress_change),
    )
    .run();
  if (!result.success) throw Error("audit_write_failed");
}
