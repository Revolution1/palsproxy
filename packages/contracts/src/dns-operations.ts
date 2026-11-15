import { z } from "zod";
export const dnsOperationConfirmSchema = z
  .object({ preview_id: z.uuid() })
  .strict();
export const dnsOperationRecoverySchema = z
  .object({
    connection_id: z.uuid(),
    connection_revision: z.number().int().positive(),
  })
  .strict();
export const dnsOperationActionSchema = z.object({}).strict();
export const dnsOperationSchema = z
  .object({
    kind: z.enum(["create", "update", "delete"]).default("create"),
    id: z.uuid(),
    machine_id: z.uuid(),
    node_id: z.uuid(),
    connection_id: z.uuid(),
    preview_id: z.uuid(),
    node_revision: z.number().int().positive(),
    connection_revision: z.number().int().positive(),
    host: z.string(),
    state: z.enum([
      "prepared",
      "submitting",
      "unconfirmed",
      "conflict",
      "confirmed",
      "cancelled",
    ]),
    revision: z.number().int().positive(),
    preview_expires_at: z.number().int(),
    created_at: z.number().int(),
    updated_at: z.number().int(),
    confirmed_record_count: z.number().int().nonnegative(),
  })
  .strict();
export const latestDNSOperationSchema = z
  .object({ operation: dnsOperationSchema.nullable() })
  .strict();
export const dnsOperations = [
  {
    id: "recoverNodeDNSOperation",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-operation/{operationId}/recover",
    authentication: "session_or_key",
  },
  {
    id: "confirmNodeDNS",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-operation",
    authentication: "session_or_key",
  },
  {
    id: "getNodeDNSOperation",
    method: "GET",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-operation",
    authentication: "session_or_key",
  },
  {
    id: "retryNodeDNSOperation",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-operation/{operationId}/retry",
    authentication: "session_or_key",
  },
  {
    id: "cancelNodeDNSOperation",
    method: "POST",
    path: "/api/v1/machines/{id}/nodes/{nodeId}/dns-operation/{operationId}/cancel",
    authentication: "session_or_key",
  },
] as const;
export const dnsOperationScopes = {
  recoverNodeDNSOperation: "machines:write",
  confirmNodeDNS: "machines:write",
  getNodeDNSOperation: "machines:read",
  retryNodeDNSOperation: "machines:write",
  cancelNodeDNSOperation: "machines:write",
} as const;
export const dnsOperationResponses = {
  recoverNodeDNSOperation: "DNSOperation",
  confirmNodeDNS: "DNSOperation",
  getNodeDNSOperation: "LatestDNSOperation",
  retryNodeDNSOperation: "DNSOperation",
  cancelNodeDNSOperation: "Ok",
};
export const dnsOperationRequests = {
  recoverNodeDNSOperation: dnsOperationRecoverySchema,
  confirmNodeDNS: dnsOperationConfirmSchema,
  retryNodeDNSOperation: dnsOperationActionSchema,
  cancelNodeDNSOperation: dnsOperationActionSchema,
};
