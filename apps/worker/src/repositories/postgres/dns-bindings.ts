import { z } from "@palsproxy/contracts";
import type { DNSBindingsRepository } from "../dns-bindings.ts";
import { PgDNSPreviews } from "./dns-previews.ts";
const row = z.object({
  operation_id: z.string(),
  node_id: z.string(),
  node_revision: z.number(),
  revision: z.number(),
  name: z.string(),
  connection_id: z.string(),
  connection_name: z.string(),
  connection_status: z.enum(["active", "revoked"]),
  created_at: z.number(),
  records: z.string(),
  available: z.number(),
  detached_at: z.number().optional(),
  reason: z.string().optional(),
});
export class PgDNSBindings extends PgDNSPreviews {
  protected override receiptCategory = "binding";
  binding: DNSBindingsRepository["binding"] = (p, machine, node) =>
    this.call(
      "manual_dns_binding_read",
      p,
      { machine, node },
      z.object({ active: row.nullable(), latest_detached: row.nullable() }),
    );
  detach: DNSBindingsRepository["detach"] = async (
    p,
    machine,
    node,
    operationId,
    revision,
  ) => {
    await this.call(
      "manual_dns_binding_detach",
      p,
      { machine, node, operation: operationId, revision },
      z.null(),
    );
  };
}
