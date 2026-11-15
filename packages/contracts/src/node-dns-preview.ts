import { z } from "zod";
export const nodeDNSPreviewInputSchema = z
  .object({
    node_revision: z.number().int().positive(),
    connection_id: z.uuid(),
    connection_revision: z.number().int().positive(),
    ipv4: z.array(z.ipv4()).max(16),
    ipv6: z.array(z.ipv6()).max(16),
    ttl: z.union([z.literal(1), z.number().int().min(60).max(86400)]),
  })
  .strict()
  .refine((v) => v.ipv4.length + v.ipv6.length > 0);
const proposed = z
  .object({
    name: z.string(),
    type: z.enum(["A", "AAAA"]),
    content: z.string(),
    ttl: z.number().int().positive(),
    proxied: z.literal(false),
  })
  .strict();
export const nodeDNSPreviewSchema = z
  .object({
    id: z.uuid(),
    machine_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    connection_id: z.uuid(),
    connection_revision: z.number().int().positive(),
    host: z.string(),
    zone_name: z.string(),
    state: z.enum(["changes", "blocked"]),
    conflicts: z.array(
      z
        .object({
          reason: z.enum([
            "unsupported_zone",
            "delegation",
            "external_record",
            "invalid_snapshot",
            "outside_zone",
            "managed_record_changed",
          ]),
          name: z.string().nullable(),
          record_id: z.string().nullable(),
        })
        .strict(),
    ),
    changes: z.array(
      z.object({ action: z.literal("create"), after: proposed }).strict(),
    ),
    consumed: z.boolean().default(false),
    checked_at: z.number().int(),
    expires_at: z.number().int(),
    // This preview never claims a binding was installed or DNS was changed.
    mode: z.literal("initial_binding"),
  })
  .strict();
export const nodeDNSPreviewOperations = [
  {
    id: "previewNodeDNSBinding",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-preview",
    authentication: "session_or_key",
  },
  {
    id: "getNodeDNSPreview",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-preview",
    authentication: "session_or_key",
  },
] as const;
