import { mihomoECHOptionsSchema } from "./ech.ts";
import { importUpstreamMetadata } from "./import-groups.ts";
import {parsePluginURI,pluginFromClash} from "./shadowsocks-plugin.ts";
import {multiplexOptionsSchema} from "@palsproxy/contracts";
import {echConfigListSchema} from "@palsproxy/contracts";
import {xhttpExtraSchema,type XHTTPExtra} from "@palsproxy/contracts";
import { extraFromMihomo, importedXHTTPPathSchema, mihomoXHTTPOptionsSchema } from "./xhttp-extra.ts";
import {mieruClientFields,mieruUsernameSchema} from "@palsproxy/contracts";
import {realityPublicKeySchema,realityShortIDSchema,realityFingerprintSchema} from "@palsproxy/contracts";
import { parseDocument, isAlias, visit } from "yaml";
import {
  manualNodeSchema,
  portSetSchema,
  sourceImportFormatSchema,
  type SourceImportFormat,
  type UpstreamRoute,
  type ManualNode,
  z,
} from "@palsproxy/contracts";
export class SubscriptionParseError extends Error {
  readonly code: string;
  constructor(code = "source_invalid_content") {
    super(code);
    this.code = code;
  }
}
const invalid = () => new SubscriptionParseError();
const unsupported = () => new SubscriptionParseError("source_unsupported_node");
const node = (value: unknown) => {
  const result = manualNodeSchema.safeParse(value);
  if (!result.success) throw unsupported();
  return result.data;
};
const decode64 = (text: string) => {
  const normalized = text
    .replace(/\s/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 === 1)
    throw invalid();
  const binary = atob(
    normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="),
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(binary, (c) => c.charCodeAt(0)),
  );
};
function importedTransport(network:string|undefined,path?:string,host?:string) {
 if(network==="h2"||network==="http")return {network:"h2" as const,h2_path:path??"/",...(host===undefined?{}:host.includes(',')?{h2_hosts:host.split(',').map(v=>v.trim())}:{h2_host:host})};
 if(network==="httpupgrade")return {network:"httpupgrade" as const,httpupgrade_path:path??"/",...(host===undefined?{}:{httpupgrade_host:host})};
 if(network!==undefined&&network!=="tcp"&&network!=="ws")throw unsupported();
 if(network!=="ws") {if(path!==undefined||host!==undefined)throw unsupported();return {};}
 return {network:"ws" as const,ws_path:path??"/",...(host===undefined?{}:{ws_host:host})};
}
function importedXHTTPExtra(value:unknown):XHTTPExtra{try{const parsed=xhttpExtraSchema.safeParse(typeof value==='string'?JSON.parse(value):value);if(!parsed.success)throw unsupported();return parsed.data;}catch{throw unsupported();}}
function uriTransport(q: URLSearchParams, protocol: "vless" | "trojan") {
  const network = q.get("type") ?? undefined;
  const mode = q.get("mode");
  if (q.has("extra") && network !== "xhttp") throw unsupported();
  if (network === "xhttp") {
    const path = importedXHTTPPathSchema.safeParse(q.get("path") ?? "/");
    if (q.has("serviceName") || !path.success) throw unsupported();
    return {
      network: "xhttp" as const, xhttp_path: path.data,
      xhttp_host: q.get("host") ?? "", xhttp_mode: mode ?? "auto",
      ...(q.has("extra") ? { xhttp_extra: importedXHTTPExtra(q.get("extra")) } : {}),
    };
  }
  if (network === "grpc") {
    if (q.has("path") || q.has("host") || (mode !== null && mode !== "gun")) throw unsupported();
    return { network: "grpc" as const, grpc_service_name: q.get("serviceName") ?? "GunService" };
  }
  // XBoard's General VLESS serializer leaves its gRPC default on other transports.
  const unusedVlessMode = protocol === "vless" && mode === "multi";
  if (q.has("serviceName") || (mode !== null && !unusedVlessMode)) throw unsupported();
  return importedTransport(network, q.get("path") ?? undefined, q.get("host") ?? undefined);
}
const clashTransport={network:z.enum(["tcp","ws","grpc","xhttp","h2"]).optional(),"h2-opts":z.object({path:z.string().optional(),host:z.array(z.string()).max(16).optional()}).strict().optional(),"xhttp-opts":mihomoXHTTPOptionsSchema.optional(),"grpc-opts":z.object({"grpc-service-name":z.string().optional()}).strict().optional(),"ws-opts":z.object({"v2ray-http-upgrade":z.boolean().optional(),path:z.string().optional(),headers:z.object({Host:z.string().optional()}).strict().optional()}).strict().optional()};
function fromClashTransport(p: {
  server: string; port: number; type: string; network?: string;
  tls?: boolean; sni?: string; servername?: string; alpn?: string[];
  "client-fingerprint"?: string; "skip-cert-verify"?: boolean;
  "h2-opts"?: { path?: string; host?: string[] };
  "xhttp-opts"?: z.infer<typeof mihomoXHTTPOptionsSchema>;
  "grpc-opts"?: { "grpc-service-name"?: string };
  "ws-opts"?: { "v2ray-http-upgrade"?: boolean; path?: string; headers?: { Host?: string } };
}) {
 if(p["h2-opts"]!==undefined&&p.network!=="h2")throw unsupported();
 if(p["xhttp-opts"]!==undefined&&p.network!=="xhttp")throw unsupported();
 if(p["ws-opts"]!==undefined&&p.network!=="ws")throw unsupported();
 if(p["grpc-opts"]!==undefined&&p.network!=="grpc")throw unsupported();
 if(p.network==="h2"){const hosts=p["h2-opts"]?.host;return hosts&&hosts.length>1?{network:"h2" as const,h2_path:p["h2-opts"]?.path??"/",h2_hosts:hosts}:importedTransport("h2",p["h2-opts"]?.path,hosts?.[0]);}
  if (p.network === "xhttp") {
    const options = p["xhttp-opts"] ?? {};
    try {
      const extra = extraFromMihomo(options, {
        server: p.server, port: p.port, sni: p.sni ?? p.servername ?? p.server,
        tls: p.type === "trojan" || !!p.tls, alpn: p.alpn,
        clientFingerprint: p["client-fingerprint"], skipCertVerify: p["skip-cert-verify"],
      });
      return {
        network: "xhttp" as const, xhttp_path: options.path ?? "/",
        xhttp_host: options.host ?? "", xhttp_mode: options.mode ?? "auto",
        ...(extra ? { xhttp_extra: extra } : {}),
      };
    } catch {
      throw unsupported();
    }
  }
 if(p.network==="grpc")return {network:"grpc" as const,grpc_service_name:p["grpc-opts"]?.["grpc-service-name"]??"GunService"};
 if(p.network==="ws"&&p["ws-opts"]?.["v2ray-http-upgrade"])return {network:"httpupgrade" as const,httpupgrade_path:p["ws-opts"]?.path??"/",...(p["ws-opts"]?.headers?.Host===undefined?{}:{httpupgrade_host:p["ws-opts"].headers.Host})};
 return importedTransport(p.network,p["ws-opts"]?.path,p["ws-opts"]?.headers?.Host);
}
const vmessURI = z.object({
 ech:echConfigListSchema.optional(),v:z.literal("2").optional(),ps:z.string().optional(),add:z.string(),port:z.union([z.number(),z.string().regex(/^\d+$/)]),id:z.uuid(),
 aid:z.union([z.literal(0),z.literal("0")]).optional(),net:z.enum(["tcp","ws","grpc","httpupgrade","xhttp","h2","http"]),type:z.enum(["none","ws","grpc","gun","httpupgrade","xhttp","h2","http"]).optional(),
 extra:z.union([z.string().max(32768),xhttpExtraSchema]).optional(),
 mode:z.string().optional(),host:z.string().optional(),path:z.string().optional(),tls:z.enum(["tls","none",""]).optional(),sni:z.string().optional(),
 alpn:z.string().optional(),scy:z.enum(["auto","aes-128-gcm","chacha20-poly1305"]).optional(),
}).strict();
function fromURI(line: string, index: number): ManualNode {
 if(line.startsWith("vmess://")) {
  const parsed=vmessURI.safeParse(JSON.parse(decode64(line.slice(8))));
  if(!parsed.success)throw unsupported();
  const p=parsed.data;
  if(p.net!=="grpc" && p.type!==undefined && p.type!=="none" && !((p.net==="ws"||p.net==="httpupgrade"||p.net==="xhttp"||p.net==="h2"||p.net==="http") && p.type===p.net))throw unsupported();
  if(p.net==="grpc" && (p.host || (p.type!==undefined && !["none","grpc","gun"].includes(p.type))))throw unsupported();
  if(p.net!=="xhttp" && (p.mode!==undefined||p.extra!==undefined))throw unsupported();
  const transport=p.net==="xhttp"?{network:"xhttp" as const,xhttp_path:p.path??"/",xhttp_host:p.host??"",xhttp_mode:p.mode??"auto",...(p.extra!==undefined?{xhttp_extra:importedXHTTPExtra(p.extra)}:{})}:p.net==="grpc"?{network:"grpc" as const,grpc_service_name:p.path||"GunService"}:importedTransport(p.net,p.path||undefined,p.host||undefined);
  return node({...transport,...(p.ech?{ech_config_list:p.ech}:{}),name:p.ps||"Imported node "+(index+1),protocol:"vmess",server:p.add,port:Number(p.port),password:p.id,security:p.scy??"auto",...(p.tls==="tls"?{sni:p.sni||p.add}:{tls:false,...(p.sni?{sni:p.sni}:{})}),alpn:p.alpn?p.alpn.split(","):[],udp:true});
 }
  let normalized = line;
  if (line.startsWith("ss://") && !line.slice(5).split(/[?#]/)[0].includes("@")) {
    const [encoded, ...fragment] = line.slice(5).split("#");
    normalized =
      "ss://" +
      decode64(encoded.split("?")[0]) +
      (encoded.includes("?") ? "?" + encoded.slice(encoded.indexOf("?") + 1) : "") +
      (fragment.length ? "#" + fragment.join("#") : "");
  }
  // WHATWG URL accepts a single numeric port. Extract only the Hysteria2
  // authority extension, then delegate credentials/host/query parsing to URL.
  let authorityPorts: string | undefined;
  const multiPort = /^(hysteria2:\/\/|hy2:\/\/)([^/?#]+)(.*)$/.exec(normalized);
  const authority = multiPort && /^(.*):([0-9][0-9,-]*)$/.exec(multiPort[2]);
  if (multiPort && authority && /[,-]/.test(authority[2])) {
    if (!portSetSchema.safeParse(authority[2]).success) throw unsupported();
    authorityPorts = authority[2];
    const firstPort = authorityPorts.split(/[,-]/)[0];
    normalized = multiPort[1] + authority[1] + ":" + firstPort + multiPort[3];
  }
  const u = new URL(normalized);
  if (authorityPorts) {
    const queryPorts = u.searchParams.getAll("mport");
    if (queryPorts.length > 1 || (queryPorts.length === 1 && queryPorts[0] !== authorityPorts)) throw unsupported();
    u.searchParams.set("mport", authorityPorts);
  }
  const name = u.hash
    ? decodeURIComponent(u.hash.slice(1))
    : "Imported node " + (index + 1);
  const common = {
    name,
    server: u.hostname.replace(/^\[|\]$/g, ""),
    port: Number(u.port),
    udp: true,
  };
  if (u.pathname !== "" && u.pathname !== "/") throw unsupported();
  if(u.protocol==="socks:"||u.protocol==="socks5:"){if(u.search||Boolean(u.username)!==Boolean(u.password))throw unsupported();return node({...common,protocol:"socks",username:decodeURIComponent(u.username),password:decodeURIComponent(u.password),tls:false});}
  if (u.protocol === "naive+https:") {
    for (const key of u.searchParams.keys()) if (!["sni", "quic", "udp-over-tcp"].includes(key) || u.searchParams.getAll(key).length !== 1) throw unsupported();
    const quic = u.searchParams.get("quic");
    const udp = u.searchParams.get("udp-over-tcp");
    if (udp !== null && udp !== "true" && udp !== "false") throw unsupported();
    if (quic !== null && quic !== "true" && quic !== "false") throw unsupported();
    return node({...common,protocol:"naive",...(quic===null?{}:{quic:quic==="true"}),port:u.port ? Number(u.port) : 443,username:decodeURIComponent(u.username),password:decodeURIComponent(u.password),sni:u.searchParams.get("sni")||common.server,udp:udp==="true"});
  }
  if (u.protocol === "http:" || u.protocol === "https:") {
 if(u.search || Boolean(u.username)!==Boolean(u.password))throw unsupported();
 return node({...common,protocol:"http",port:Number(u.port)||(u.protocol==="https:"?443:80),username:decodeURIComponent(u.username),password:decodeURIComponent(u.password),tls:u.protocol==="https:",udp:false});
 }
  if (u.protocol === "hysteria:") {
    const q=u.searchParams;
    for(const key of q.keys())if(!["auth","peer","sni","alpn","upmbps","downmbps","insecure","protocol","obfs","obfsParam","mport"].includes(key)||q.getAll(key).length!==1)throw unsupported();
    if(u.username||u.password||(q.has("insecure")&&q.get("insecure")!=="0")||(q.has("protocol")&&q.get("protocol")!=="udp"))throw unsupported();
    const mode=q.get("obfs")??"", obfsPassword=q.get("obfsParam")??"";
    if((mode!=="" && mode!=="xplus") || Boolean(mode)!==Boolean(obfsPassword))throw unsupported();
    return node({...common,protocol:"hysteria",...(q.get("mport")?{ports:q.get("mport")} : {}),...(mode?{obfs_enabled:true,obfs_password:obfsPassword} : {}),password:q.get("auth"),sni:q.get("sni")||q.get("peer")||common.server,alpn:q.has("alpn")?q.get("alpn")!.split(","):["hysteria"],up_mbps:q.has("upmbps")?Number(q.get("upmbps")):100,down_mbps:q.has("downmbps")?Number(q.get("downmbps")):100});
  }
  if (["hysteria2:","hy2:","tuic:"].includes(u.protocol)) {
    const q = u.searchParams;
 if(q.has("ech") && !["trojan:","vless:"].includes(u.protocol))throw unsupported();
    const tuic = u.protocol === "tuic:";
    const allowed = tuic ? ["sni","alpn","congestion_control","udp_relay_mode","allow_insecure"] : ["sni","alpn","insecure","obfs","obfs-password","mport"];
    for (const key of q.keys()) if (!allowed.includes(key) || q.getAll(key).length !== 1) throw unsupported();
    if ((q.has("insecure") && q.get("insecure") !== "0") || (q.has("allow_insecure") && q.get("allow_insecure") !== "0")) throw unsupported();
    const connection = {...common,port:common.port || 443,sni:q.get("sni") || common.server,alpn:q.has("alpn") ? q.get("alpn")!.split(",") : tuic ? ["h3"] : []};
    if (tuic) return node({...connection,protocol:"tuic",uuid:decodeURIComponent(u.username),password:decodeURIComponent(u.password),congestion_control:q.get("congestion_control") || "cubic",...(q.has("udp_relay_mode")?{udp_relay_mode:q.get("udp_relay_mode")}:{})});
    const authentication = decodeURIComponent(u.username) + (u.password ? ":" + decodeURIComponent(u.password) : "");
    if(q.has("obfs") && q.get("obfs")!=="salamander" || q.has("obfs-password")!==q.has("obfs"))throw unsupported();
    return node({...connection,protocol:"hysteria2",password:authentication,...(q.get("mport")?{ports:q.get("mport")} : {}),...(q.has("obfs-password")?{obfs_enabled:true,obfs_password:q.get("obfs-password")}:{})});
  }
  if (u.protocol === "anytls:") {
    const q=u.searchParams;
    if(u.password)throw unsupported();
    for(const key of q.keys())if(!["sni","insecure","alpn"].includes(key)||q.getAll(key).length!==1)throw unsupported();
    const insecure = q.get("insecure");
    if (insecure !== null && insecure !== "0" && insecure !== "1") throw unsupported();
    return node({...common,protocol:"anytls",...(insecure === "1" ? {skip_cert_verify:true} : {}),password:decodeURIComponent(u.username),sni:q.get("sni")||common.server,alpn:q.has("alpn")?q.get("alpn")!.split(","):[]});
  }
  if (u.protocol === "vless:") {
    if (u.password) throw unsupported();
    const q = u.searchParams;
    const security = q.get("security") ?? "none";
    const allowInsecure = q.get("allowInsecure");
    const network = q.get("type");
    for (const key of q.keys()) {
      if (!["security", "type", "encryption", "sni", "alpn", "flow", "path", "host", "serviceName", "mode", "extra", "pbk", "sid", "fp", "ech", "allowInsecure"].includes(key) || q.getAll(key).length !== 1)
        throw unsupported();
    }
    if (!["none", "tls", "reality"].includes(security)
      || (network !== null && !["tcp", "ws", "grpc", "httpupgrade", "xhttp", "h2", "http"].includes(network))
      || (allowInsecure !== null && (security !== "tls" || (allowInsecure !== "0" && allowInsecure !== "1"))))
      throw unsupported();

    return node({
      ...common, ...uriTransport(q, "vless"), protocol: "vless",
      password: decodeURIComponent(u.username), flow: q.get("flow") ?? "",
      alpn: q.has("alpn") ? q.get("alpn")!.split(",") : [],
      ...(security !== "tls" ? { security } : {}),
      ...(security !== "none" ? { sni: q.get("sni") ?? common.server } : q.has("sni") ? { sni: q.get("sni") } : {}),
      ...(q.has("encryption") && q.get("encryption") !== "none" ? { encryption: q.get("encryption") } : {}),
      ...(q.has("ech") ? { ech_config_list: q.get("ech") } : {}),
      ...(q.has("pbk") ? { reality_public_key: q.get("pbk") } : {}),
      ...(q.has("sid") ? { reality_short_id: q.get("sid") } : {}),
      ...(q.has("fp") ? { client_fingerprint: q.get("fp") } : {}),
      ...(allowInsecure === "1" ? { skip_cert_verify: true } : {}),
    });
  }
  if (u.protocol === "ss:") {
    for(const key of u.searchParams.keys())if(key!=="plugin"||u.searchParams.getAll(key).length!==1)throw unsupported();
    let plugin;try{if(u.searchParams.has("plugin"))plugin=parsePluginURI(u.searchParams.get("plugin")!);}catch{throw unsupported();}
    const credentials = u.password
      ? decodeURIComponent(u.username) + ":" + decodeURIComponent(u.password)
      : decode64(decodeURIComponent(u.username));
    const colon = credentials.indexOf(":");
    if (colon < 1) throw unsupported();
    return node({
      ...common,
      protocol: "ss",
      cipher: credentials.slice(0, colon),
      ...(plugin??{}),
      password: credentials.slice(colon + 1),
    });
  }
  if (u.protocol === "trojan:") {
    if (u.password) throw unsupported();
    const q = u.searchParams;
    for (const key of q.keys())
      if (
        !["sni", "peer", "alpn", "allowInsecure", "type", "security", "path", "host", "serviceName", "mode", "extra", "pbk", "sid", "fp", "ech"].includes(
          key,
        ) ||
        q.getAll(key).length !== 1
      )
        throw unsupported();
    if (
      (q.has("allowInsecure") && q.get("allowInsecure") !== "0") ||
      (q.has("type") && !["tcp","ws","grpc","httpupgrade","xhttp","h2","http"].includes(q.get("type")!)) ||
      (q.has("security") && !["tls","reality"].includes(q.get("security")!)) ||
      (q.has("sni") && q.has("peer") && q.get("sni") !== q.get("peer"))
    )
      throw unsupported();
    return node({
      ...common,
      ...uriTransport(q, "trojan"),
      protocol: "trojan",
      ...(q.has("ech")?{ech_config_list:q.get("ech")} : {}),...(q.get("security")==="reality"?{security:"reality"}:{}),...(q.has("pbk")?{reality_public_key:q.get("pbk")} : {}),...(q.has("sid")?{reality_short_id:q.get("sid")} : {}),...(q.has("fp")?{client_fingerprint:q.get("fp")} : {}),
      password: decodeURIComponent(u.username),
      sni: q.get("sni") ?? q.get("peer") ?? common.server,
      alpn: q.has("alpn") ? q.get("alpn")!.split(",") : [],
    });
  }
  throw unsupported();
}
const clashMuxSchema=z.object({enabled:z.literal(true),protocol:multiplexOptionsSchema.shape.protocol,padding:multiplexOptionsSchema.shape.padding,"max-connections":multiplexOptionsSchema.shape.max_connections,"brutal-opts":z.object({enabled:z.literal(true),up:z.number().int().min(1).max(1000000),down:z.number().int().min(1).max(1000000)}).strict().optional()}).strict();
function fromClashMux(smux:z.infer<typeof clashMuxSchema>|undefined) {return smux?{multiplex:{protocol:smux.protocol,padding:smux.padding,...(smux["max-connections"]?{max_connections:smux["max-connections"]}:{}),...(smux["brutal-opts"]?{brutal:{up_mbps:smux["brutal-opts"].up,down_mbps:smux["brutal-opts"].down}}:{})}}:{};}
const clashECH={smux:clashMuxSchema.optional(),"ech-opts":mihomoECHOptionsSchema.optional()};
const legacyClashNode = z
  .object({
    name: z.string(),
    type: z.enum(["ss", "trojan"]),
    plugin:z.string().max(64).optional(),"plugin-opts":z.record(z.string(),z.unknown()).optional(),
 ...clashECH,
    "reality-opts":z.object({"public-key":realityPublicKeySchema,"short-id":realityShortIDSchema.optional()}).strict().optional(),"client-fingerprint":realityFingerprintSchema.optional(),
    server: z.string(),
    port: z.number(),
    password: z.string(),
    udp: z.boolean().optional(),
    cipher: z.string().optional(),
    sni: z.string().optional(),
    alpn: z.array(z.string()).optional(),
    ...clashTransport,
    "skip-cert-verify": z.literal(false).optional(),
  })
  .strict();
const clashQUICBase = {name:z.string(),server:z.string(),port:z.number(),password:z.string(),sni:z.string().optional(),alpn:z.array(z.string()).optional(),udp:z.boolean().optional(),"skip-cert-verify":z.literal(false).optional()};
const clashHopping={ports:z.string().max(4096).optional(),"hop-interval":z.number().int().min(1).max(2147483647).optional()};
const clashMbps=z.union([z.number().positive(),z.string().regex(/^\d+(?:\.\d+)?(?: Mbps)?$/)]).transform(value=>Number(String(value).replace(" Mbps","")));
const clashNode=z.union([
 z.object({name:z.string(),type:z.literal("mieru"),server:z.string(),port:z.number().int().min(1).max(65535).optional(),username:mieruUsernameSchema,password:z.string().min(1).max(512),transport:z.enum(["TCP","UDP"]).default("TCP"),"port-range":mieruClientFields.port_range,multiplexing:mieruClientFields.multiplexing,"handshake-mode":mieruClientFields.handshake_mode,"traffic-pattern":mieruClientFields.traffic_pattern,udp:z.boolean().optional()}).strict().refine(value=>(value.port!==undefined)!==(value["port-range"]!==undefined)),
 z.object({...clashQUICBase,password:z.never().optional(),type:z.literal("hysteria"),...clashHopping,obfs:z.string().max(512).optional(),"auth-str":z.string(),up:clashMbps,down:clashMbps,protocol:z.literal("udp").optional()}).strict(),
 z.object({...clashQUICBase,type:z.literal("hysteria2"),...clashHopping,obfs:z.literal("salamander").optional(),"obfs-password":z.string().min(1).max(512).optional()}).strict().refine(p=>Boolean(p.obfs)===Boolean(p["obfs-password"])),
 z.object({...clashQUICBase,type:z.literal("tuic"),uuid:z.uuid(),"udp-relay-mode":z.enum(["native","quic"]).optional(),"congestion-controller":z.enum(["cubic","new_reno","bbr"]).optional()}).strict(),z.object({name:z.string(),type:z.literal("anytls"),server:z.string(),port:z.number(),password:z.string(),sni:z.string().optional(),alpn:z.array(z.string()).optional(),udp:z.boolean().optional(),"skip-cert-verify":z.boolean().optional()}).strict(),z.object({name:z.string(),type:z.literal("socks5"),server:z.string(),port:z.number(),username:z.string().default(""),password:z.string().default(""),tls:z.boolean().default(false),udp:z.boolean().default(true),"skip-cert-verify":z.literal(false).optional()}).strict(),z.object({name:z.string(),type:z.literal("http"),server:z.string(),port:z.number(),username:z.string().default(""),password:z.string().default(""),tls:z.boolean().default(false),sni:z.string().optional(),udp:z.literal(false).optional(),"skip-cert-verify":z.literal(false).optional()}).strict(),legacyClashNode,z.object({
 ...clashECH,name:z.string(),type:z.literal("vmess"),server:z.string(),port:z.number(),uuid:z.uuid(),
 alterId:z.literal(0),cipher:z.enum(["auto","aes-128-gcm","chacha20-poly1305"]),
 tls:z.boolean().default(false),servername:z.string().optional(),alpn:z.array(z.string()).optional(),
 ...clashTransport,udp:z.boolean().optional(),"skip-cert-verify":z.literal(false).optional(),
}).strict(),z.object({
 "reality-opts":z.object({"public-key":realityPublicKeySchema,"short-id":realityShortIDSchema.optional()}).strict().optional(),"client-fingerprint":realityFingerprintSchema.optional(),
 ...clashECH,name:z.string(),type:z.literal("vless"),encryption:z.string().optional(),server:z.string(),port:z.number(),uuid:z.uuid(),flow:z.enum(["","xtls-rprx-vision"]).default(""),
 tls:z.boolean().default(false),servername:z.string().optional(),alpn:z.array(z.string()).optional(),...clashTransport,udp:z.boolean().optional(),"skip-cert-verify":z.boolean().optional(),
}).strict().refine(p=>!p["reality-opts"] || p.tls)]);
function fromClash(raw: string, local: boolean) {
  const doc = parseDocument(raw, {
    schema: "core",
    uniqueKeys: true,
    prettyErrors: false,
  });
  if (doc.errors.length || doc.warnings.length) throw invalid();
  let count = 0;
  visit(doc, (_key, value, path) => {
    if (isAlias(value) || path.length > 64) throw invalid();
    if (++count > (local ? 150000 : 10000))
      throw local ? new SubscriptionParseError("source_paste_too_large") : invalid();
  });
  const root = doc.toJS({ maxAliasCount: 0 }) as unknown;
  if (
    !root ||
    typeof root !== "object" ||
    !("proxies" in root) ||
    !Array.isArray(root.proxies)
  )
    throw invalid();
  if (root.proxies.length < 1) throw invalid();
  if (root.proxies.length > 100) throw new SubscriptionParseError("source_node_limit");
  const nodes = root.proxies.map((raw) => {
    const parsed = clashNode.safeParse(raw);
    if (!parsed.success) throw unsupported();
    const p = parsed.data;
    if(p.type==="mieru")return node({name:p.name,protocol:"mieru",server:p.server,port:p.port??Number(p["port-range"]!.split("-")[0]),username:p.username,password:p.password,transport:p.transport.toLowerCase(),...(p["port-range"]?{port_range:p["port-range"]}:{}),...(p.multiplexing?{multiplexing:p.multiplexing}:{}),...(p["handshake-mode"]?{handshake_mode:p["handshake-mode"]}:{}),...(p["traffic-pattern"]?{traffic_pattern:p["traffic-pattern"]}:{}),udp:p.udp??true});
    if(p.type==="hysteria") return node({name:p.name,protocol:p.type,...(p.ports?{ports:p.ports}:{}),...(p["hop-interval"]!==undefined?{hop_interval:p["hop-interval"]}:{}),...(p.obfs?{obfs_enabled:true,obfs_password:p.obfs}:{}),server:p.server,port:p.port,password:p["auth-str"],sni:p.sni??p.server,alpn:p.alpn??["hysteria"],udp:p.udp??true,up_mbps:p.up,down_mbps:p.down});
    if(p.type==="hysteria2") return node({name:p.name,protocol:p.type,...(p.ports?{ports:p.ports}:{}),...(p["hop-interval"]!==undefined?{hop_interval:p["hop-interval"]}:{}),server:p.server,port:p.port,password:p.password,sni:p.sni??p.server,alpn:p.alpn??[],udp:p.udp??true,...(p.obfs?{obfs_enabled:true,obfs_password:p["obfs-password"]}:{})});
    if(p.type==="tuic") return node({name:p.name,protocol:p.type,server:p.server,port:p.port,password:p.password,uuid:p.uuid,sni:p.sni??p.server,alpn:p.alpn??["h3"],udp:p.udp??true,congestion_control:p["congestion-controller"]??"cubic",...(p["udp-relay-mode"]?{udp_relay_mode:p["udp-relay-mode"]}:{})});
    if(p.type==="anytls")return node({...(p["skip-cert-verify"] ? {skip_cert_verify:true} : {}),name:p.name,protocol:"anytls",server:p.server,port:p.port,password:p.password,sni:p.sni??p.server,alpn:p.alpn??[],udp:p.udp??true});
    if(p.type==="socks5")return node({name:p.name,protocol:"socks",server:p.server,port:p.port,username:p.username,password:p.password,tls:p.tls,udp:p.udp});
    if(p.type === "http") return node({name:p.name,protocol:"http",server:p.server,port:p.port,username:p.username,password:p.password,tls:p.tls,...(p.sni?{sni:p.sni}:{}),udp:false});
    if (p.type === "vless") {
      const reality = p["reality-opts"];
      return node({
        ...fromClashMux(p.smux),
        ...fromClashTransport(p),
        ...p["ech-opts"],
        name: p.name, protocol: "vless", server: p.server, port: p.port,
        password: p.uuid, flow: p.flow, alpn: p.alpn ?? [], udp: p.udp ?? true,
        ...(p.encryption && p.encryption !== "none" ? { encryption: p.encryption } : {}),
        ...(!p.tls ? { security: "none" } : {}),
        ...(reality ? {
          security: "reality",
          reality_public_key: reality["public-key"],
          ...(reality["short-id"] !== undefined ? { reality_short_id: reality["short-id"] } : {}),
        } : {}),
        ...(p.servername !== undefined || p.tls ? { sni: p.servername ?? p.server } : {}),
        ...(p["client-fingerprint"] ? { client_fingerprint: p["client-fingerprint"] } : {}),
        ...(p["skip-cert-verify"] ? { skip_cert_verify: true } : {}),
      });
    }
    if(p.type === "trojan")return node({...fromClashMux(p.smux),...fromClashTransport(p),...p["ech-opts"],name:p.name,protocol:"trojan",server:p.server,port:p.port,password:p.password,sni:p.sni??p.server,alpn:p.alpn??[],udp:p.udp??true,...(p["reality-opts"]?{security:"reality",reality_public_key:p["reality-opts"]["public-key"],...(p["reality-opts"]["short-id"]!==undefined?{reality_short_id:p["reality-opts"]["short-id"]}:{})}:{}),...(p["client-fingerprint"]?{client_fingerprint:p["client-fingerprint"]}:{})});
    if(p.type === "vmess") return node({...fromClashMux(p.smux),...fromClashTransport(p),...p["ech-opts"],name:p.name,protocol:"vmess",server:p.server,port:p.port,password:p.uuid,security:p.cipher,...(p.tls?{sni:p.servername??p.server}:{tls:false,...(p.servername!==undefined?{sni:p.servername}:{})}),alpn:p.alpn??[],udp:p.udp??true});
    const common = {
      ...fromClashMux(p.smux),...fromClashTransport(p),
 ...p["ech-opts"],
      name: p.name,
      server: p.server,
      port: p.port,
      password: p.password,
      udp: p.udp ?? true,
    };
    if (p.type === "ss") {
      if (
        p["reality-opts"] !== undefined || p.sni !== undefined ||
        p.alpn !== undefined ||
        p.network !== undefined || p["ws-opts"] !== undefined ||
        p["skip-cert-verify"] !== undefined
      )
        throw unsupported();
      let plugin;try{plugin=pluginFromClash(p.plugin,p["plugin-opts"],p["client-fingerprint"]);}catch{throw unsupported();}
      return node({ ...common, protocol: "ss", cipher: p.cipher,...(plugin??{}) });
    }
    if (p.cipher !== undefined || p.plugin !== undefined || p["plugin-opts"] !== undefined) throw unsupported();
    return node({
      ...common,
      protocol: "trojan",
      sni: p.sni ?? p.server,
      alpn: p.alpn ?? [],
    });
  });
  const upstream = importUpstreamMetadata(
    "proxy-groups" in root ? root["proxy-groups"] : undefined,
    "rules" in root ? root.rules : undefined,
    nodes,
    "proxy-providers" in root && !!root["proxy-providers"] && Object.keys(root["proxy-providers"]).length > 0,
  );
  return { nodes, ...upstream };
}
export function parseSubscription(
  text: string,
  inputFormat: SourceImportFormat = "auto",
) {
  return parseContent(text, inputFormat, false);
}

// Local files can include large rule lists that never enter the source request.
export function parsePastedSubscription(text: string) {
  return parseContent(text, "auto", true);
}

function parseContent(text: string, inputFormat: SourceImportFormat, local: boolean): {
  nodes: ManualNode[];
  format: "clash" | "uri" | "base64-uri";
  upstreamGroups?: ReadonlyMap<string, string[]>;
  upstreamRoutes?: ReadonlyMap<string, UpstreamRoute[]>;
} {
  try {
    const maxBytes = local ? 4 * 1024 * 1024 : 262144;
    if (text.length > maxBytes || new TextEncoder().encode(text).byteLength > maxBytes)
      throw new SubscriptionParseError(local ? "source_paste_too_large" : "source_response_too_large");
    let raw = text.replace(/^\uFEFF/, "").trim();
    if (!raw) throw invalid();
    sourceImportFormatSchema.parse(inputFormat);
    const looksURI = (value: string) =>
      /^(?:ss|trojan|vmess|vless|naive\+https|socks5?|https?|hysteria2?|hy2|tuic|anytls):\/\//.test(value);
    const looksBase64 = (value: string) =>
      !value.includes("://") && /^[A-Za-z0-9+/_=\s-]+$/.test(value);
    const mismatch = () => new SubscriptionParseError("source_format_mismatch");
    if (inputFormat === "clash") {
      if (looksURI(raw) || looksBase64(raw)) throw mismatch();
      return { ...fromClash(raw, local), format: "clash" };
    }
    if (inputFormat === "uri" && !looksURI(raw)) throw mismatch();
    if (inputFormat === "base64-uri") {
      if (!looksBase64(raw)) throw mismatch();
      raw = decode64(raw).trim();
      if (!looksURI(raw)) throw mismatch();
    }
    let format: "clash" | "uri" | "base64-uri" = "uri";
    if (inputFormat === "base64-uri") format = "base64-uri";
    else if (inputFormat === "auto" && looksBase64(raw)) {
      raw = decode64(raw).trim();
      format = "base64-uri";
    }
    if (looksURI(raw)) {
      const lines = raw
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith("#"));
      if (lines.length < 1) throw invalid();
      if (lines.length > 100) throw new SubscriptionParseError("source_node_limit");
      return { nodes: lines.map(fromURI), format };
    }
    return { ...fromClash(raw, local), format: "clash" };
  } catch (error) {
    if (error instanceof SubscriptionParseError) throw error;
    throw invalid();
  }
}
