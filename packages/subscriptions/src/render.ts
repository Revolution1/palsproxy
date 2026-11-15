import {mihomoPlugin,redactPlugin} from "./shadowsocks-plugin.ts";
import {createECHConfigList} from "@palsproxy/contracts";
import {parseVlessDotConfig,renderVlessDotConfig} from "@palsproxy/contracts";
import {mihomoReality,redactedReality} from "./reality.ts";
import {mihomoTransport} from "./transport.ts";
import {sourceAliasSchema,shadowsocksKeySize} from "@palsproxy/contracts";
import { recipeSettingsSchema } from "@palsproxy/contracts";
import { builtinRecipe, prepareRecipe, recipeNodeRef } from "./recipe.ts";
import { z, manualNodeSchema } from "@palsproxy/contracts";
import { stringify } from "yaml";
export const renderInputSchema = z
  .array(
    z
      .object({
        source_id: z.uuid(),
        source_alias: sourceAliasSchema.optional(),
        node_id: z.uuid(),
        node: manualNodeSchema,
      })
      .strict(),
  )
  .min(1)
  .max(1000);
export type RenderNode = z.infer<typeof renderInputSchema>[number];
export {RenderError} from "./render-error.ts";
import {RenderError} from "./render-error.ts";
/** Trusted output only. Caller must authorize and reserve every source before returning these bytes. */
export function renderMihomo(
  input: readonly RenderNode[],
  recipe?: unknown,
  settings: unknown = {},
) {
  const parsed = renderInputSchema.safeParse(input);
  if (!parsed.success)
    throw new RenderError(
      input.length === 0 ? "subscription_empty" : "invalid_render_input",
    );
  const prepared =
    recipe === undefined ? undefined : prepareRecipe(parsed.data, recipe);
  const selected = prepared?.nodes ?? parsed.data;
  const seen = new Set<string>();
  const nodes = selected.map(({ source_id, node_id, node }) => {
    const ref = (source_id + node_id).replaceAll("-", "").toLowerCase();
    if (seen.has(ref)) throw new RenderError("duplicate_node_reference");
    seen.add(ref);
    // Full opaque IDs make names independent of ordering, collisions and source pruning.
    // Always prefix: a user cannot accidentally select a built-in policy by naming a node DIRECT.
    const encoded = btoa(
      String.fromCharCode(...ref.match(/../g)!.map((h) => parseInt(h, 16))),
    )
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
    const name =
      "N-" +
      encoded +
      " " +
      Array.from(node.name.replace(/[,\u0000-\u001f\u007f]/g, " "))
        .slice(0, 15)
        .join("");
    if (node.protocol === "naive") throw new RenderError("mihomo_unsupported_protocol");
    const transport=mihomoTransport(node);
    const base = {
      ...transport,
      ...("multiplex" in node && node.multiplex ? {smux:{enabled:true,protocol:node.multiplex.protocol,padding:node.multiplex.padding,...(node.multiplex.max_connections?{"max-connections":node.multiplex.max_connections}:{}),...(node.multiplex.brutal?{"brutal-opts":{enabled:true,up:node.multiplex.brutal.up_mbps,down:node.multiplex.brutal.down_mbps}}:{})}}:{}),
 ...("ech_config_list" in node && node.ech_config_list?{"ech-opts":{enable:true,config:node.ech_config_list}}:{}),
      name,
      type: node.protocol,
      server: node.server,
      port: node.port,
      password: node.password,
      udp: node.udp,
    };
    const hopping=(node.protocol==="hysteria"||node.protocol==="hysteria2")?{...(node.ports?{ports:node.ports}:{}),...(node.hop_interval!==undefined?{"hop-interval":node.hop_interval}:{})}:{};
    if(node.protocol === "ss" && node.plugin)return {...base,cipher:node.cipher,...mihomoPlugin(node.plugin,node.server,node.plugin_password)};
    if(node.protocol === "mieru") {
 const {port,...connection}=base;
 return {...connection,...(node.port_range?{"port-range":node.port_range}:{port}),username:node.username,transport:node.transport.toUpperCase(),...(node.multiplexing?{multiplexing:node.multiplexing}:{}),...(node.handshake_mode?{"handshake-mode":node.handshake_mode}:{}),...(node.traffic_pattern?{"traffic-pattern":node.traffic_pattern}:{})};
 }
    if(node.protocol === "hysteria") {
      const {password,...connection}=base;
      return {...connection,...hopping,...(node.obfs_enabled?{obfs:node.obfs_password}:{}),"auth-str":password,up:node.up_mbps+" Mbps",down:node.down_mbps+" Mbps",sni:node.sni,alpn:node.alpn.length?node.alpn:["hysteria"],"skip-cert-verify":false};
    }
    if(node.protocol === "hysteria2")return {...base,...hopping,sni:node.sni,alpn:node.alpn,"skip-cert-verify":false,...(node.obfs_enabled?{obfs:"salamander","obfs-password":node.obfs_password}:{})};
    if(node.protocol === "tuic")return {...base,uuid:node.uuid,sni:node.sni,alpn:node.alpn.length?node.alpn:["h3"],"congestion-controller":node.congestion_control,...(node.udp_relay_mode?{"udp-relay-mode":node.udp_relay_mode}:{}),"skip-cert-verify":false};
    if(node.protocol === "anytls")return {...base,sni:node.sni,alpn:node.alpn,"skip-cert-verify":false};
    if(node.protocol === "socks") {const {password,...connection}=base;return {...connection,type:"socks5",...(node.username?{username:node.username,password}:{}),tls:node.tls,"skip-cert-verify":false};}
    if(node.protocol === "http") {const {password,...connection}=base;return {...connection,...(node.username?{username:node.username,password}:{}),tls:node.tls,...(node.tls?{sni:node.sni??node.server,"skip-cert-verify":false}:{})};}
    if(node.protocol === "vless") {
      const {password,...publicBase}=base;
      return {...publicBase,uuid:password,flow:node.flow,...(node.encryption&&node.encryption!=="none"?{encryption:node.encryption}:{}),...mihomoReality(node),tls:node.security!=="none",...(node.security!=="none"?{servername:node.sni,alpn:node.alpn,"skip-cert-verify":false}:{})};
    }
    if(node.protocol === "vmess") {
      const {password,...publicBase}=base;
      return {...publicBase,uuid:password,alterId:0,cipher:node.security,tls:node.tls!==false,...(node.tls!==false?{servername:node.sni,alpn:node.alpn,"skip-cert-verify":false}:{})};
    }
    return node.protocol === "ss"
      ? { ...base, cipher: node.cipher }
      : { ...base, ...mihomoReality(node), sni: node.sni, alpn: node.alpn, "skip-cert-verify": false };
  });
  const options = recipeSettingsSchema.safeParse(settings);
  if (!options.success) throw new RenderError("invalid_recipe_settings");
  const defaultGroup = builtinRecipe(selected).groups[0];
  const config = {
    "mixed-port": 7890,
    "allow-lan": false,
    mode: "rule",
    "log-level": "warning",
    ...options.data,
    proxies: nodes,
    "proxy-groups": [
      {
        name: defaultGroup.name,
        type: defaultGroup.type,
        proxies: nodes.map((n) => n.name),
      },
    ],
    rules: ["MATCH," + defaultGroup.name],
  };
  if (prepared) {
    const nodeNames = new Map(
      selected.map((node, index) => [recipeNodeRef(node), nodes[index].name]),
    );
    const groupNames = new Map(
      prepared.plan.groups.map((group) => [
        group.id,
        "G-" + group.id + " " + group.name,
      ]),
    );
    const policyName = (
      policy: (typeof prepared.plan.rules)[number]["policy"],
    ) =>
      policy.kind === "builtin"
        ? policy.name
        : policy.kind === "node"
          ? nodeNames.get(policy.ref)!
          : groupNames.get(policy.id)!;
    config["proxy-groups"] = prepared.plan.groups.map((group) => ({
      name: groupNames.get(group.id)!,
      type: group.type,
      proxies: group.members.map(policyName),
    }));
    config.rules = prepared.plan.rules.map((rule) =>
      rule.type === "MATCH"
        ? "MATCH," + policyName(rule.policy)
        : rule.type + "," + rule.value + "," + policyName(rule.policy),
    );
  }
  const text = stringify(config, {
    aliasDuplicateObjects: false,
    lineWidth: 0,
  });
  if (new TextEncoder().encode(text).byteLength > 1024 * 1024)
    throw new RenderError("render_too_large");
  return text;
}

/** Non-connectable projection: secrets never enter the YAML serializer. */
const redactedECH=(node:{ech_config_list?:string})=>node.ech_config_list?{ech_config_list:createECHConfigList("redacted.invalid",new Uint8Array([9,...new Array(31).fill(0)]))}:{};
export function redactRenderNodes(input: readonly RenderNode[]): RenderNode[] {
  const parsed = renderInputSchema.safeParse(input);
  if (!parsed.success) throw new RenderError("invalid_render_input");
  return parsed.data.map(({source_id,node_id,node}) => ({
    source_id,node_id,
    node: node.protocol === "naive" ? {...node,server:"redacted.invalid",port:1,sni:"redacted.invalid",username:"REDACTED",password:"REDACTED"} : node.protocol === "mieru" ? {...node,traffic_pattern:undefined,server:"redacted.invalid",port:1,username:"REDACTED",password:"REDACTED",...(node.port_range?{port_range:"1-2"}:{})} : node.protocol === "hysteria" ? {...node,server:"redacted.invalid",port:1,password:"REDACTED",sni:"redacted.invalid",...(node.ports?{ports:"1-2"}:{}),...(node.obfs_enabled?{obfs_password:"REDACTED"}:{})} : node.protocol === "hysteria2" ? {...node,server:"redacted.invalid",port:1,password:"REDACTED",sni:"redacted.invalid",...(node.ports?{ports:"1-2"}:{}),...(node.obfs_enabled?{obfs_password:"REDACTED"}:{})} : node.protocol === "tuic" ? {...node,server:"redacted.invalid",port:1,password:"REDACTED",uuid:"00000000-0000-4000-8000-000000000000",sni:"redacted.invalid"} : node.protocol === "ss" ? {
      name:node.name,protocol:"ss",server:"redacted.invalid",port:1,password:shadowsocksKeySize(node.cipher)?btoa("0".repeat(shadowsocksKeySize(node.cipher))):"REDACTED",udp:node.udp,cipher:node.cipher,...(node.plugin?{plugin:redactPlugin(node.plugin)}:{}),...((node.plugin?.type==="shadow-tls"||node.plugin?.type==="restls")?{plugin_password:"REDACTED"}:{}),
    } : node.protocol === "anytls" ? {name:node.name,protocol:"anytls",server:"redacted.invalid",port:1,password:"REDACTED",sni:"redacted.invalid",alpn:node.alpn,udp:node.udp} : node.protocol === "socks" ? {name:node.name,protocol:"socks",server:"redacted.invalid",port:1,password:node.username?"REDACTED":"",username:node.username?"REDACTED":"",tls:node.tls,udp:node.udp} : node.protocol === "http" ? {name:node.name,protocol:"http",server:"redacted.invalid",port:1,password:node.username?"REDACTED":"",username:node.username?"REDACTED":"",tls:node.tls,udp:false,...(node.tls?{sni:"redacted.invalid"}:{})} : node.protocol === "vless" ? {
 multiplex:node.multiplex,...redactedECH(node),...(node.encryption&&node.encryption!=="none"?{encryption:redactedVlessEncryption(node.encryption)}:{}),...(node.security==="none"?{security:"none" as const}:{}),...redactedReality(node) ,network:node.network,...(node.network==="h2"?{h2_path:"/",h2_host:"redacted.invalid"}:{}),...(node.network==="xhttp"?{xhttp_path:"/",xhttp_host:"redacted.invalid",xhttp_mode:node.xhttp_mode}:{}),...(node.network==="httpupgrade"?{httpupgrade_path:"/",httpupgrade_host:"redacted.invalid"}:{}),...(node.network==="grpc"?{grpc_service_name:"redacted"}:{}),...(node.network==="ws"?{ws_path:"/",ws_host:"redacted.invalid"}:{}),name:node.name,protocol:"vless",server:"redacted.invalid",port:1,password:"00000000-0000-4000-8000-000000000000",udp:node.udp,flow:node.flow,...(node.security!=="none"?{sni:"redacted.invalid"}:{}),alpn:node.alpn,
 } : node.protocol === "vmess" ? {
 multiplex:node.multiplex,...redactedECH(node),network:node.network,...(node.network==="h2"?{h2_path:"/",h2_host:"redacted.invalid"}:{}),...(node.network==="xhttp"?{xhttp_path:"/",xhttp_host:"redacted.invalid",xhttp_mode:node.xhttp_mode}:{}),...(node.network==="httpupgrade"?{httpupgrade_path:"/",httpupgrade_host:"redacted.invalid"}:{}),...(node.network==="grpc"?{grpc_service_name:"redacted"}:{}),...(node.network==="ws"?{ws_path:"/",ws_host:"redacted.invalid"}:{}),name:node.name,protocol:"vmess",server:"redacted.invalid",port:1,password:"00000000-0000-4000-8000-000000000000",udp:node.udp,security:node.security,...(node.tls===false?{tls:false}:{sni:"redacted.invalid"}),alpn:node.alpn,
 } : {
      multiplex:node.multiplex,...redactedECH(node),network:node.network,...(node.network==="h2"?{h2_path:"/",h2_host:"redacted.invalid"}:{}),...(node.network==="xhttp"?{xhttp_path:"/",xhttp_host:"redacted.invalid",xhttp_mode:node.xhttp_mode}:{}),...(node.network==="httpupgrade"?{httpupgrade_path:"/",httpupgrade_host:"redacted.invalid"}:{}),...(node.network==="grpc"?{grpc_service_name:"redacted"}:{}),...(node.network==="ws"?{ws_path:"/",ws_host:"redacted.invalid"}:{}),...redactedReality(node),name:node.name,protocol:"trojan",server:"redacted.invalid",port:1,password:"REDACTED",udp:node.udp,sni:"redacted.invalid",alpn:node.alpn,
    },
  }));
}

export function renderRedactedMihomo(input: readonly RenderNode[], recipe?: unknown, settings: unknown = {}) {
  return renderMihomo(redactRenderNodes(input),recipe,settings);
}

function redactedVlessEncryption(value:string):string {const c=parseVlessDotConfig(value);if(!c)throw new RenderError("invalid_nodes");return renderVlessDotConfig({...c,keys:c.keys.map(key=>new Uint8Array(key.length))});}
