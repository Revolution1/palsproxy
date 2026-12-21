import { affectedMemberSchema } from "./source-lifecycle.ts";
import {tuicALPNSchema,tuicRelayModeSchema,tuicCongestionSchema} from "./tuic.ts";
import {managedPortRangeFields,validManagedPortRanges,usesMemberPorts,managedMemberCapacity} from "./managed-ports.ts";
import {multiplexOptionsSchema} from "./multiplex.ts";
import {echOptionsSchema,echConfigListSchema,validManagedECH,validECHPrivateMaterial} from "./ech.ts";
import {vlessEncryptionOptionsSchema,vlessClientEncryptionSchema,vlessServerDecryptionSchema,validVlessEncryptionPair} from "./vless-encryption.ts";
import {mieruTrafficPatternSchema} from './mieru-pattern.ts';
import {mieruManagedPortFields,validManagedMieruPorts} from "./mieru-managed.ts";
import {mieruTransportSchema} from "./mieru.ts";
import {realityPublicKeySchema,realityShortIDSchema} from "./reality.ts";
import {hysteriaPortFields,validHysteriaHopInterval} from "./hysteria-ports.ts";
import {anytlsPaddingSchema} from "./anytls-padding.ts";
import {shadowsocksCipherSchema,shadowsocksKeySize,validShadowsocksKey,validShadowsocksPassword} from "./shadowsocks-keys.ts";
import {tlsTransportFields,validTLSTransport} from "./node-transport.ts";
import { z } from "zod";
import { nodeHostSchema } from "./sources.ts";

const realityTargetSchema=z.string().max(260).refine(value=>{
 const match=/^(\[[^\]]+\]|[^:/?#@\s]+):([0-9]{1,5})$/.exec(value);
 return !!match && nodeHostSchema.safeParse(match[1].replace(/^\[|\]$/g,"")).success && Number(match[2])>=1 && Number(match[2])<=65535;
});
const tlsNodeSettingsSchema = z.object({
  protocol: z.literal("trojan"),
 ...tlsTransportFields,
  listen: z.union([z.ipv4(),z.ipv6()]),
  port: z.number().int().min(1).max(65535),
  server: nodeHostSchema,
  server_port: z.number().int().min(1).max(65535),
  server_name: nodeHostSchema,
  // Local operator maps this alias to external certificate files. The panel
  // cannot select arbitrary filesystem paths or upload private keys.
  certificate_ref: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
}).strict();

export const trojanNodeSettingsSchema=tlsNodeSettingsSchema.extend({multiplex:multiplexOptionsSchema.optional(),ech:echOptionsSchema.optional(),security:z.enum(["tls","reality"]).optional(),certificate_ref:tlsNodeSettingsSchema.shape.certificate_ref.optional(),reality_target:realityTargetSchema.optional(),reality_short_id:realityShortIDSchema.optional()}).strict();
export const shadowsocksNodeSettingsSchema = tlsNodeSettingsSchema.omit({server_name:true,certificate_ref:true,network:true,grpc_service_name:true,httpupgrade_path:true,httpupgrade_host:true,xhttp_path:true,xhttp_host:true,xhttp_mode:true,xhttp_extra:true,h2_path:true,h2_host:true,h2_hosts:true,ws_path:true,ws_host:true}).extend({
 protocol:z.literal("shadowsocks"),
 cipher:shadowsocksCipherSchema,...managedPortRangeFields,
 server_name:z.never().optional(),certificate_ref:z.never().optional(),
}).strict();
export const mieruNodeSettingsSchema=shadowsocksNodeSettingsSchema.omit({cipher:true}).extend({protocol:z.literal("mieru"),traffic_pattern:mieruTrafficPatternSchema.optional(),...mieruManagedPortFields,transport:mieruTransportSchema.default("tcp")}).strict();
export const vmessNodeSettingsSchema=tlsNodeSettingsSchema.extend({protocol:z.literal("vmess"),multiplex:multiplexOptionsSchema.optional(),ech:echOptionsSchema.optional(),security:z.enum(["none","tls"]).optional(),server_name:nodeHostSchema.optional(),certificate_ref:tlsNodeSettingsSchema.shape.certificate_ref.optional()}).strict();

export const vlessNodeSettingsSchema=tlsNodeSettingsSchema.extend({protocol:z.literal("vless"),multiplex:multiplexOptionsSchema.optional(),ech:echOptionsSchema.optional(),encryption:vlessEncryptionOptionsSchema.optional(),flow:z.enum(["","xtls-rprx-vision"]).default(""),security:z.enum(["none","tls","reality"]).optional(),server_name:nodeHostSchema.optional(),certificate_ref:tlsNodeSettingsSchema.shape.certificate_ref.optional(),reality_target:realityTargetSchema.optional(),reality_short_id:realityShortIDSchema.optional()}).strict();
function validManagedSecurity(value:{protocol:string;security?:string;network?:string;server_name?:string;certificate_ref?:string;reality_target?:string;reality_short_id?:string;flow?:string}) {
 if(value.protocol!=="vless" && value.protocol!=="vmess" && value.protocol!=="trojan")return true;
 if(value.security==="none")return value.server_name===undefined && value.certificate_ref===undefined && value.reality_target===undefined && value.reality_short_id===undefined && !value.flow;
 return value.security==="reality" ? !!value.server_name && !!value.reality_target && value.certificate_ref===undefined && (value.network===undefined||value.network==="tcp") : !!value.server_name && !!value.certificate_ref && value.reality_target===undefined && value.reality_short_id===undefined;
}
export const httpNodeSettingsSchema = tlsNodeSettingsSchema.omit({network:true,grpc_service_name:true,httpupgrade_path:true,httpupgrade_host:true,xhttp_path:true,xhttp_host:true,xhttp_mode:true,xhttp_extra:true,h2_path:true,h2_host:true,h2_hosts:true,ws_path:true,ws_host:true,server_name:true,certificate_ref:true}).extend({
 protocol:z.literal("http"),tls_enabled:z.boolean(),
 server_name:nodeHostSchema.optional(),certificate_ref:tlsNodeSettingsSchema.shape.certificate_ref.optional(),
}).strict();
export const socksNodeSettingsSchema = httpNodeSettingsSchema.extend({protocol:z.literal("socks")}).strict();
export const naiveNodeSettingsSchema = tlsNodeSettingsSchema.omit({network:true,grpc_service_name:true,httpupgrade_path:true,httpupgrade_host:true,xhttp_path:true,xhttp_host:true,xhttp_mode:true,xhttp_extra:true,h2_path:true,h2_host:true,h2_hosts:true,ws_path:true,ws_host:true}).extend({protocol:z.literal("naive"),quic:z.boolean().optional(),udp_over_tcp:z.boolean().optional()}).strict();
export const anytlsNodeSettingsSchema = tlsNodeSettingsSchema.omit({network:true,grpc_service_name:true,httpupgrade_path:true,httpupgrade_host:true,xhttp_path:true,xhttp_host:true,xhttp_mode:true,xhttp_extra:true,h2_path:true,h2_host:true,h2_hosts:true,ws_path:true,ws_host:true}).extend({protocol:z.literal("anytls"),padding_scheme:anytlsPaddingSchema}).strict();
const quicNodeSettingsSchema = tlsNodeSettingsSchema.omit({network:true,grpc_service_name:true,httpupgrade_path:true,httpupgrade_host:true,xhttp_path:true,xhttp_host:true,xhttp_mode:true,xhttp_extra:true,h2_path:true,h2_host:true,h2_hosts:true,ws_path:true,ws_host:true});
export const hysteriaNodeSettingsSchema = quicNodeSettingsSchema.extend({
 protocol:z.literal("hysteria"),...hysteriaPortFields,
 obfs_enabled:z.boolean().optional(),
 send_bps:z.number().int().min(16384).max(125000000000).default(12500000),
 receive_bps:z.number().int().min(16384).max(125000000000).default(12500000),
}).strict();
export const hysteria2NodeSettingsSchema = quicNodeSettingsSchema.extend({
 protocol:z.literal("hysteria2"),...hysteriaPortFields,
 obfs_enabled:z.boolean().optional(),
 send_bps:z.number().int().min(0).max(2**50).default(0),
 receive_bps:z.number().int().min(0).max(2**50).default(0),
 ignore_client_bandwidth:z.boolean().default(true),
}).strict();
export const tuicNodeSettingsSchema = quicNodeSettingsSchema.extend({
 protocol:z.literal("tuic"),alpn:tuicALPNSchema.optional(),udp_relay_mode:tuicRelayModeSchema.optional(),congestion_control:tuicCongestionSchema.default("cubic"),
}).strict();
export const managedNodeSettingsSchema = z.discriminatedUnion("protocol",[trojanNodeSettingsSchema,shadowsocksNodeSettingsSchema,vmessNodeSettingsSchema,vlessNodeSettingsSchema,httpNodeSettingsSchema,socksNodeSettingsSchema,anytlsNodeSettingsSchema,hysteriaNodeSettingsSchema,hysteria2NodeSettingsSchema,tuicNodeSettingsSchema,mieruNodeSettingsSchema,naiveNodeSettingsSchema]).refine(validManagedECH).refine(validManagedPortRanges).refine(validManagedSecurity).refine(validHysteriaHopInterval).refine(value=>(value.protocol==="http"||value.protocol==="socks") ? (value.tls_enabled ? !!value.server_name && !!value.certificate_ref && (value.protocol!=="socks" || value.server_name.toLowerCase()===value.server.toLowerCase()) : value.server_name===undefined && value.certificate_ref===undefined) : value.protocol==="naive" || value.protocol==="mieru" || value.protocol==="hysteria" || value.protocol==="hysteria2" || value.protocol==="tuic" || value.protocol==="shadowsocks" || (value.protocol==="anytls" ? value.padding_scheme.join("\n").length<=16384 : validTLSTransport(value)));

export const nodeCreationSchema = z.object({
  name: z.string().trim().min(1).max(80),
  settings: managedNodeSettingsSchema,
  member_ids: z.array(z.uuid()).max(1000),
}).strict().refine((input)=>new Set(input.member_ids).size===input.member_ids.length);

export const issuedCertificateBindingSchema = z.object({request_id:z.uuid(),csr_sha256:z.string().regex(/^[a-f0-9]{64}$/),fingerprint_sha256:z.string().regex(/^[a-f0-9]{64}$/)}).strict();

export const privateNodeConfigSchema = z.object({
  await_site_certificate:z.literal(true).optional(),
 ech_server_keys:z.string().max(4096).optional(),ech_config_list:echConfigListSchema.optional(),
 vless_encryption:vlessClientEncryptionSchema.optional(),vless_decryption:vlessServerDecryptionSchema.optional(),
 reality_private_key:realityPublicKeySchema.optional(),reality_public_key:realityPublicKeySchema.optional(),
  obfs_password:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  server_key:z.string().optional(),
  issued_certificate:issuedCertificateBindingSchema.optional(),
  pending_member_ids:z.array(z.uuid()).max(1000).optional(),
  access_owners:z.record(z.uuid(),z.array(z.uuid()).max(1000)).optional(),
  node_id:z.uuid(), machine_id:z.uuid(), revision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  settings:managedNodeSettingsSchema,
  members:z.array(z.object({member_id:z.uuid(),port_offset:z.number().int().min(0).max(63).optional(),uuid:z.uuid().toLowerCase().optional(),username:z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/).optional(),password:z.string().min(1).max(128)}).strict()).max(1000),
}).strict().refine(input=>{
 if(!usesMemberPorts(input.settings))return input.pending_member_ids===undefined&&input.members.every(m=>m.port_offset===undefined);
 const capacity=managedMemberCapacity(input.settings)!;const pending=input.pending_member_ids??[];
 return input.members.length<=capacity&&input.members.every(m=>m.port_offset!==undefined&&m.port_offset<capacity)&&new Set(input.members.map(m=>m.port_offset)).size===input.members.length&&new Set([...pending,...input.members.map(m=>m.member_id)]).size===pending.length+input.members.length&&pending.length+input.members.length<=1000;
}).refine(input=> "ech" in input.settings && input.settings.ech ? !!input.ech_server_keys&&!!input.ech_config_list&&validECHPrivateMaterial(input.settings.ech.public_name,input.ech_server_keys,input.ech_config_list):input.ech_server_keys===undefined&&input.ech_config_list===undefined).refine(input=>input.settings.protocol==="vless"&&input.settings.encryption ? !!input.vless_encryption&&!!input.vless_decryption&&validVlessEncryptionPair(input.settings.encryption,input.vless_decryption,input.vless_encryption):input.vless_encryption===undefined&&input.vless_decryption===undefined).refine(input=>(input.settings.protocol==="vless" || input.settings.protocol==="trojan") && input.settings.security==="reality" ? !!input.reality_private_key && !!input.reality_public_key : input.reality_private_key===undefined && input.reality_public_key===undefined).refine(input=>(input.settings.protocol==="hysteria" || input.settings.protocol==="hysteria2") && input.settings.obfs_enabled ? !!input.obfs_password : input.obfs_password===undefined).refine(input=>input.settings.protocol==="tuic" ? input.members.every(m=>!!m.uuid && m.uuid!==m.member_id) && new Set(input.members.map(m=>m.uuid)).size===input.members.length : input.members.every(m=>m.uuid===undefined)).refine(input=>input.members.every(m=>input.settings.protocol==="shadowsocks"&&shadowsocksKeySize(input.settings.cipher)>0 ? validShadowsocksKey(input.settings.cipher,m.password) && m.password!==input.server_key : (input.settings.protocol==="vmess"||input.settings.protocol==="vless")?(z.uuid().safeParse(m.password).success && m.password===m.password.toLowerCase()):/^[a-f0-9]{64}$/.test(m.password))).refine(input=>input.settings.protocol==="shadowsocks"&&shadowsocksKeySize(input.settings.cipher)>0&&!usesMemberPorts(input.settings) ? typeof input.server_key==="string"&&validShadowsocksKey(input.settings.cipher,input.server_key) : input.server_key===undefined).refine(input=>usesManagedTLS(input.settings)||input.issued_certificate===undefined).refine(input=>(input.settings.protocol==="naive"||input.settings.protocol==="mieru"||input.settings.protocol==="http"||input.settings.protocol==="socks") ? input.members.every(m=>!!m.username && m.username!==m.member_id) && new Set(input.members.map(m=>m.username)).size===input.members.length : input.members.every(m=>m.username===undefined)).refine((input)=>new Set(input.members.map(m=>m.member_id)).size===input.members.length && new Set(input.members.map(m=>m.password)).size===input.members.length);

export const agentConfigurationSchema=z.object({meter_revision:z.number().int().positive().optional(),meter_boundaries:z.array(z.number().int().positive()).max(1024).optional(),machine_id:z.uuid(),revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),nodes:z.array(privateNodeConfigSchema).max(100)}).strict().refine(value=>new Set(value.nodes.map(n=>n.node_id)).size===value.nodes.length && value.nodes.every(n=>n.machine_id===value.machine_id&&n.revision<=value.revision));

export const nodeCreatedSchema=z.object({pending_member_count:z.number().int().min(0).max(1000).default(0),xhttp_extra_configured:z.literal(true).optional(),node_id:z.uuid(),revision:z.literal(1),machine_revision:z.number().int().min(2).max(Number.MAX_SAFE_INTEGER),name:z.string().min(1).max(80),settings:managedNodeSettingsSchema,member_count:z.number().int().min(0).max(1000)}).strict();

export const nodeStateSchema = z.object({paused:z.boolean(),node_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict();
export const nodeListQuerySchema=z.object({status:z.enum(["active","archived"]).default("active"),cursor:z.uuid().optional()}).strict();
export const nodeSummarySchema=z.object({certificate_environment:z.enum(["staging","production"]).default("staging"),site_dns:z.object({certificate_automation:z.boolean().default(false),name:z.hostname(),state:z.enum(["waiting_address","pending","submitting","unconfirmed","configured","conflict","failed","cleaning","cleaned"])}).strict().nullable().default(null),pending_member_count:z.number().int().min(0).max(1000).default(0),xhttp_extra_configured:z.literal(true).optional(),archived_at:z.iso.datetime().nullable().default(null),paused:z.boolean().default(false),node_id:z.uuid(),revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),name:z.string().min(1).max(80),settings:managedNodeSettingsSchema,member_ids:z.array(z.uuid()).max(1000),inactive_member_ids:z.array(z.uuid()).max(1000)}).strict();
export const nodesResponseSchema=z.object({site_dns_template:z.string().nullable().default(null),next_cursor:z.uuid().nullable().default(null),machine_id:z.uuid(),machine_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),desired_revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),items:z.array(nodeSummarySchema).max(100)}).strict();

export const nodeDetailSchema=nodesResponseSchema.omit({items:true,next_cursor:true}).extend({node:nodeSummarySchema});

export const nodeArchiveSchema=z.object({retain_dns_records:z.boolean().optional(),node_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict();

export const nodeUpdateSchema=z.object({...nodeCreationSchema.shape,node_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1)}).strict().refine(input=>new Set(input.member_ids).size===input.member_ids.length);
export const nodeUpdatedSchema=nodeCreatedSchema.extend({
  revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
    .describe("Runtime configuration revision. Unchanged when only the node name is edited."),
});

// Public node operations configure the server; source sharing owns identities.
export const nodeProvisionSchema=z.object({name:nodeCreationSchema.shape.name,settings:managedNodeSettingsSchema}).strict();
export const nodeProvisionUpdateSchema=nodeProvisionSchema.extend({node_revision:nodeUpdateSchema.shape.node_revision}).strict();

export const nodeArchiveImpactSchema=z.object({node_id:z.uuid(),node_revision:z.number().int().positive(),machine_revision:z.number().int().positive(),can_archive:z.boolean(),dns_operation_pending:z.boolean(),retained_dns_records:z.number().int().nonnegative(),affected_members:z.array(affectedMemberSchema).max(50),affected_member_count:z.number().int().nonnegative()}).strict();

export function usesManagedTLS(settings:z.infer<typeof managedNodeSettingsSchema>): boolean {
 return !((settings.protocol==="vless" || settings.protocol==="vmess") && settings.security==="none") && !((settings.protocol==="vless" || settings.protocol==="trojan") && settings.security==="reality") && settings.protocol!=="mieru" && settings.protocol!=="shadowsocks" && ((settings.protocol!=="http" && settings.protocol!=="socks") || settings.tls_enabled);
}
