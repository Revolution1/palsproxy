import {
  dnsProfileSchema,
  dnsAddresses,
  lanDomains,
  recommendedDns,
  dnsPattern,
  type ClientDns,
  type DnsProfile,
  type DnsRule,
  type DnsServer,
} from "@palsproxy/contracts";
import type { Rule } from "./local-routing.ts";
import { resolvers } from "./profile-presets.ts";

export const dnsPresets = ["split", "real", "private", "global"] as const;
export { dnsAddresses, lanDomains };
export const dnsChoices = [
  "recommended",
  ...dnsPresets,
  ...Object.keys(resolvers).filter((k) => k !== "recommended"),
];
export function dnsPreset(key: string): ClientDns | undefined {
  if (Object.hasOwn(resolvers, key))
    return resolvers[key as keyof typeof resolvers];
  if (key === "global" || key === "private")
    return {
      mode: "redir-host",
      servers: {
        main: {
          nameservers:
            key === "global"
              ? ["1.1.1.1", "8.8.8.8"]
              : [dnsAddresses.cloudflare],
        },
      },
      default: "main",
      rules: [],
    };
  if (key !== "split" && key !== "real") return;
  const fake = key === "split";
  return {
    mode: fake ? "fake-ip" : "redir-host",
    ipv6: true,
    servers: {
      domestic: { nameservers: [dnsAddresses.ali, dnsAddresses.tencent] },
      overseas: { nameservers: [dnsAddresses.cloudflare, dnsAddresses.google] },
      local: { nameservers: ["system"] },
    },
    default: "overseas",
    "proxy-server": "domestic",
    bootstrap: ["223.5.5.5", "119.29.29.29"],
    rules: [
      ...lanDomains.map((d) => suffix(d, "local", fake)),
      { geosite: "cn", server: "domestic" },
    ],
  };
}
export function advancedDns(
  value?: ClientDns,
  target = "clash-meta",
): DnsProfile {
  if (value === "recommended") return recommendedDns(target);
  return typeof value === "object"
    ? value
    : {
        mode: "redir-host",
        servers: {
          main: {
            nameservers: [
              value === "cloudflare-doh"
                ? dnsAddresses.cloudflare
                : value || "system",
            ],
          },
        },
        default: "main",
        rules: [],
      };
}

export const suffix = (
  domain: string,
  server: string,
  real = false,
): DnsRule => ({
  "domain-suffix": domain,
  server,
  ...(real && { "fake-ip": false as const }),
});
export const splitList = (s: string) =>
  s
    .trim()
    .split(/[\s,，]+/)
    .filter(Boolean);
export function setDnsServer(
  p: DnsProfile,
  old: string,
  name: string,
  s: DnsServer,
): DnsProfile {
  const servers = Object.fromEntries([
    ...Object.entries(p.servers).filter(([n]) => n !== old),
    [name, s],
  ]);
  const key = (n: string) => (n === old ? name : n);
  return {
    ...p,
    servers,
    default: key(p.default),
    ...(p["proxy-server"] && { "proxy-server": key(p["proxy-server"]) }),
    ...(p.direct && { direct: key(p.direct) }),
    ...(p.fallback && {
      fallback: { ...p.fallback, server: key(p.fallback.server) },
    }),
    rules: p.rules.map((r) => ({ ...r, server: key(r.server) })),
  };
}
export function dnsMatches(p: DnsProfile, text: string) {
  const host = text.toLowerCase().trim().replace(/\.$/, "");
  const exact = p.rules.find((r) => r.domain?.toLowerCase() === host);
  const suffixes = p.rules.filter((r) => {
    const d = r["domain-suffix"]?.toLowerCase();
    return d && (host === d || host.endsWith("." + d));
  });
  const found =
    exact ??
    suffixes.sort(
      (a, b) => b["domain-suffix"]!.length - a["domain-suffix"]!.length,
    )[0];
  const unknown = p.rules.some((r) => r.geosite || r["rule-set"]);
  const real = [...suffixes, ...(exact ? [exact] : [])].some(
    (r) => r["fake-ip"] === false,
  );
  return {
    rule: found,
    server: found?.server ?? p.default,
    real,
    unknown,
    staticHost: Object.hasOwn(p.hosts ?? {}, host),
  };
}
export function dnsForConditions(
  p: DnsProfile,
  conditions: Rule[],
  server: string,
) {
  const added: DnsRule[] = [];
  const seen = new Set(p.rules.map(dnsPattern));
  for (const c of conditions) {
    const rule: DnsRule | undefined =
      c.type === "DOMAIN"
        ? { domain: c.value, server }
        : c.type === "DOMAIN-SUFFIX"
          ? suffix(c.value, server)
          : c.type === "RULE-SET" && c.value === "gfwlist"
            ? { "rule-set": "gfwlist", server }
            : undefined;
    if (!rule || seen.has(dnsPattern(rule))) continue;
    seen.add(dnsPattern(rule));
    added.push(rule);
  }
  const parsed = dnsProfileSchema.safeParse({
    ...p,
    rules: [...added, ...p.rules],
  });
  return { added, profile: parsed.success ? parsed.data : undefined };
}

// A Tailscale DNS exception must return a real address and stay on-device.
// Keep existing resolver choices intact if the same suffix is already managed.
export function tailnetDns(p: DnsProfile, input: string) {
  const domain = input.trim().toLowerCase().replace(/^\+\./, "").replace(/\.$/, "") || "ts.net";
  if (domain !== "ts.net" && !domain.endsWith(".ts.net")) return;
  const current = p.rules.find(r => r["domain-suffix"]?.toLowerCase() === domain);
  const local = (id: string) => {
    const server = p.servers[id];
    return server?.nameservers.length === 1 && server.nameservers[0] === "system"
      && (!server.via || server.via === "DIRECT");
  };
  if (current && !local(current.server)) return;
  const servers = { ...p.servers };
  let id = current?.server ?? Object.keys(servers).find(local);
  if (!id) {
    id = "local";
    for (let i = 2; Object.hasOwn(servers, id); i++) id = "local" + i;
    servers[id] = { nameservers: ["system"] };
  }
  const rule = suffix(domain, id, p.mode === "fake-ip");
  const rules = current ? p.rules.map(r => r === current ? rule : r) : [rule, ...p.rules];
  return dnsProfileSchema.safeParse({ ...p, servers, rules }).data;
}
