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
  renderNodeId,
  RenderError,
  type RenderNode,
} from "./render.ts";

/** Surge's comma-separated arguments support quoted values. No undocumented escape syntax. */
function value(text: string): string {
  if (/[\u0000-\u001f\u007f\u0085\u2028\u2029"\\]/.test(text))
    throw new RenderError("surge_unsupported_value");
  return !text || /[,\s#;=]/.test(text) ? `"${text}"` : text;
}
function label(text: string) {
  return text.replace(/[,=\[\]#;"\\\u0000-\u001f\u007f\u0085\u2028\u2029]/g, " ").trim();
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
/** Same protocol scope as Xboard's Surge adapter; incompatible settings fail explicitly. */
function proxy(node: ManualNode): string {
  if ("multiplex" in node && node.multiplex) throw new RenderError("surge_unsupported_transport");
  if (
    incompatibleNodeOption("surge", node) ||
    ("security" in node && node.security === "reality")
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
  onPlan?: (plan: RecipePlan) => void,
) {
  const parsed = renderInputSchema.safeParse(input);
  if (!parsed.success)
    throw new RenderError(
      input.length ? "invalid_render_input" : "subscription_empty",
    );
  const { plan, nodes } = prepareRoutedRecipe(parsed.data, recipe);
  onPlan?.(plan);
  const options = recipeSettingsSchema.safeParse(settings);
  if (!options.success) throw new RenderError("invalid_recipe_settings");
  const nodeNames = new Map(
    nodes.map((n) => [
      recipeNodeRef(n),
      `N- ${label(n.node.name)} ${renderNodeId(n)}`,
    ]),
  );
  const groupNames = new Map(
    plan.groups.map((g) => [g.id, `G-${g.id} ${label(g.name)}`]),
  );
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
  const general = [
    `http-listen = ${options.data["allow-lan"] ? "0.0.0.0" : "127.0.0.1"}:${port}`,
    `socks5-listen = ${options.data["allow-lan"] ? "0.0.0.0" : "127.0.0.1"}:${port + 1}`,
    `loglevel = ${options.data["log-level"] === "debug" ? "verbose" : (options.data["log-level"] ?? "warning")}`,
  ];
  const text = [
    "[General]",
    ...general,
    "",
    "[Proxy]",
    ...nodes.map(
      (n) => `${nodeNames.get(recipeNodeRef(n))} = ${proxy(n.node)}`,
    ),
    "",
    "[Proxy Group]",
    ...plan.groups.map(
      (g) =>
        `${groupNames.get(g.id)} = ${g.type}, ${g.members.map(policy).join(", ")}${g.type === "select" ? "" : ", url=https://www.gstatic.com/generate_204, interval=600"}`,
    ),
    "",
    "[Rule]",
    ...plan.rules.map((r) =>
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
  onPlan?: (plan: RecipePlan) => void,
) {
  // Validate the original before redaction, which intentionally removes endpoint/credential details.
  renderSurge(input, recipe, settings);
  return renderSurge(redactRenderNodes(input), recipe, settings, onPlan);
}
