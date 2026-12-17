import {
  dnsCompatibility,
  dnsPattern,
  dnsEndpoint,
  type DnsProfile,
  z,
} from "@palsproxy/contracts";
import { RenderError } from "./render-error.ts";
type Groups = Map<string, string>;
function check(p: DnsProfile, target: string, names: Groups) {
  const issue = dnsCompatibility(
    p,
    target,
    Array.from(names, ([id, name]) => ({ id, name })),
  );
  if (issue) throw new RenderError(issue);
}
export function usesRemoteDns(d: unknown) {
  return (
    !!d &&
    typeof d === "object" &&
    (d as DnsProfile).rules.some((r) => r["rule-set"] === "gfwlist")
  );
}
export function mihomoDns(p: DnsProfile, groups: Groups) {
  check(p, "clash-meta", groups);
  const list = (key: string) => {
    const s = p.servers[key];
    const via =
      s.via === "RULES"
        ? "RULES"
        : s.via && s.via !== "DIRECT"
          ? groups.get(s.via)
          : undefined;
    return s.nameservers.map(
      (n) =>
        (n.startsWith("https://") && !n.slice(8).includes("/")
          ? n + "/dns-query"
          : n) + (via ? "#" + via : ""),
    );
  };
  const f = p.fallback;
  const real = p.rules.filter((r) => r["fake-ip"] === false).map(dnsPattern);
  const policy = p.rules.map((r) => [dnsPattern(r), list(r.server)] as const);
  return {
    ...(p.hosts && { hosts: p.hosts }),
    dns: {
      enable: true,
      "enhanced-mode": p.mode,
      ipv6: p.ipv6,
      "use-system-hosts": p["use-system-hosts"],
      "cache-algorithm": p["cache-algorithm"],
      "prefer-h3": p["prefer-h3"],
      "default-nameserver": p.bootstrap,
      nameserver: list(p.default),
      ...(p.direct && {
        "direct-nameserver": list(p.direct),
        "direct-nameserver-follow-policy": true,
      }),
      ...(p["proxy-server"] && {
        "proxy-server-nameserver": list(p["proxy-server"]),
      }),
      ...(policy.length && { "nameserver-policy": Object.fromEntries(policy) }),
      "fake-ip-range": p["fake-ip-range"],
      ...(real.length && { "fake-ip-filter": real }),
      ...(f && {
        fallback: list(f.server),
        "fallback-filter": {
          geoip: f.geoip,
          "geoip-code": f.country,
          ipcidr: f.ipcidr,
          domain: f.domains.map((d) => "+." + d),
        },
      }),
    },
  };
}
export function singDns(p: DnsProfile, groups: Groups) {
  check(p, "sing-box", groups);
  const tag = (key: string) => "dns-" + key;
  const servers = Object.entries(p.servers).map(([key, s]) => {
    const d = dnsEndpoint(s.nameservers[0])!;
    if (d.type === "local") return { type: "local", tag: tag(key) };
    const literal =
      z.ipv4().safeParse(d.host).success || z.ipv6().safeParse(d.host).success;
    return {
      type: d.type,
      tag: tag(key),
      server: d.host,
      server_port: d.port,
      path: d.path,
      ...(!literal && { domain_resolver: "bootstrap" }),
      ...(s.via && s.via !== "DIRECT" && { detour: groups.get(s.via) }),
      ...(d.type === "tls" || d.type === "https"
        ? { tls: { enabled: true, server_name: d.host } }
        : {}),
    };
  });
  const dns = {
    servers: [
      ...servers,
      ...(p.bootstrap
        ? [{ type: "udp", tag: "bootstrap", server: p.bootstrap[0] }]
        : []),
    ],
    rules: p.rules.map((r) => ({
      ...(r.domain
        ? { domain: [r.domain] }
        : r["domain-suffix"]
          ? { domain_suffix: [r["domain-suffix"]] }
          : { rule_set: ["gfwlist"] }),
      action: "route",
      server: tag(r.server),
    })),
    final: tag(p.default),
    ...(p.ipv6 === false && { strategy: "ipv4_only" }),
  };
  return { dns, resolver: tag(p["proxy-server"] ?? p.default) };
}
export function surgeDns(p: DnsProfile, groups: Groups) {
  check(p, "surge", groups);
  const addr = (key: string) => p.servers[key].nameservers.join(",");
  const main = addr(p.default);
  const hosts = p.rules.flatMap((r) =>
    (r.domain
      ? [r.domain]
      : [r["domain-suffix"], "*." + r["domain-suffix"]]
    ).map((key) => key + " = server:" + addr(r.server)),
  );
  return {
    general: [
      (main.startsWith("https:") ? "encrypted-dns-server" : "dns-server") +
        " = " +
        main,
    ],
    hosts: hosts.length ? ["", "[Host]", ...hosts] : [],
  };
}
