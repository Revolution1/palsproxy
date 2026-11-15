import { z } from "zod";
const snapshot = z
  .object({
    operation_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    revision: z.number().int().positive(),
    host: z.string(),
    connection: z
      .object({
        id: z.uuid(),
        name: z.string(),
        status: z.enum(["active", "revoked"]),
      })
      .strict(),
    records: z
      .array(
        z
          .object({
            type: z.enum(["A", "AAAA"]),
            address: z.string(),
            ttl: z.number().int().positive(),
            proxied: z.literal(false),
          })
          .strict(),
      )
      .min(1)
      .max(32),
    created_at: z.number().int(),
  })
  .strict();
export const nodeDNSBindingSchema = z
  .object({
    active: snapshot.nullable(),
    latest_detached: snapshot
      .extend({
        detached_at: z.number().int(),
        reason: z.enum(["node_archived", "manual", "deleted"]),
      })
      .nullable(),
  })
  .strict();
export const dnsBindingDetachSchema = z
  .object({ operation_id: z.uuid(), retain_dns_records: z.literal(true) })
  .strict();
export const dnsBindingOperations = [
  {
    id: "detachNodeDNSBinding",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-binding/detach",
    authentication: "session_or_key",
  },
  {
    id: "getNodeDNSBinding",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-binding",
    authentication: "session_or_key",
  },
] as const;
