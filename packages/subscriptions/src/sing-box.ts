import {singDns,usesRemoteDns} from "./dns-profile.ts";
import { groupTestUrl, defaultGroupInterval } from "@palsproxy/contracts";
import { clientDns, gfw, profileRules } from "./profile-settings.ts";
import { exportNodeNames, type RenderOptions } from "./export-names.ts";
import { singBoxECH } from "./ech.ts";
import {singBoxPlugin} from "./shadowsocks-plugin.ts";
import {singBoxClientTLS} from "./reality.ts";
import {singBoxTransport as transport} from "./transport.ts";
import {
  recipeSettingsSchema,
  type ECHDNS,
  type ManualNode,
  type RecipePlan,
} from "@palsproxy/contracts";
import { prepareRoutedRecipe } from "./recipe-restrictions.ts";
import { builtinRecipe, recipeNodeRef } from "./recipe.ts";
import {
  redactRenderNodes,
  renderInputSchema,
  RenderError,
  type RenderNode,
} from "./render.ts";

/** Explicit projection against sing-box 1.14.4; never pass arbitrary source fields through. */
function outbound(node: ManualNode, tag: string) {
  const base = { tag, server: node.server, server_port: node.port, ...("multiplex" in node && node.multiplex ? {multiplex:{enabled:true,...node.multiplex,...(node.multiplex.brutal?{brutal:{enabled:true,...node.multiplex.brutal}}:{})}}:{}) };
  const network = node.udp ? {} : { network: "tcp" };
  const password = { password: node.password };
  switch (node.protocol) {
    case "naive":
      return {...base,type:"naive",...(node.udp?{udp_over_tcp:{enabled:true,version:2}}:{}),...(node.quic===undefined?{}:{quic:node.quic}),username:node.username,...password,tls:{enabled:true,server_name:node.sni}};
    case "mieru":
      throw new RenderError("sing_box_unsupported_protocol");
    case "ss":
      if(node.plugin?.type==="shadow-tls"||node.plugin?.type==="restls")throw new RenderError("sing_box_unsupported_transport");
      return {
        ...base,
        type: "shadowsocks",
        method: node.cipher,
        ...(node.plugin?singBoxPlugin(node.plugin,node.server):{}),
        ...password,
        ...network,
      };
    case "socks":
      // SOCKSOutboundOptions has no TLS container. Dropping TLS would expose credentials.
      if (node.tls) throw new RenderError("sing_box_unsupported_transport");
      return {
        ...base,
        type: "socks",
        version: "5",
        ...network,
        ...(node.username ? { username: node.username, ...password } : {}),
      };
    case "http":
      return {
        ...base,
        type: "http",
        ...(node.username ? { username: node.username, ...password } : {}),
        ...(node.tls
          ? { tls: { enabled: true, server_name: node.sni ?? node.server } }
          : {}),
      };
    case "anytls":
      // This outbound cannot express the source's UDP-disable flag in 1.14.4.
      if (!node.udp) throw new RenderError("sing_box_unsupported_transport");
      return {
        ...base,
        type: "anytls",
        ...password,
        tls: { ...tls(node), ...singBoxClientTLS(node) },
        idle_session_check_interval: node.idle_session_check_interval && node.idle_session_check_interval + "s",
        idle_session_timeout: node.idle_session_timeout && node.idle_session_timeout + "s",
        min_idle_session: node.min_idle_session,
        tcp_fast_open: node.tfo,
      };
    case "tuic":
      return {
        ...base,
        type: "tuic",
        ...password,
        ...network,
        uuid: node.uuid,
        congestion_control: node.congestion_control,
        ...(node.udp_relay_mode ? {udp_relay_mode: node.udp_relay_mode} : {}),
        tls: { ...tls(node), alpn: node.alpn.length ? node.alpn : ["h3"] },
      };
    case "hysteria":
      return {
        ...base,
        type: "hysteria",
        ...network,
        ...hopping(node),
        auth_str: node.password,
        up: `${Math.floor(node.up_mbps * 125000)} Bps`,
        down: `${Math.floor(node.down_mbps * 125000)} Bps`,
        ...(node.obfs_enabled ? { obfs: node.obfs_password } : {}),
        tls: {
          ...tls(node),
          alpn: node.alpn.length ? node.alpn : ["hysteria"],
        },
      };
    case "hysteria2":
      return {
        ...base,
        type: "hysteria2",
        ...network,
        ...password,
        ...hopping(node),
        ...(node.obfs_enabled
          ? { obfs: { type: "salamander", password: node.obfs_password } }
          : {}),
        tls: tls(node),
      };
    case "trojan":
      return {
        ...base,
        type: "trojan",
        ...network,
        ...password,
        tls: {...tls(node),...singBoxClientTLS(node)},
        ...transport(node),
      };
    case "vmess":
      return {
        ...base,
        type: "vmess",
        ...network,
        uuid: node.password,
        security: node.security,
        alter_id: 0,
        ...(node.tls===false?{}:{tls:tls(node)}),
        ...transport(node),
      };
    case "vless":
      if(node.encryption&&node.encryption!=="none")throw new RenderError("sing_box_unsupported_encryption");
      return {
        ...base,
        type: "vless",
        ...network,
        uuid: node.password,
        flow: node.flow,
        ...(node.security==="none"?{}:{tls: {
          ...tls(node),
          ...singBoxClientTLS(node),
        }}),
        ...transport(node),
      };
  }
}

function tls(node: {
  sni?: string;
  alpn: string[];
  skip_cert_verify?: boolean;
  ech_config_list?: string;
  ech_dns?: ECHDNS;
}) {
  return {
    enabled: true,
    server_name: node.sni,
    ...(node.skip_cert_verify ? { insecure: true } : {}),
    ...singBoxECH(node),
    ...(node.alpn.length ? { alpn: node.alpn } : {}),
  };
}

function hopping(
  node: Extract<ManualNode, { protocol: "hysteria" | "hysteria2" }>,
) {
  return {
    ...(node.ports
      ? {
          server_ports: node.ports
            .split(",")
            .map((range) =>
              range.includes("-")
                ? range.replace("-", ":")
                : `${range}:${range}`,
            ),
        }
      : {}),
    ...(node.hop_interval !== undefined
      ? { hop_interval: `${node.hop_interval}s` }
      : {}),
  };
}

/** Render the validated reference-only recipe IR. Authorization/admission belong to the caller. */
export function renderSingBox(
  input: readonly RenderNode[],
  recipe?: unknown,
  settings: unknown = {},
  output: RenderOptions = {},
) {
  const parsed = renderInputSchema.safeParse(input);
  if (!parsed.success)
    throw new RenderError(
      input.length ? "invalid_render_input" : "subscription_empty",
    );
  const { plan, nodes } = prepareRoutedRecipe(parsed.data,
    recipe === undefined ? builtinRecipe(parsed.data, parsed.data, undefined, undefined, "sing-box") : recipe);
  if (plan.groups.some(g => g.type === "load-balance"))
    throw new RenderError("sing_box_unsupported_load_balance");
  if (plan.rules.some(rule => rule.type === "GEOIP"))
    throw new RenderError("sing_box_unsupported_geoip");
  output.onPlan?.(plan);
  const options = recipeSettingsSchema.safeParse(settings);
  if (!options.success) throw new RenderError("invalid_recipe_settings");
  const groupTags = new Map(
    plan.groups.map((group) => [group.id, `G-${group.id} ${group.name}`]),
  );
  const nodeTags = exportNodeNames(nodes, output.appendNodeId, (name) => name, groupTags.values());
  const policyTag = (policy: RecipePlan["rules"][number]["policy"]) => {
    if (policy.kind === "node") return nodeTags.get(policy.ref)!;
    if (policy.kind === "group") return groupTags.get(policy.id)!;
    return policy.name;
  };
  const outbounds = nodes.map((node) =>
    outbound(node.node, nodeTags.get(recipeNodeRef(node))!),
  );
  const groups = plan.groups.map((group) => ({
    type: group.type === "url-test" ? "urltest" : "selector",
    ...(group.type === "url-test" && {
      url: group.url ?? groupTestUrl.options[0],
      interval: group.interval ? group.interval + "s" : defaultGroupInterval / 60 + "m",
      ...((group.interval ?? 0) > 1800 && { idle_timeout: group.interval + "s" }),
      ...(group.tolerance !== undefined && { tolerance: group.tolerance }),
    }),
    tag: groupTags.get(group.id)!,
    outbounds: group.members.map(policyTag),
  }));
  const profile = profileRules(plan, nodes);
  const dns = clientDns(output.dns, "sing-box");
  const profileDns=typeof dns==="object"?singDns(dns,groupTags):undefined;
  const rules = profile.rules.slice(0, -1).map((rule) => {
    const match =
      rule.type === "RULE-SET" ? { rule_set: [rule.value] } :
      rule.type === "DOMAIN"
        ? { domain: [rule.value] }
        : rule.type === "DOMAIN-SUFFIX"
          ? { domain_suffix: [rule.value] }
          : rule.type === "IP-CIDR" || rule.type === "IP-CIDR6"
            ? { ip_cidr: [rule.value] }
            : {};
    return rule.policy.kind === "builtin" && rule.policy.name === "REJECT"
      ? { ...match, action: "reject" }
      : { ...match, action: "route", outbound: policyTag(rule.policy) };
  });
  const final = policyTag(plan.rules.at(-1)!.policy);
  // A selector or final policy can reference REJECT, which needs a real blocking outbound.
  const needsBlock =
    final === "REJECT" ||
    groups.some((group) => group.outbounds.includes("REJECT"));
  const level = options.data["log-level"] ?? "warning";
  const config = {
    log:
      level === "silent"
        ? { disabled: true }
        : { level: level === "warning" ? "warn" : level },
    inbounds: [
      {
        type: "mixed",
        tag: "mixed-in",
        listen: options.data["allow-lan"] ? "0.0.0.0" : "127.0.0.1",
        listen_port: options.data["mixed-port"] ?? 7890,
      },
    ],
    outbounds: [
      ...groups,
      ...outbounds,
      { type: "direct", tag: "DIRECT" },
      ...(needsBlock ? [{ type: "block", tag: "REJECT" }] : []),
    ],
    ...(profileDns ? {dns:profileDns.dns} : dns && { dns: { servers: [{
      tag: "resolver",
      ...(dns === "system" ? { type: "local" } :
          dns === "cloudflare-doh" ? { type: "https", server: "1.1.1.1", path: "/dns-query", tls: { enabled: true, server_name: "cloudflare-dns.com" } } :
          { type: "udp", server: dns }),
    }], final: "resolver" } }),
    route: {
      ...(dns && { default_domain_resolver: profileDns?.resolver??"resolver" }),
      ...((profile.remote || usesRemoteDns(dns)) && { rule_set: [{ tag: "gfwlist", type: "remote", format: "binary", url: gfw.singBox, update_interval: "24h" }] }),
      rules, final,
    },
  };
  const text = JSON.stringify(config, null, 2) + "\n";
  if (new TextEncoder().encode(text).byteLength > 1024 * 1024)
    throw new RenderError("render_too_large");
  return text;
}

export function renderRedactedSingBox(
  input: readonly RenderNode[],
  recipe?: unknown,
  settings: unknown = {},
  output: RenderOptions = {},
) {
  return renderSingBox(redactRenderNodes(input), recipe, settings, output);
}
