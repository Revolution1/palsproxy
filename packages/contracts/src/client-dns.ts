import { z } from "zod";
const ip = z.union([z.ipv4(), z.ipv6()]);
const hostname =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const domain = z.string().min(1).max(253).regex(hostname);
const name = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u)
  .refine(
    (n) =>
      !["constructor", "prototype", "__proto__"].includes(n) && n === n.trim(),
  );
export function dnsEndpoint(s: string) {
  if (s === "system") return { type: "local" as const, host: s };
  if (ip.safeParse(s).success) return { type: "udp" as const, host: s };
  // No credentials, query tokens or native client options in a resolver address.
  const match =
    /^(https|tls|tcp|udp):\/\/(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::([0-9]{1,5}))?(\/[a-zA-Z0-9_./~-]*)?$/.exec(
      s,
    );
  if (!match) return;
  const [, type, addr, port, path] = match;
  const host = addr.replace(/^\[|\]$/g, "");
  if (
    addr.startsWith("[")
      ? !z.ipv6().safeParse(host).success
      : !domain.safeParse(host).success ||
        (/^[0-9.]+$/.test(host) && !z.ipv4().safeParse(host).success)
  )
    return;
  if (port && (+port < 1 || +port > 65535)) return;
  if (type !== "https" && path) return;
  return {
    type,
    host,
    port: port ? Number(port) : undefined,
    path: type === "https" ? path || "/dns-query" : undefined,
  };
}
const endpoint = z
  .string()
  .max(320)
  .refine((s) => !!dnsEndpoint(s), "dns_address");
const server = z.strictObject({
  nameservers: z.array(endpoint).min(1).max(6),
  via: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[^#&,\u0000-\u001f\u007f]+$/)
    .optional(),
});
export type DnsServer = z.infer<typeof server>;
const rule = z
  .strictObject({
    domain: domain.optional(),
    "domain-suffix": domain.optional(),
    geosite: z
      .string()
      .regex(/^[a-z0-9][a-z0-9@_-]{0,63}$/i)
      .optional(),
    "rule-set": z.literal("gfwlist").optional(),
    server: name,
    "fake-ip": z.literal(false).optional(),
  })
  .refine(
    (r) =>
      [r.domain, r["domain-suffix"], r.geosite, r["rule-set"]].filter(Boolean)
        .length === 1,
    "dns_condition",
  );
export type DnsRule = z.infer<typeof rule>;
export function dnsPattern(r: DnsRule) {
  return (
    r.domain ??
    (r["domain-suffix"]
      ? "+." + r["domain-suffix"]
      : r.geosite
        ? "geosite:" + r.geosite
        : "rule-set:gfwlist")
  ).toLowerCase();
}
const cidr = z.union([z.cidrv4(), z.cidrv6()]);
const profile = z.strictObject({
  mode: z.enum(["fake-ip", "redir-host"]),
  ipv6: z.boolean().optional(),
  servers: z
    .record(name, server)
    .refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 16),
  default: name,
  "proxy-server": name.optional(),
  direct: name.optional(),
  bootstrap: z.array(ip).min(1).max(6).optional(),
  rules: z.array(rule).max(256),
  "fake-ip-range": z.cidrv4().optional(),
  "use-system-hosts": z.boolean().optional(),
  "cache-algorithm": z.enum(["lru", "arc"]).optional(),
  "prefer-h3": z.boolean().optional(),
  fallback: z
    .strictObject({
      server: name,
      geoip: z.boolean(),
      country: z.string().regex(/^[A-Z]{2}$/),
      domains: z.array(domain).max(64),
      ipcidr: z.array(cidr).max(64),
    })
    .optional(),
  hosts: z
    .record(domain, ip)
    .refine((v) => Object.keys(v).length <= 64)
    .optional(),
});
export type DnsProfile = z.infer<typeof profile>;
export function dnsProblem(p: DnsProfile) {
  const servers = Object.values(p.servers);
  if (
    [
      p.default,
      p.direct,
      p["proxy-server"],
      p.fallback?.server,
      ...p.rules.map((r) => r.server),
    ].some((k) => k && !Object.hasOwn(p.servers, k))
  )
    return "dns_reference";
  if (new Set(p.rules.map(dnsPattern)).size !== p.rules.length)
    return "dns_duplicate";
  if (
    servers.some(
      (s) =>
        s.nameservers.includes("system") &&
        (s.nameservers.length > 1 || (s.via && s.via !== "DIRECT")),
    )
  )
    return "dns_system";
  if (
    servers.some((s) =>
      s.nameservers.some((x) => {
        const d = dnsEndpoint(x);
        return d && d.type !== "local" && !ip.safeParse(d.host).success;
      }),
    ) &&
    !p.bootstrap?.length
  )
    return "dns_bootstrap";
  const proxy = p["proxy-server"] && p.servers[p["proxy-server"]];
  const routed = (s: DnsServer) => !!s.via && s.via !== "DIRECT";
  if (servers.some(routed) && (!proxy || routed(proxy))) return "dns_cycle";
  if (p["prefer-h3"] && servers.some((s) => s.via === "RULES")) return "dns_h3";
  if (
    p.mode !== "fake-ip" &&
    (p["fake-ip-range"] || p.rules.some((r) => r["fake-ip"] === false))
  )
    return "dns_mode";
  if (p.fallback?.server === p.default) return "dns_fallback";
  if (p["fake-ip-range"] && Number(p["fake-ip-range"].split("/")[1]) > 28)
    return "dns_range";
}
export const dnsProfileSchema = profile.superRefine((p, ctx) => {
  const problem = dnsProblem(p);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});
export const clientDnsSchema = z
  .union([
    z.enum(["recommended", "system", "cloudflare-doh"]),
    z.ipv4(),
    z.ipv6(),
    dnsProfileSchema,
  ])
  .meta({
    description:
      "Profile DNS. Omit to leave the client unchanged. Use recommended for format-specific defaults, system, cloudflare-doh, one UDP IP or a structured profile. via is DIRECT, RULES or a subscription group ID. DNS requests run on the client.",
  });
export type ClientDns = z.infer<typeof clientDnsSchema>;
// Resolve the named preset only for the requested output. Hand-written profiles
// are never simplified when a subscription is downloaded by another client.
export const lanDomains = ["lan", "local", "home.arpa"] as const;
export const dnsAddresses = {
  ali: "https://dns.alidns.com/dns-query",
  tencent: "https://doh.pub/dns-query",
  cloudflare: "https://1.1.1.1/dns-query",
  google: "https://8.8.8.8/dns-query",
  quad9: "9.9.9.9",
  system: "system",
} as const;
export function recommendedDns(target: string): DnsProfile {
  const fake = target === "clash-meta";
  const rules: DnsRule[] = [...lanDomains, "localhost"].map((domain) => ({
    "domain-suffix": domain,
    server: "local",
    ...(fake && { "fake-ip": false as const }),
  }));
  const local = { nameservers: ["system"] };
  if (!fake)
    return {
      mode: "redir-host",
      servers: {
        domestic: { nameservers: ["https://223.5.5.5/dns-query"] },
        local,
      },
      default: "domestic",
      rules,
    };
  return {
    mode: "fake-ip",
    "fake-ip-range": "198.18.0.1/16",
    servers: {
      domestic: { nameservers: [dnsAddresses.ali, dnsAddresses.tencent] },
      overseas: {
        nameservers: [dnsAddresses.cloudflare, dnsAddresses.google],
        via: "RULES",
      },
      local,
    },
    bootstrap: ["223.5.5.5", "119.29.29.29"],
    "proxy-server": "domestic",
    direct: "domestic",
    default: "overseas",
    rules: [...rules, { "domain-suffix": "cn", server: "domestic" }],
  };
}
export function resolveClientDns(value: ClientDns | undefined, target: string) {
  return value === "recommended" ? recommendedDns(target) : value;
}
export function dnsCompatibility(
  p: DnsProfile,
  target: string,
  groups?: readonly { id: string; name?: string }[],
) {
  const entries = Object.values(p.servers);
  if (
    groups &&
    entries.some(
      (s) =>
        s.via &&
        s.via !== "DIRECT" &&
        s.via !== "RULES" &&
        !groups.some((g) => g.id === s.via),
    )
  )
    return "dns_group";
  if (target === "clash-meta") {
    if (
      groups &&
      entries.some(
        (s) =>
          s.via &&
          s.via !== "RULES" &&
          s.via !== "DIRECT" &&
          /[#&%+]/.test(groups.find((g) => g.id === s.via)?.name ?? ""),
      )
    )
      return "dns_group_name";
    return;
  }
  if (p.mode === "fake-ip") return "dns_fake_target";
  if (p.rules.some((r) => r.geosite)) return "dns_geosite_target";
  if (
    p.direct ||
    p.fallback ||
    p["cache-algorithm"] ||
    p["prefer-h3"] !== undefined ||
    p["use-system-hosts"] !== undefined ||
    p.hosts ||
    entries.some((s) => s.via === "RULES")
  )
    return "dns_mihomo";
  if (target === "sing-box") {
    if (
      entries.some((s) => s.nameservers.length !== 1) ||
      (p.bootstrap?.length ?? 0) > 1
    )
      return "dns_single";
  } else if (target === "surge" || target === "surge-mac") {
    if (
      p.bootstrap ||
      p["proxy-server"] ||
      p.rules.some((r) => r["rule-set"]) ||
      p.ipv6 !== undefined ||
      entries.some(
        (s) =>
          (s.via && s.via !== "DIRECT") ||
          s.nameservers.some(
            (n) =>
              n !== "system" &&
              !ip.safeParse(n).success &&
              !n.startsWith("https://"),
          ) ||
          new Set(s.nameservers.map((n) => n.startsWith("https://"))).size > 1,
      )
    )
      return "dns_surge";
  }
}
