import {surgeDns} from "./dns-profile.ts";
import { groupTestUrl, defaultGroupInterval, groupCompatibility } from "@palsproxy/contracts";
import { clientDns, cloudflareDoH, gfw, profileRules } from "./profile-settings.ts";
import { exportNodeNames, type RenderOptions, lineLabel } from "./export-names.ts";
import {
  recipeSettingsSchema,
  type ManualNode,
  type RecipePlan,
} from "@palsproxy/contracts";
import { prepareRoutedRecipe } from "./recipe-restrictions.ts";
import { incompatibleNodeOption } from "./transport.ts";
import { recipeNodeRef } from "./recipe.ts";
import {
  redactRenderNodes,
  renderInputSchema,
  RenderError,
  type RenderNode,
} from "./render.ts";

/** Surge's comma-separated arguments support quoted values. No undocumented escape syntax. */
function value(text: string): string {
  if (/[\u0000-\u001f\u007f\u0085\u2028\u2029"\\]/.test(text))
    throw new RenderError("surge_unsupported_value");
  return !text || /[,\s#;=]/.test(text) ? `"${text}"` : text;
}
// Omit uTLS fingerprint names so Surge uses its own default ClientHello.
function tls(node: { sni?: string; alpn?: string[]; skip_cert_verify?: boolean }) {
  if (node.sni?.toLowerCase() === "off")
    throw new RenderError("surge_unsupported_value");
  return [
    `skip-cert-verify=${node.skip_cert_verify ?? false}`,
    ...(node.sni ? [`sni=${value(node.sni)}`] : []),
    ...(node.alpn?.length ? [`alpn=${value(node.alpn.join(","))}`] : []),
  ];
}
type VlessNode = Extract<ManualNode, { protocol: "vless" }>;

function vlessTransport(node: VlessNode): string[] {
  switch (node.network) {
    case "ws":
    case "httpupgrade": {
      const upgrade = node.network === "httpupgrade";
      const host = upgrade ? node.httpupgrade_host : node.ws_host;
      const path = upgrade ? node.httpupgrade_path : node.ws_path;
      return [
        "ws=true",
        ...(upgrade ? ["ws-http-upgrade=true"] : []),
        "ws-path=" + value(path ?? "/"),
        ...(host ? ["ws-headers=" + value("Host:" + host)] : []),
      ];
    }
    case "grpc":
      return ["grpc=true", "grpc-service-name=" + value(node.grpc_service_name ?? "GunService")];
    case "xhttp": {
      const extra = node.xhttp_extra;
      const xmux = extra?.xmux;
      const headers = Object.entries(extra?.headers ?? {}).map(([key, val]) => key + ":" + val);
      const fields = {
        path: node.xhttp_path ?? "/",
        host: node.xhttp_host || undefined,
        mode: node.xhttp_mode,
        headers: headers.length ? headers.join("|") : undefined,
        "padding-bytes": extra?.xPaddingBytes,
        "padding-obfs": extra?.xPaddingObfsMode,
        "padding-key": extra?.xPaddingKey,
        "padding-header": extra?.xPaddingHeader,
        "padding-placement": extra?.xPaddingPlacement,
        "padding-method": extra?.xPaddingMethod,
        "uplink-method": extra?.uplinkHTTPMethod,
        "session-placement": extra?.sessionPlacement,
        "session-key": extra?.sessionKey,
        "seq-placement": extra?.seqPlacement,
        "seq-key": extra?.seqKey,
        "uplink-data-placement": extra?.uplinkDataPlacement,
        "uplink-data-key": extra?.uplinkDataKey,
        "uplink-chunk-size": extra?.uplinkChunkSize,
        "no-grpc-header": extra?.noGRPCHeader,
        "max-each-post-bytes": extra?.scMaxEachPostBytes,
        "min-posts-interval": extra?.scMinPostsIntervalMs,
        "xmux-max-concurrency": xmux?.maxConcurrency,
        "xmux-max-connections": xmux?.maxConnections,
        "xmux-max-reuse-times": xmux?.cMaxReuseTimes,
        "xmux-max-request-times": xmux?.hMaxRequestTimes,
        "xmux-max-reusable-secs": xmux?.hMaxReusableSecs,
        "xmux-keep-alive": xmux?.hKeepAlivePeriod,
      };
      const params = ["xhttp=true"];
      for (const [key, field] of Object.entries(fields))
        if (field !== undefined) params.push("xhttp-" + key + "=" + value(String(field)));
      return params;
    }
    case "tcp":
    case undefined:
      return [];
    default:
      throw new RenderError("surge_unsupported_transport");
  }
}

function vlessSecurity(node: VlessNode): string[] {
  if (node.security === "none") return ["tls=false"];
  if (node.security !== "reality") return ["tls=true", ...tls(node)];
  // The public key enables REALITY. Its handshake authenticates the peer.
  if (!node.reality_public_key || !node.sni) throw new RenderError("surge_unsupported_value");
  return [
    "reality-public-key=" + value(node.reality_public_key),
    ...(node.reality_short_id ? ["reality-short-id=" + value(node.reality_short_id)] : []),
    "sni=" + value(node.sni),
    ...(node.alpn.length ? ["alpn=" + value(node.alpn.join(","))] : []),
  ];
}

function proxy(node: ManualNode): string {
  if ("multiplex" in node && node.multiplex) throw new RenderError("surge_unsupported_transport");
  if (
    incompatibleNodeOption("surge", node) ||
    (node.protocol !== "vless" && "security" in node && node.security === "reality")
  )
    throw new RenderError("surge_unsupported_transport");
  const address = [value(node.server), String(node.port)];
  const password = `password=${value(node.password)}`;
  const udp = `udp-relay=${node.udp}`;
  switch (node.protocol) {
    case "ss":
      if(node.plugin && node.plugin.type !== "obfs")throw new RenderError("surge_unsupported_transport");
      if (node.cipher === "2022-blake3-chacha20-poly1305" || node.cipher.startsWith("2022-") && node.password.split(":").length > 2)
        throw new RenderError("surge_unsupported_cipher");
      return [
        "ss",
        ...address,
        `encrypt-method=${node.cipher}`,
        ...(node.plugin?.type === "obfs"?[`obfs=${node.plugin.mode}`,`obfs-host=${value(node.plugin.host??"www.bing.com")}`]:[]),
        password,
        "tfo=true",
        udp,
      ].join(", ");
    case "http":
    case "socks":
      return [
        node.protocol === "http"
          ? node.tls
            ? "https"
            : "http"
          : node.tls
            ? "socks5-tls"
            : "socks5",
        ...address,
        ...(node.username ? [value(node.username), value(node.password)] : []),
        ...(node.tls
          ? tls(node.protocol === "http" ? node : { sni: node.server })
          : []),
        ...(node.protocol === "socks" ? [udp] : []),
      ].join(", ");
    case "vless":
      return [
        "vless", ...address, "username=" + value(node.password),
        ...vlessTransport(node),
        ...(node.flow ? ["flow=" + value(node.flow)] : []),
        ...(node.encryption && node.encryption !== "none" ? ["encryption=" + value(node.encryption)] : []),
        ...vlessSecurity(node),
      ].join(", ");
    case "vmess": {
      if (!node.udp || (node.network && !["tcp", "ws"].includes(node.network)))
        throw new RenderError("surge_unsupported_transport");
      if (node.ws_host?.includes("|"))
        throw new RenderError("surge_unsupported_value");
      return [
        "vmess",
        ...address,
        `username=${value(node.password)}`,
        "vmess-aead=true",
        "tfo=true",
        ...(node.security === "auto"
          ? []
          : [
              `encrypt-method=${node.security === "chacha20-poly1305" ? "chacha20-ietf-poly1305" : node.security}`,
            ]),
        `tls=${node.tls !== false}`,
        ...(node.tls !== false ? tls(node) : []),
        ...(node.network === "ws"
          ? [
              "ws=true",
              `ws-path=${value(node.ws_path ?? "/")}`,
              ...(node.ws_host
                ? [`ws-headers=${value("Host:" + node.ws_host)}`]
                : []),
            ]
          : []),
      ].join(", ");
    }
    case "trojan":
      if (!node.udp || (node.network && node.network !== "tcp"))
        throw new RenderError("surge_unsupported_transport");
      return ["trojan", ...address, password, "tfo=true", ...tls(node)].join(
        ", ",
      );
    case "anytls":
      if (!node.udp) throw new RenderError("surge_unsupported_transport");
      // Leave session pooling to Surge. The idle settings are client-side tuning only.
      return ["anytls", ...address, password, ...(node.tfo === undefined ? [] : [`tfo=${node.tfo}`]), ...tls(node)].join(", ");
    case "hysteria2":
      if (
        !node.udp ||
        node.ports ||
        node.hop_interval !== undefined ||
        node.obfs_enabled
      )
        throw new RenderError("surge_unsupported_transport");
      return ["hysteria2", ...address, password, ...tls(node)].join(", ");
    default:
      throw new RenderError("surge_unsupported_protocol");
  }
}

/** Authorization and cross-link source admission happen before rendering, exactly as other targets. */
export function renderSurge(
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
  const { plan, nodes } = prepareRoutedRecipe(parsed.data, recipe);
  output.onPlan?.(plan);
  const options = recipeSettingsSchema.safeParse(settings);
  if (!options.success) throw new RenderError("invalid_recipe_settings");
  const groupNames = new Map(
    plan.groups.map((g) => [g.id, `G-${g.id} ${lineLabel(g.name)}`]),
  );
  const nodeNames = exportNodeNames(nodes, output.appendNodeId, lineLabel, groupNames.values());
  const policy = (p: RecipePlan["rules"][number]["policy"]) =>
    p.kind === "node"
      ? nodeNames.get(p.ref)!
      : p.kind === "group"
        ? groupNames.get(p.id)!
        : p.name;
  const port = options.data["mixed-port"] ?? 7890;
  // Surge uses separate HTTP/SOCKS listeners rather than a mixed listener.
  if (
    port === 65535 ||
    options.data["log-level"] === "silent" ||
    options.data["log-level"] === "error"
  )
    throw new RenderError("surge_unsupported_settings");
  const issue = groupCompatibility("surge", plan.groups);
  if (issue) throw new RenderError(issue);
  const timed = plan.groups.find(g => g.type !== "select");
  const testUrl = timed?.url ?? groupTestUrl.options[0];
  const dns = clientDns(output.dns, "surge");
  const profileDns=typeof dns==="object"?surgeDns(dns,groupNames):undefined;
  const general = [
    ...(timed ? ["proxy-test-url = " + testUrl, "internet-test-url = " + testUrl] : []),
    ...(profileDns?profileDns.general:dns === "cloudflare-doh" ? ["encrypted-dns-server = " + cloudflareDoH] : dns ? ["dns-server = " + dns] : []),
    `http-listen = ${options.data["allow-lan"] ? "0.0.0.0" : "127.0.0.1"}:${port}`,
    `socks5-listen = ${options.data["allow-lan"] ? "0.0.0.0" : "127.0.0.1"}:${port + 1}`,
    `loglevel = ${options.data["log-level"] === "debug" ? "verbose" : (options.data["log-level"] ?? "warning")}`,
  ];
  const text = [
    "[General]",
    ...general,
    ...(profileDns?.hosts??[]),
    "",
    "[Proxy]",
    ...nodes.map(
      (n) => `${nodeNames.get(recipeNodeRef(n))} = ${proxy(n.node)}`,
    ),
    "",
    "[Proxy Group]",
    ...plan.groups.map(g => [
      `${groupNames.get(g.id)} = ${g.type}`,
      ...g.members.map(policy),
      ...(g.type === "select" ? [] : ["interval=" + (g.interval ?? defaultGroupInterval)]),
      ...(g.tolerance !== undefined ? ["tolerance=" + g.tolerance] : []),
      ...(g.type === "load-balance" ? ["persistent=true"] : []),
    ].join(", ")),
    "",
    "[Rule]",
    ...profileRules(plan, nodes).rules.map((r) =>
      r.type === "RULE-SET" ? `DOMAIN-SET,${gfw.surge},${policy(r.policy)},update-interval=86400` :
      r.type === "MATCH"
        ? `FINAL,${policy(r.policy)}`
        : `${r.type},${r.value},${policy(r.policy)}${r.type === "IP-CIDR" || r.type === "IP-CIDR6" ? ",no-resolve" : ""}`,
    ),
    "",
  ].join("\n");
  if (new TextEncoder().encode(text).byteLength > 1024 * 1024)
    throw new RenderError("render_too_large");
  return text;
}
export function renderRedactedSurge(
  input: readonly RenderNode[],
  recipe?: unknown,
  settings?: unknown,
  output: RenderOptions = {},
) {
  // Validate the original before redaction, which intentionally removes endpoint/credential details.
  renderSurge(input, recipe, settings, { dns: output.dns, appendNodeId: output.appendNodeId });
  return renderSurge(redactRenderNodes(input), recipe, settings, output);
}
