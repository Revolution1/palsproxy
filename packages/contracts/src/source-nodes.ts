import {validSSPluginPassword} from "./shadowsocks-plugin.ts";
import {validMieruPort} from "./mieru.ts";
import {validRealityClient} from "./reality.ts";
import {validHysteriaHopInterval} from "./hysteria-ports.ts";
import {validShadowsocksPassword} from "./shadowsocks-keys.ts";
import {tlsTransportFields,validTLSTransport} from "./node-transport.ts";
import { nodeMetadataSchema } from "./node-metadata.ts";
import { z } from "zod";
import { manualNodeSchema,validUUIDTransportSecurity } from "./sources.ts";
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
]).refine(value=>validSSPluginPassword(value,false)).refine(validUUIDTransportSecurity).refine(validMieruPort).refine(validRealityClient).refine(validHysteriaHopInterval).refine(value=>value.protocol==="naive"||value.protocol==="mieru"||value.protocol==="hysteria"||value.protocol==="hysteria2"||value.protocol==="tuic"||value.protocol==="anytls"?true:value.protocol==="socks"?true:value.protocol==="http" ? value.tls || value.sni===undefined : value.protocol==="ss"?(value.password===undefined||validShadowsocksPassword(value.cipher,value.password)):validTLSTransport(value));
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
]).refine(validUUIDTransportSecurity).refine(validMieruPort).refine(validRealityClient).refine(validHysteriaHopInterval).refine(value=>value.protocol==="naive"||value.protocol==="mieru"||value.protocol==="hysteria"||value.protocol==="hysteria2"||value.protocol==="tuic"||value.protocol==="anytls"?true:value.protocol==="socks"?true:value.protocol==="http" ? value.tls || value.sni===undefined : value.protocol==="ss"||validTLSTransport(value));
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
  updateSourceNode: sourceNodeUpdateSchema,
  deleteSourceNode: sourceNodeDeleteSchema,
};
export const sourceNodeResponses = {
  SourceNode: sourceNodeResponseSchema,
  SourceNodeImpact: sourceNodeImpactSchema,
  SourceNodeChanged: sourceNodeChangedSchema,
};
export const sourceNodeResponseNames = {
  updateSourceNodeMetadata: "SourceNodeChanged",
  getSourceNode: "SourceNode",
  getSourceNodeImpact: "SourceNodeImpact",
  createSourceNode: "SourceNodeChanged",
  updateSourceNode: "SourceNodeChanged",
  deleteSourceNode: "Ok",
};
export const sourceNodeScopes = {
  updateSourceNodeMetadata: "sources:write",
  getSourceNode: "sources:read",
  getSourceNodeImpact: "sources:read",
  createSourceNode: "sources:write",
  updateSourceNode: "sources:write",
  deleteSourceNode: "sources:write",
} as const;
