import { dnsOperationSchema, nodeDNSPreviewSchema } from "@palsproxy/contracts";
import { parseDNSMutation } from "../domain/dns-mutation-recovery.ts";
import type { DNSOperationsRepository } from "../repositories/dns-operations.ts";
// Only safe fields enter HTTP/UI. Provider IDs, raw intent and fingerprints stay internal.
export function projectDNSOperation(
  op: Awaited<ReturnType<DNSOperationsRepository["operation"]>>,
) {
  let count = 0;
  if (op.state === "confirmed") {
    if (op.kind === "create")
      count = nodeDNSPreviewSchema.parse(JSON.parse(op.preview)).changes.length;
    else {
      const mutation = parseDNSMutation(JSON.parse(op.mutation!));
      count =
        mutation.managed.length +
        mutation.changes.reduce(
          (n, c) =>
            n + (c.action === "create" ? 1 : c.action === "delete" ? -1 : 0),
          0,
        );
    }
  }
  return dnsOperationSchema.parse({
    kind: op.kind,
    id: op.id,
    machine_id: op.machine_id,
    node_id: op.node_id,
    connection_id: op.connection_id,
    preview_id: op.preview_id,
    node_revision: op.node_revision,
    connection_revision: op.connection_revision,
    host: op.name,
    state: op.state,
    revision: op.revision,
    preview_expires_at: op.expires_at,
    created_at: op.created_at,
    updated_at: op.updated_at,
    confirmed_record_count: count,
  });
}
