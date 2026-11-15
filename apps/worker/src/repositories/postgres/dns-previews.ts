import { nodeDNSPreviewSchema, z } from "@palsproxy/contracts";
import type { NodeDNSPreviewsRepository } from "../node-dns-previews.ts";
import type { DNSMutationPreviewsRepository } from "../dns-mutation-previews.ts";
import { PgManualDNS } from "./manual-dns.ts";
export class PgDNSPreviews extends PgManualDNS {
  authorize: NodeDNSPreviewsRepository["authorize"] = async (
    p,
    machine,
    node,
    input,
    recovering = false,
  ) => {
    await this.call(
      "manual_dns_authorize",
      p,
      { machine, node, input, recovering },
      z.null(),
    );
  };
  save: NodeDNSPreviewsRepository["save"] = async (
    p,
    data,
    intent,
    startedAt,
    authority,
    records,
  ) => {
    await this.call(
      "manual_dns_preview_save",
      p,
      {
        machine: data.machine_id,
        node: data.node_id,
        input: intent,
        data,
        started_at: startedAt,
        authority,
        records,
      },
      z.null(),
    );
  };
  read: NodeDNSPreviewsRepository["read"] = (p, machine, node) =>
    this.call(
      "manual_dns_preview_read",
      p,
      { machine, node },
      nodeDNSPreviewSchema.extend({ consumed: z.boolean() }),
    );
  context: DNSMutationPreviewsRepository["context"] = (
    p,
    machine,
    node,
    input,
  ) =>
    this.call(
      "manual_dns_mutation_context",
      p,
      { machine, node, input },
      z.object({ name: z.string(), zone_id: z.string(), records: z.string() }),
    );
  saveMutation: DNSMutationPreviewsRepository["saveMutation"] = async (
    p,
    machine,
    node,
    input,
    data,
  ) => {
    await this.call(
      "manual_dns_mutation_preview_save",
      p,
      { machine, node, input, data },
      z.null(),
    );
  };
  readMutation: DNSMutationPreviewsRepository["readMutation"] = (
    p,
    machine,
    node,
  ) =>
    this.call(
      "manual_dns_mutation_preview_read",
      p,
      { machine, node },
      z.any(),
    );
}
