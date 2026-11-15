import { z } from "zod";
const dnsName = z.hostname().transform((value) => value.toLowerCase());
const token = z
  .string()
  .min(16)
  .max(512)
  .regex(/^[A-Za-z0-9_-]+$/)
  .meta({ writeOnly: true, format: "password" });
export const dnsConnectionCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    provider: z.literal("cloudflare"),
    zone_id: z.string().regex(/^[a-f0-9]{32}$/),
    zone_name: dnsName,
    names: z.array(dnsName).min(1).max(100),
    token,
  })
  .strict()
  .refine((value) =>
    value.names.every(
      (name) =>
        name === value.zone_name || name.endsWith("." + value.zone_name),
    ),
  );
export const dnsConnectionRotateSchema = z.object({ token }).strict();
export const dnsConnectionRevokeSchema = z.object({}).strict();
export const dnsConnectionSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    provider: z.literal("cloudflare"),
    zone_id: z.string(),
    zone_name: z.string(),
    names: z.array(z.string()),
    revision: z.number().int().positive(),
    status: z.enum(["active", "revoked"]),
    verification: z.literal("not_checked"),
    created_at: z.number().int(),
    updated_at: z.number().int(),
  })
  .strict();
export const dnsConnectionsSchema = z
  .object({
    items: z.array(dnsConnectionSchema),
    next_cursor: z.string().nullable(),
  })
  .strict();
export const dnsConnectionCreatedSchema = z.object({ id: z.uuid() }).strict();
export const dnsConnectionOperations = [
  {
    id: "listDNSConnections",
    method: "GET",
    path: "/api/v1/dns-connections",
    authentication: "session_or_key",
  },
  {
    id: "getDNSConnection",
    method: "GET",
    path: "/api/v1/dns-connections/{id}",
    authentication: "session_or_key",
  },
  {
    id: "createDNSConnection",
    method: "POST",
    path: "/api/v1/dns-connections",
    authentication: "session_or_key",
  },
  {
    id: "rotateDNSConnection",
    method: "PUT",
    path: "/api/v1/dns-connections/{id}/credential",
    authentication: "session_or_key",
  },
  {
    id: "revokeDNSConnection",
    method: "POST",
    path: "/api/v1/dns-connections/{id}/revoke",
    authentication: "session_or_key",
  },
] as const;
export const dnsConnectionScopes = {
  listDNSConnections: "dns:read",
  getDNSConnection: "dns:read",
  createDNSConnection: "dns:write",
  rotateDNSConnection: "dns:write",
  revokeDNSConnection: "dns:write",
} as const;
export const dnsConnectionResponses = {
  listDNSConnections: "DNSConnections",
  getDNSConnection: "DNSConnection",
  createDNSConnection: "DNSConnectionCreated",
  rotateDNSConnection: "Ok",
  revokeDNSConnection: "Ok",
};
export const dnsConnectionRequests = {
  createDNSConnection: dnsConnectionCreateSchema,
  rotateDNSConnection: dnsConnectionRotateSchema,
  revokeDNSConnection: dnsConnectionRevokeSchema,
};
