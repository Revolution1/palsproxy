import {validClientECH} from "./ech.ts";
import {validSSPluginPassword} from "./shadowsocks-plugin.ts";
import {validMieruPort} from "./mieru.ts";
import {validRealityClient} from "./reality.ts";
import {validHysteriaHopInterval} from "./hysteria-ports.ts";
import {validShadowsocksPassword} from "./shadowsocks-keys.ts";
import {tlsTransportFields,validTLSTransport} from "./node-transport.ts";
import { nodeMetadataSchema } from "./node-metadata.ts";
import { z } from "zod";
import { safeNodeSchema, manualNodeSchema,validUUIDTransportSecurity } from "./sources.ts";
import { sourceImpactSchema } from "./source-lifecycle.ts";

const password = z.string().min(1).max(512).optional();
export const manualNodeEditSchema = z.discriminatedUnion("protocol", [
 manualNodeSchema.options[11].extend({password}).strict(),
 manualNodeSchema.options[10].extend({password}).strict(),
  manualNodeSchema.options[9].extend({password}).strict(),
  manualNodeSchema.options[7].extend({password}).strict(),
  manualNodeSchema.options[8].extend({password,uuid:z.uuid().toLowerCase().optional()}).strict(),
  manualNodeSchema.options[0].extend({ password }).strict(),
  manualNodeSchema.options[1].extend({ password }).strict(),
 manualNodeSchema.options[2].extend({password:z.uuid().toLowerCase().optional()}).strict(),
 manualNodeSchema.options[3].extend({password:z.uuid().toLowerCase().optional()}).strict(),
 manualNodeSchema.options[4].extend({password:manualNodeSchema.options[4].shape.password.removeDefault().optional()}).strict(),
 manualNodeSchema.options[6].extend({password}).strict(),
 manualNodeSchema.options[5].extend({password:manualNodeSchema.options[5].shape.password.removeDefault().optional()}).strict(),
]).refine(value=>validSSPluginPassword(value,false)).refine(validClientECH).refine(validUUIDTransportSecurity).refine(validMieruPort).refine(validRealityClient).refine(validHysteriaHopInterval).refine(value=>value.protocol==="naive"||value.protocol==="mieru"||value.protocol==="hysteria"||value.protocol==="hysteria2"||value.protocol==="tuic"||value.protocol==="anytls"?true:value.protocol==="socks"?true:value.protocol==="http" ? value.tls || value.sni===undefined : value.protocol==="ss"?(value.password===undefined||validShadowsocksPassword(value.cipher,value.password)):validTLSTransport(value));
export const manualNodeSettingsSchema = z.discriminatedUnion("protocol", [
 manualNodeSchema.options[11].omit({password:true}).strict(),
 manualNodeSchema.options[10].omit({password:true}).strict(),
  manualNodeSchema.options[9].omit({password:true,obfs_password:true}).strict(),
  manualNodeSchema.options[7].omit({password:true,obfs_password:true}).strict(),
  manualNodeSchema.options[8].omit({password:true,uuid:true}).strict(),
  manualNodeSchema.options[0].omit({ password: true,plugin_password:true }).strict(),
  manualNodeSchema.options[1].omit({ password: true }).strict(), manualNodeSchema.options[2].omit({password:true}).strict(), manualNodeSchema.options[3].omit({password:true}).strict(),
manualNodeSchema.options[4].omit({password:true}).strict(),
 manualNodeSchema.options[6].omit({password:true}).strict(),
 manualNodeSchema.options[5].omit({password:true}).strict(),
]).refine(validClientECH).refine(validUUIDTransportSecurity).refine(validMieruPort).refine(validRealityClient).refine(validHysteriaHopInterval).refine(value=>value.protocol==="naive"||value.protocol==="mieru"||value.protocol==="hysteria"||value.protocol==="hysteria2"||value.protocol==="tuic"||value.protocol==="anytls"?true:value.protocol==="socks"?true:value.protocol==="http" ? value.tls || value.sni===undefined : value.protocol==="ss"||validTLSTransport(value));
export const sourceNodeResponseSchema = z
  .object({
    plugin_password_configured:z.literal(true).optional(),
    xhttp_extra_configured:z.literal(true).optional(),
    source_id: z.uuid(),
    revision: z.number().int().positive(),
    id: z.uuid(),
    node: manualNodeSettingsSchema,
  })
  .strict();
export const sourceNodeImpactSchema = sourceImpactSchema
  .extend({
    node_id: z.uuid(),
    all_subscriptions: z.number().int().nonnegative(),
    fixed_subscriptions: z.number().int().nonnegative(),
  })
  .strict();
export const sourceNodeCreateSchema = z
  .object({ node: manualNodeSchema })
  .strict();
export const sourceNodeUpdateSchema = z
  .object({
    node: manualNodeEditSchema,
    impact_token: sourceImpactSchema.shape.impact_token,
  })
  .strict();
export const sourceRenameRuleSchema = z.object({
  find: z.string().max(256),
  replacement: z.string().max(80),
  prefix: z.string().max(80),
  suffix: z.string().max(80),
  regex: z.boolean(),
  query: z.string().max(80).optional(),
  protocol: safeNodeSchema.shape.protocol.optional(),
  only: z.array(safeNodeSchema.pick({ name: true, protocol: true }).extend({
    occurrence: z.number().int().min(0).max(99),
  })).min(1).max(100).optional(),
}).strict().refine(r => !!(r.find || r.prefix || r.suffix));
export type SourceRenameRule = z.infer<typeof sourceRenameRuleSchema>;
export const sourceRenameRulesSchema = z.object({
  revision: z.number().int().positive(),
  rules: z.array(sourceRenameRuleSchema).max(32),
}).strict();
export const sourceNodeRenameSchema = z
  .object({
    rule: sourceRenameRuleSchema.optional(),
    renames: z.array(safeNodeSchema.pick({ id: true, name: true }).strict())
      .min(1).max(100)
      .refine(rows => new Set(rows.map(row => row.id)).size === rows.length),
    impact_token: sourceImpactSchema.shape.impact_token,
  })
  .strict();
export type SourceNodeRename = z.infer<typeof sourceNodeRenameSchema>;
export const sourceNodeDeleteSchema = z
  .object({ impact_token: sourceImpactSchema.shape.impact_token })
  .strict();
export const sourceNodeChangedSchema = z
  .object({
    ok: z.literal(true),
    node_id: z.uuid(),
    revision: z.number().int().positive(),
  })
  .strict();
export type ManualNodeEdit = z.infer<typeof manualNodeEditSchema>;
export type ManualNodeSettings = z.infer<typeof manualNodeSettingsSchema>;

export const sourceNodeOperations = [
  { id: "getSourceRenameRules", method: "GET", path: "/api/v1/sources/{id}/rename-rules", authentication: "session_or_key" },
  { id: "updateSourceNodeMetadata", method: "PUT", path: "/api/v1/sources/{id}/nodes/{nodeId}/metadata", authentication: "session_or_key" },
  {
    id: "getSourceNode",
    method: "GET",
    path: "/api/v1/sources/{id}/nodes/{nodeId}",
    authentication: "session_or_key",
  },
  {
    id: "getSourceNodeImpact",
    method: "GET",
    path: "/api/v1/sources/{id}/nodes/{nodeId}/impact",
    authentication: "session_or_key",
  },
  {
    id: "createSourceNode",
    method: "POST",
    path: "/api/v1/sources/{id}/nodes",
    authentication: "session_or_key",
  },
  {
    id: "renameSourceNodes",
    method: "PATCH",
    path: "/api/v1/sources/{id}/nodes",
    authentication: "session_or_key",
  },
  {
    id: "updateSourceNode",
    method: "PUT",
    path: "/api/v1/sources/{id}/nodes/{nodeId}",
    authentication: "session_or_key",
  },
  {
    id: "deleteSourceNode",
    method: "DELETE",
    path: "/api/v1/sources/{id}/nodes/{nodeId}",
    authentication: "session_or_key",
  },
] as const;
export const sourceNodeRequests = {
  updateSourceNodeMetadata: nodeMetadataSchema,
  createSourceNode: sourceNodeCreateSchema,
  renameSourceNodes: sourceNodeRenameSchema,
  updateSourceNode: sourceNodeUpdateSchema,
  deleteSourceNode: sourceNodeDeleteSchema,
};
export const sourceNodeResponses = {
  SourceRenameRules: sourceRenameRulesSchema,
  SourceNode: sourceNodeResponseSchema,
  SourceNodeImpact: sourceNodeImpactSchema,
  SourceNodeChanged: sourceNodeChangedSchema,
};
export const sourceNodeResponseNames = {
  getSourceRenameRules: "SourceRenameRules",
  updateSourceNodeMetadata: "SourceNodeChanged",
  getSourceNode: "SourceNode",
  getSourceNodeImpact: "SourceNodeImpact",
  createSourceNode: "SourceNodeChanged",
  renameSourceNodes: "Ok",
  updateSourceNode: "SourceNodeChanged",
  deleteSourceNode: "Ok",
};
