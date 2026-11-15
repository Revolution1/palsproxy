import { z } from "zod";
const common = z.object({
  node_revision: z.number().int().positive(),
  connection_id: z.uuid(),
  connection_revision: z.number().int().positive(),
  binding_operation_id: z.uuid(),
  binding_revision: z.number().int().positive(),
});
export const dnsMutationPreviewInputSchema = z.discriminatedUnion("action", [
  common
    .extend({
      action: z.literal("update"),
      ipv4: z.array(z.ipv4()).max(16),
      ipv6: z.array(z.ipv6()).max(16),
      ttl: z.union([z.literal(1), z.number().int().min(60).max(86400)]),
    })
    .strict()
    .refine((v) => v.ipv4.length + v.ipv6.length > 0),
  common.extend({ action: z.literal("delete") }).strict(),
]);
export type DNSMutationPreviewInput = z.infer<
  typeof dnsMutationPreviewInputSchema
>;
const address = z
  .object({
    name: z.string(),
    type: z.enum(["A", "AAAA"]),
    content: z.string(),
    ttl: z.number().int().positive(),
    proxied: z.literal(false),
  })
  .strict();
export const dnsMutationPreviewSchema = z
  .object({
    id: z.uuid(),
    machine_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    connection_id: z.uuid(),
    connection_revision: z.number().int().positive(),
    binding_operation_id: z.uuid(),
    binding_revision: z.number().int().positive(),
    action: z.enum(["update", "delete"]),
    host: z.string(),
    state: z.enum(["changes", "unchanged", "blocked"]),
    changes: z
      .array(
        z.discriminatedUnion("action", [
          z.object({ action: z.literal("create"), after: address }).strict(),
          z
            .object({
              action: z.literal("update"),
              before: address,
              after: address,
            })
            .strict(),
          z.object({ action: z.literal("delete"), before: address }).strict(),
        ]),
      )
      .max(64),
    conflicts: z.array(
      z
        .object({
          reason: z.enum([
            "unsupported_zone",
            "delegation",
            "outside_zone",
            "invalid_snapshot",
            "external_record",
            "managed_record_changed",
          ]),
          name: z.string(),
        })
        .strict(),
    ),
    checked_at: z.number().int(),
    expires_at: z.number().int(),
    consumed: z.boolean(),
  })
  .strict();
export const dnsMutationConfirmSchema = z.discriminatedUnion("action", [
  z.object({ preview_id: z.uuid(), action: z.literal("update") }).strict(),
  z
    .object({
      preview_id: z.uuid(),
      action: z.literal("delete"),
      acknowledge_dns_deletion: z.literal(true),
    })
    .strict(),
]);
export const dnsMutationOperations = [
  {
    id: "previewNodeDNSMutation",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-mutation-preview",
    authentication: "session_or_key",
  },
  {
    id: "getNodeDNSMutationPreview",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-mutation-preview",
    authentication: "session_or_key",
  },
  {
    id: "confirmNodeDNSMutation",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-mutation",
    authentication: "session_or_key",
  },
] as const;
export const dnsMutationScopes = {
  previewNodeDNSMutation: "machines:write",
  getNodeDNSMutationPreview: "machines:read",
  confirmNodeDNSMutation: "machines:write",
} as const;
export const dnsMutationRequests = {
  previewNodeDNSMutation: dnsMutationPreviewInputSchema,
  confirmNodeDNSMutation: dnsMutationConfirmSchema,
};
export const dnsMutationResponses = {
  previewNodeDNSMutation: "DNSMutationPreview",
  getNodeDNSMutationPreview: "DNSMutationPreview",
  confirmNodeDNSMutation: "DNSOperation",
};
