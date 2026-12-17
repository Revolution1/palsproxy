import {
  clientDnsSchema,
  resolveClientDns,
  dnsAddresses,
  z,
  type RecipePlan,
} from "@palsproxy/contracts";
import { RenderError } from "./render-error.ts";

// Only these fixed, public artifacts can be requested, by the client itself.
export const gfw = {
  mihomo:
    "https://raw.githubusercontent.com/Loyalsoldier/clash-rules/release/gfw.txt",
  surge:
    "https://raw.githubusercontent.com/Loyalsoldier/surge-rules/release/gfw.txt",
  singBox:
    "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/sing/geo/geosite/gfw.srs",
};
export const cloudflareDoH = dnsAddresses.cloudflare;

export function clientDns(
  value: unknown,
  target: "clash-meta" | "sing-box" | "surge",
) {
  const parsed = clientDnsSchema.optional().safeParse(value);
  if (!parsed.success) throw new RenderError("invalid_recipe_settings");
  return resolveClientDns(parsed.data, target);
}

// Expand only admitted servers, after redaction for previews. Never put addresses
// back into the source draft, template, onPlan callback or other metadata.
export function profileRules(
  plan: RecipePlan,
  nodes: readonly { node: { server: string } }[],
) {
  if (!plan.rules.some((r) => r.type === "RULE-SET"))
    return { rules: plan.rules, remote: false };
  const rules: RecipePlan["rules"] = [];
  const seen = new Set<string>();
  for (const rule of plan.rules) {
    if (rule.type !== "RULE-SET") {
      rules.push(rule);
      continue;
    }
    // A second identical set cannot match after the first one.
    if (seen.has(rule.value)) continue;
    seen.add(rule.value);
    if (rule.value === "gfwlist") {
      rules.push(rule);
      continue;
    }
    for (const server of new Set(
      nodes.map((n) => n.node.server.toLowerCase()),
    )) {
      const policy = rule.policy;
      if (server.includes(":"))
        rules.push({ type: "IP-CIDR6", value: server + "/128", policy });
      else if (z.ipv4().safeParse(server).success)
        rules.push({ type: "IP-CIDR", value: server + "/32", policy });
      else rules.push({ type: "DOMAIN", value: server, policy });
    }
  }
  return { rules, remote: seen.has("gfwlist") };
}
