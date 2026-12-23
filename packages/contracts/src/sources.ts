import { upstreamPoliciesSchema, sourcePurposesSchema, upstreamGroupsSchema, upstreamRoutesSchema } from "./node-metadata.ts";
import {shadowsocksPluginSchema,ssPluginPasswordSchema,validSSPluginPassword} from "./shadowsocks-plugin.ts";
import {tuicALPNSchema,tuicRelayModeSchema,tuicCongestionSchema} from "./tuic.ts";
import {multiplexOptionsSchema} from "./multiplex.ts";
import {clientECHFields,validClientECH} from "./ech.ts";
import {nodeHostSchema} from "./node-host.ts";
import {grpcClientServiceNameSchema} from "./grpc-service.ts";
import {vlessClientEncryptionSchema} from "./vless-encryption.ts";
import {validMieruPort} from "./mieru.ts";
import {mieruClientFields,mieruUsernameSchema} from "./mieru.ts";
import {sourceProtocolSchema} from "./protocols.ts";
import {realityClientFields,validRealityClient} from "./reality.ts";
import {hysteriaPortFields,validHysteriaHopInterval} from "./hysteria-ports.ts";
import {sourceShadowsocksCipherSchema,shadowsocksKeySize,validShadowsocksKey,validShadowsocksPassword} from "./shadowsocks-keys.ts";
import {tlsTransportFields,validTLSTransport} from "./node-transport.ts";
import {sourceGovernanceInfoSchema} from "./source-governance.ts";
import { nodeMetadataSchema, nodeRegionSchema } from "./node-metadata.ts";
import { z } from "zod";
import { distributionPolicySchema } from "./distribution-policy.ts";
import {
  sourceImportFormatSchema,
  sourceRefreshIntervalSchema,
  sourceRefreshInfoSchema,
  sourceImportSettingsSchema,
  sourceHeaderNameSchema,
  sourceUpstreamHeadersSchema,
} from "./source-import-settings.ts";
export {
  sourceImportFormatSchema,
  sourceRefreshIntervalSchema,
  sourceRefreshInfoSchema,
  sourceImportSettingsSchema,
  type SourceImportFormat,
  sourceHeaderNameSchema,
  sourceUpstreamHeadersSchema,
  type SourceUpstreamHeaders,
} from "./source-import-settings.ts";
import {
  sourceImpactSchema,
  sourceLifecycleInputSchema,
} from "./source-lifecycle.ts";
const name = z.string().trim().min(1).max(80);
const host = nodeHostSchema;
export {nodeHostSchema} from "./node-host.ts";
const sourceTransportFields={...tlsTransportFields,grpc_service_name:grpcClientServiceNameSchema.optional()};
const base = {
  name,
  server: host,
  port: z.number().int().min(1).max(65535),
  password: z.string().min(1).max(512),
  udp: z.boolean().default(true),
};
const obfuscationFields = {obfs_enabled:z.boolean().optional(),obfs_password:z.string().min(1).max(512).refine(v=>new TextEncoder().encode(v).length<=512).optional()};
export function validUUIDTransportSecurity(value:{protocol:string;tls?:boolean;security?:string;sni?:string;alpn?:string[];flow?:string}) {
 if(value.protocol!=="vmess" && value.protocol!=="vless")return true;
 const plain=value.protocol==="vmess"?value.tls===false:value.security==="none";
 return plain?value.sni===undefined && !value.alpn?.length && !value.flow:!!value.sni;
}
export const manualNodeSchema = z.discriminatedUnion("protocol", [
  z
    .object({
      ...base,
      protocol: z.literal("ss"),
      cipher: sourceShadowsocksCipherSchema,
      plugin: shadowsocksPluginSchema.optional(),
      plugin_password:ssPluginPasswordSchema.optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      protocol: z.literal("trojan"),
      skip_cert_verify: z.literal(true).optional(),
 multiplex:multiplexOptionsSchema.optional(),...clientECHFields,
      ...realityClientFields,security:z.enum(["tls","reality"]).optional(),
 ...sourceTransportFields,
      sni: host,
      alpn: z
        .array(z.enum(["h2", "http/1.1"]))
        .max(2)
        .default([]),
    })
    .strict(),
  z.object({
    ...base,...sourceTransportFields,protocol:z.literal("vmess"),multiplex:multiplexOptionsSchema.optional(),...clientECHFields,password:z.uuid().toLowerCase(),
    security:z.enum(["auto","aes-128-gcm","chacha20-poly1305"]).default("auto"),
    tls:z.boolean().optional(),sni:host.optional(),alpn:z.array(z.enum(["h2","http/1.1"])).max(2).default([]),
  }).strict(),
 z.object({...base,...sourceTransportFields,...realityClientFields,protocol:z.literal("vless"),skip_cert_verify:z.literal(true).optional(),multiplex:multiplexOptionsSchema.optional(),...clientECHFields,encryption:vlessClientEncryptionSchema.optional(),password:z.uuid().toLowerCase(),flow:z.enum(["","xtls-rprx-vision"]).default(""),sni:host.optional(),alpn:z.array(z.enum(["h2","http/1.1"])).max(2).default([])}).strict(),
 z.object({...base,protocol:z.literal("http"),username:z.string().max(128).regex(/^[^:\r\n\u0000]*$/).default(""),password:z.string().max(512).default(""),tls:z.boolean(),sni:host.optional(),udp:z.literal(false).default(false)}).strict(),
 z.object({...base,protocol:z.literal("socks"),username:z.string().max(255).refine(v=>new TextEncoder().encode(v).length<=255).default(""),password:z.string().max(255).refine(v=>new TextEncoder().encode(v).length<=255).default(""),tls:z.boolean().default(false)}).strict(),
 z.strictObject({
   ...base,
   protocol: z.literal("anytls"),
   skip_cert_verify: z.literal(true).optional(),
   sni: host,
   alpn: z.array(z.string().min(1).max(255)).max(16).default([]),
   client_fingerprint: realityClientFields.client_fingerprint,
   idle_session_check_interval: z.int().positive().max(2147483647).optional(),
   idle_session_timeout: z.int().positive().max(2147483647).optional(),
   min_idle_session: z.int().min(0).max(100).optional(),
   tfo: z.boolean().optional(),
 }),
 z.object({...base,protocol:z.literal("hysteria2"),...hysteriaPortFields,...obfuscationFields,sni:host,alpn:z.array(z.string().min(1).max(255)).max(16).default([])}).strict(),
 z.object({...base,protocol:z.literal("tuic"),uuid:z.uuid().toLowerCase(),sni:host,alpn:tuicALPNSchema.default(["h3"]),udp_relay_mode:tuicRelayModeSchema.optional(),congestion_control:tuicCongestionSchema.default("cubic")}).strict(),
 z.object({...base,protocol:z.literal("hysteria"),...hysteriaPortFields,...obfuscationFields,sni:host,alpn:z.array(z.string().min(1).max(255)).max(16).default(["hysteria"]),up_mbps:z.number().min(16384/125000).max(1000000).default(100),down_mbps:z.number().min(16384/125000).max(1000000).default(100)}).strict(),
 z.object({...base,protocol:z.literal("mieru"),username:mieruUsernameSchema,...mieruClientFields}).strict(),
 z.object({...base,protocol:z.literal("naive"),quic:z.boolean().optional(),username:z.string().min(1).max(255).regex(/^[^:\r\n\u0000]+$/),sni:host,udp:z.boolean().default(false)}).strict(),
]).refine(validSSPluginPassword,{path:["plugin_password"]}).refine(validClientECH).refine(validUUIDTransportSecurity).refine(validMieruPort).refine(validRealityClient).refine(validHysteriaHopInterval).refine(value=>(value.protocol!=="hysteria" && value.protocol!=="hysteria2") || Boolean(value.obfs_enabled)===Boolean(value.obfs_password)).refine(value=>value.protocol==="naive"||value.protocol==="mieru"||value.protocol==="hysteria"||value.protocol==="hysteria2"||value.protocol==="tuic"||value.protocol==="anytls"?true:value.protocol==="socks"?Boolean(value.username)===Boolean(value.password):value.protocol==="http" ? (value.tls || value.sni===undefined)&&Boolean(value.username)===Boolean(value.password) : value.protocol==="ss"?validShadowsocksPassword(value.cipher,value.password):validTLSTransport(value));
export const nodesInputSchema = z
  .object({ nodes: z.array(manualNodeSchema).min(1).max(100) })
  .strict();
const sharingFields = z
  .object({
    visibility: z.enum(["private", "circle", "groups"]),
    excluded_member_ids: z
      .array(z.uuid())
      .max(100)
      .refine((a) => new Set(a).size === a.length)
      .default([]),
    groups: z.array(z.object({ id: z.uuid() }).strict()).max(20),
  })
  .strict();
export const sourceSharingSchema = sharingFields.refine((s) =>
    s.visibility === "groups"
      ? s.groups.length > 0 &&
        new Set(s.groups.map((g) => g.id)).size === s.groups.length
      : s.groups.length === 0,
  );
export const sourceRecordSchema = z
  .object({
    monthly_cost: z.number().finite().min(0).max(100000000).nullable(),
    currency: z.enum(["CNY", "USD", "EUR", "HKD", "JPY"]),
    billing_direction: z.enum(["unknown", "in", "out", "both"]).optional(),
    traffic_account: z.string().trim().min(1).max(64).optional(),
    reset_day: z.number().int().min(1).max(31).optional(),
    monthly_traffic_gb: z.number().finite().min(0).max(1000000000).nullable(),
    notes: z.string().max(500),
  })
  .strict();
export const sourceEditSchema = z
  .object({
    name,
    purposes: sourcePurposesSchema.optional(),
    sharing: sourceSharingSchema,
    record: sourceRecordSchema.optional(),
    status: z.enum(["active", "archived"]),
  })
  .strict();
export const manualSourceCreateSchema = z
  .object({
    name,
    kind: z.literal("manual"),
    nodes: nodesInputSchema.shape.nodes,
    distribution: distributionPolicySchema.optional(),
    sharing: sourceSharingSchema.default({
      visibility: "private",
      groups: [],
      excluded_member_ids: [],
    }),
    record: sourceRecordSchema.default({
      monthly_cost: null,
      currency: "CNY",
      monthly_traffic_gb: null,
      notes: "",
    }),
  })
  .strict();
export const sourceUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((value) => {
    try {
      const u = new URL(value);
      return (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.hash &&
        !!u.hostname
      );
    } catch {
      return false;
    }
  });
export const sourceUpstreamSchema = z
  .object({
    url: sourceUrlSchema,
    upstream_headers: sourceUpstreamHeadersSchema.optional(),
  })
  .strict();
export const importedNodeLimit = 500;
export const sourceBodyBytes = 131072;
export const subscriptionTextSchema = z.string().trim().min(1);
const importedSourceSchema = manualSourceCreateSchema.extend({
    kind: z.literal("imported_nodes"),
    nodes: z.array(manualNodeSchema).min(1).max(importedNodeLimit),
    upstream_policies: upstreamPoliciesSchema.optional(),
    upstream_groups: z.array(z.tuple([name, upstreamGroupsSchema])).max(importedNodeLimit).optional(),
    upstream_routes: z.array(z.tuple([name, upstreamRoutesSchema])).max(importedNodeLimit).optional(),
  });
export const sourcePasteUpdateSchema = importedSourceSchema.pick({
  kind: true, nodes: true, upstream_groups: true, upstream_routes: true, upstream_policies: true,
}).extend({
  impact_token: sourceImpactSchema.shape.impact_token,
  upstream_names: z.array(name).max(importedNodeLimit).optional(),
  clear_rename_rules: z.literal(true).optional(),
}).refine(input => !input.upstream_names || input.upstream_names.length === input.nodes.length);
export type SourcePasteUpdate = z.infer<typeof sourcePasteUpdateSchema>;
export const replaceSourceNodesSchema = z.union([sourcePasteUpdateSchema, nodesInputSchema]);
export const sourceCreateSchema = z.discriminatedUnion("kind", [
  manualSourceCreateSchema,
  importedSourceSchema,
  manualSourceCreateSchema.omit({ nodes: true }).extend({
    kind: z.literal("subscription_text"),
    content: subscriptionTextSchema,
  }),
  manualSourceCreateSchema
    .omit({ nodes: true })
    .extend({
      kind: z.literal("subscription_url"),
      url: sourceUrlSchema,
      input_format: sourceImportFormatSchema.optional(),
      refresh_interval_seconds: sourceRefreshIntervalSchema
        .nullable()
        .optional(),
      upstream_headers: sourceUpstreamHeadersSchema.optional(),
    })
    .strict(),
]);
export const upstreamUsageSchema = z.object({
  upload: z.number().int().nonnegative().nullable(),
  download: z.number().int().nonnegative().nullable(),
  total: z.number().int().nonnegative().nullable(),
  expire: z.number().int().positive().max(253402300799).nullable(),
}).strict();
export type UpstreamUsage = z.infer<typeof upstreamUsageSchema>;

export const remoteInfoSchema = z
  .object({
    usage: upstreamUsageSchema.nullable().optional(),
    refresh_route: z.enum(["direct","cn"]).optional(),
    last_success_at: z.number().int().nullable(),
    checked_at: z.number().int().nullable(),
    last_error: z.string().nullable(),
    format: z.enum(["clash", "uri", "base64-uri"]).nullable(),
    input_format: sourceImportFormatSchema.default("auto"),
    header_names: z.array(sourceHeaderNameSchema).max(3).default([]),
    refresh: sourceRefreshInfoSchema.optional(),
    sync: z
      .object({
        id: z.uuid(),
        state: z.enum([
          "queued",
          "running",
          "succeeded",
          "failed",
          "cancelled",
        ]),
        created_at: z.number().int(),
        started_at: z.number().int().nullable(),
        eligible_at: z.number().int().nullable().optional(),
        finished_at: z.number().int().nullable(),
        error_code: z.string().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export const safeNodeSchema = z
  .object({ id: z.uuid(), name, protocol: sourceProtocolSchema, ip_region: nodeRegionSchema.optional(), upstream_groups: upstreamGroupsSchema.optional(), upstream_routes: upstreamRoutesSchema.optional(), metadata: nodeMetadataSchema.optional() })
  .strict();
export const sourceSchema = sourceEditSchema.extend({
  // Recipients see the visibility mode without the owner's audience lists.
  sharing: z.union([sourceSharingSchema, sharingFields.extend({
    visibility: z.literal("groups"),
    groups: sharingFields.shape.groups.max(0),
    excluded_member_ids: z.array(z.uuid()).max(0),
  })]),
  governance: sourceGovernanceInfoSchema.optional(),
  record: sourceRecordSchema,
  id: z.uuid(),
  owner_id: z.uuid(),
  owner_name: z.string().optional(),
  kind: z.enum(["manual", "subscription_url", "managed"]),
  remote: remoteInfoSchema.nullable(),
  refresh_paused: z.boolean(),
  distribution_paused: z.boolean(),
  managed_machine_id: z.uuid().nullable().optional(),
  managed_ready: z.boolean().optional(),
  revision: z.number().int().positive(),
  snapshot_id: z.uuid(),
  nodes: z.array(safeNodeSchema),
  upstream_policies: upstreamPoliciesSchema.optional(),
  created_at: z.iso.datetime(),
});
export const sourcesResponseSchema = z
  .object({ items: z.array(sourceSchema), next_cursor: z.string().nullable() })
  .strict();
export const sourceListFiltersSchema = z
  .object({
    view: z.enum(["all", "mine", "friends", "shared", "visible_shared"]).default("all"),
    q: z.string().trim().max(80).optional(),
    kind: z.enum(["manual", "subscription_url", "managed"]).optional(),
    status: z.enum(["active", "archived"]).optional(),
    owner_id: z.uuid().optional(),
  })
  .strict();
export type SourceListFilters = z.infer<typeof sourceListFiltersSchema>;
export type SourceInput = z.infer<typeof sourceCreateSchema>;
export type SourceEdit = z.infer<typeof sourceEditSchema>;
export type ManualNode = z.infer<typeof manualNodeSchema>;
export type Source = z.infer<typeof sourceSchema>;
export const sourceOperations = [
  {
    id: "updateSourceImportSettings",
    method: "PUT",
    path: "/api/v1/sources/{id}/import-settings",
    authentication: "session_or_key",
  },
  {
    id: "getSourceImpact",
    method: "GET",
    path: "/api/v1/sources/{id}/impact",
    authentication: "session_or_key",
  },
  {
    id: "updateSourceLifecycle",
    method: "PUT",
    path: "/api/v1/sources/{id}/lifecycle",
    authentication: "session_or_key",
  },
  {
    id: "updateSourceRecord",
    method: "PUT",
    path: "/api/v1/sources/{id}/record",
    authentication: "session_or_key",
  },
  {
    id: "refreshSource",
    method: "POST",
    path: "/api/v1/sources/{id}/refresh",
    authentication: "session_or_key",
  },
  {
    id: "updateSourceUpstream",
    method: "PUT",
    path: "/api/v1/sources/{id}/upstream",
    authentication: "session_or_key",
  },
  {
    id: "listSources",
    method: "GET",
    path: "/api/v1/sources",
    authentication: "session_or_key",
  },
  {
    id: "getSource",
    method: "GET",
    path: "/api/v1/sources/{id}",
    authentication: "session_or_key",
  },
  {
    id: "createSource",
    method: "POST",
    path: "/api/v1/sources",
    authentication: "session_or_key",
  },
  {
    id: "updateSource",
    method: "PATCH",
    path: "/api/v1/sources/{id}",
    authentication: "session_or_key",
  },
  {
    id: "replaceSourceNodes",
    method: "PUT",
    path: "/api/v1/sources/{id}/nodes",
    authentication: "session_or_key",
  },
] as const;
export const sourceRequestSchemas = {
  updateSourceImportSettings: sourceImportSettingsSchema,
  updateSourceLifecycle: sourceLifecycleInputSchema,
  updateSourceRecord: sourceRecordSchema,
  refreshSource: z.object({}).strict(),
  updateSourceUpstream: sourceUpstreamSchema,
  createSource: sourceCreateSchema,
  updateSource: sourceEditSchema,
  replaceSourceNodes: replaceSourceNodesSchema,
};
export const sourceResponseSchemas = {
  SourceImpact: sourceImpactSchema,
  Source: sourceSchema,
  Sources: sourcesResponseSchema,
};
export const sourceResponseNames: Record<string, string> = {
  updateSourceImportSettings: "Ok",
  getSourceImpact: "SourceImpact",
  updateSourceLifecycle: "Ok",
  updateSourceRecord: "Ok",
  refreshSource: "Ok",
  updateSourceUpstream: "Ok",
  listSources: "Sources",
  getSource: "Source",
  createSource: "Source",
  updateSource: "Ok",
  replaceSourceNodes: "Ok",
};
