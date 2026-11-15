import { dnsConnectionSchema, z } from "@palsproxy/contracts";
import type { DNSConnectionsRepository } from "../dns-connections.ts";
import { PgManualDNS } from "./manual-dns.ts";
export class PgDNSConnections extends PgManualDNS {
  protected override receiptCategory = "connection";
  list: DNSConnectionsRepository["list"] = (p, cursor) =>
    this.call(
      "dns_connection_list",
      p,
      { cursor },
      z.object({
        items: z.array(dnsConnectionSchema),
        next_cursor: z.string().nullable(),
      }),
    );
  read: DNSConnectionsRepository["read"] = (p, id) =>
    this.call("dns_connection_read", p, { id }, dnsConnectionSchema);
  create: DNSConnectionsRepository["create"] = async (
    p,
    id,
    input,
    sealed,
    now,
  ) => {
    await this.call(
      "dns_connection_create",
      p,
      { id, input, sealed, now },
      z.null(),
    );
  };
  replace: DNSConnectionsRepository["replace"] = async (
    p,
    id,
    revision,
    sealed,
    now,
  ) => {
    await this.call(
      "dns_connection_replace",
      p,
      { id, revision, sealed, now },
      z.null(),
    );
  };
  credential: DNSConnectionsRepository["credential"] = (p, id, revision) =>
    this.call(
      "dns_connection_credential",
      p,
      { id, revision },
      z.object({
        id: z.string(),
        owner_id: z.string(),
        revision: z.number(),
        token_sealed: z.string(),
        zone_id: z.string(),
        zone_name: z.string(),
        names: z.string(),
      }),
    );
}
