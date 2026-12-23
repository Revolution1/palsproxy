import type {
  RecipePlan, RoutingRuleSets,
  SmartRouting,
  SubscriptionTarget,
} from "@palsproxy/contracts";
import type { RecipeInputNode } from "./recipe.ts";

import { nodeLabelRegion } from "./node-region.ts";
export { inferRegion } from "./node-region.ts";

// Only dedicated sites, APIs and asset hosts. Regional products such as
// Binance.US and shared infrastructure keep their own routing.
const exchanges = {
  binance: [
    "Binance", "binance.com", "binance.vision", "bnbstatic.com", "binance.info",
    "bscdnweb.com", "binanceapi.com", "bsappapi.com", "bsappapi.cc", "bnappweb.black",
    "bntrace.com", "binance.me", "binancecnt.com", "nftstatic.com", "binance.net",
    "binance.cc", "binance.co", "binance.cloud", "binance.im", "binancefuture.com",
    "binanceru.net", "bmwweb.solutions", "bnappzh.co", "bnappzh.com", "bnappzh.mobi",
    "bnbzh.ac", "binancezh.be", "binancezh.biz", "binancezh.cc", "binancezh.co",
    "binancezh.com", "binancezh.info", "binancezh.ink", "binancezh.kim",
    "binancezh.link", "binancezh.live", "binancezh.mobi", "binancezh.net",
    "binancezh.pro", "binancezh.sh", "binancezh.top", "saasexch.cc", "saasexch.co",
    "saasexch.com", "saasexch.info", "saasexch.io",
  ],
  okx: [
    "OKX", "okx.com", "okex.com", "okx-dns.com", "okx-dns1.com", "okx-dns2.com",
    "okx.ac", "okx.cab", "okx.com.cdn.cloudflare.net",
  ],
  bybit: [
    "Bybit", "bybit.com", "bytick.com", "byapis.com", "byapps.net", "bybitglobal.com",
    "bybit-global.com", "bycsi.com", "bycbe.com", "byabcde.com", "bybdc6.com",
    "bybit.biz", "bybit.cloud", "bybit.org", "byd3c3.com", "bymj.io",
    "bybit.ada.support",
  ],
  bitget: [
    "Bitget", "bitget.com", "bitgetapp.com", "bitgetapps.com", "bitget.site",
    "img.bgstatic.com",
  ],
} as const;

const services = {
  openai: [
    "OpenAI",
    "openai.com",
    "chatgpt.com",
    "oaistatic.com",
    "oaiusercontent.com",
    "oaistatsig.com",
    "cdn.openaimerge.com",
  ],
  claude: [
    "Claude",
    "anthropic.com",
    "claude.ai",
    "claude.com",
    "claudeusercontent.com",
  ],
  gemini: [
    "Gemini",
    "gemini.google.com",
    "aistudio.google.com",
    "generativelanguage.googleapis.com",
    "cloudcode-pa.googleapis.com",
  ],
  netflix: [
    "Netflix",
    "netflix.com",
    "netflix.net",
    "nflxvideo.net",
    "nflximg.net",
    "nflxso.net",
    "nflxext.com",
  ],
  disney: [
    "Disney+",
    "disneyplus.com",
    "disney-plus.net",
    "dssott.com",
    "bamgrid.com",
  ],
  youtube: [
    "YouTube",
    "youtube.com",
    "youtu.be",
    "googlevideo.com",
    "ytimg.com",
    "youtube-nocookie.com",
    "youtubei.googleapis.com",
    "youtube.googleapis.com",
    "youtubeembeddedplayer.googleapis.com",
    "yt3.ggpht.com",
  ],
  sensitive: ["Region sensitive", "tiktok.com", "tiktokv.com", "tiktokcdn.com"],
  gaming: ["Gaming", "steampowered.com", "steamcommunity.com", "epicgames.com"],
  apple: [
    "Apple", "apple.com", "icloud.com", "mzstatic.com", "icloud-content.com",
    "apple-cloudkit.com", "cdn-apple.com", "aaplimg.com", "apple-dns.net",
  ],
  microsoft: [
    "Microsoft", "microsoft.com", "office.com", "windowsupdate.com",
    "microsoftonline.com", "office365.com", "live.com", "outlook.com",
    "microsoft365.com", "office.net", "msauth.net", "msftauth.net",
  ],
  telegram: ["Telegram", "telegram.org", "t.me", "telegram.me", "telegram-cdn.org", "telegra.ph", "telesco.pe"],
  ...exchanges,
} as const;
// Official Telegram DC prefixes, https://core.telegram.org/resources/cidr.txt.
// Keep the native clients on the same outlet as the web client.
const telegramNetworks = [
  "91.108.56.0/22", "91.108.4.0/22", "91.108.8.0/22", "91.108.16.0/22",
  "91.108.12.0/22", "149.154.160.0/20", "91.105.192.0/23", "91.108.20.0/22",
  "185.76.151.0/24", "2001:b28:f23d::/48", "2001:b28:f23f::/48",
  "2001:67c:4e8::/48", "2001:b28:f23c::/48", "2a0a:f280::/32",
];
type Service = keyof typeof services;
type Policy = RecipePlan["rules"][number]["policy"];
const direct = { kind: "builtin", name: "DIRECT" } as const;
const reject = { kind: "builtin", name: "REJECT" } as const;
const group = (id: string) => ({ kind: "group", id }) as const;
const preferred = [
  "US",
  "JP",
  "SG",
  "GB",
  "CA",
  "AU",
  "DE",
  "FR",
  "KR",
  "TW",
  "NL",
  "IN",
  "BR",
];
// Region order is a routing preference, not an eligibility list.
const exchangePreferred = ["TW", ...preferred.filter(code => code !== "US" && code !== "TW")];

export const defaultRuleSets = Object.fromEntries(
  (Object.keys(services) as Service[]).map(key => [key, {
    domains: services[key].slice(1),
    networks: key === "telegram" ? telegramNetworks : [],
    regions: Object.hasOwn(exchanges, key) ? exchangePreferred
      : ["openai", "claude", "gemini", "sensitive"].includes(key) ? preferred : [],
  }]),
) as RoutingRuleSets;

export function regionHint(node: Pick<RecipeInputNode, "region" | "region_source" | "upstream_groups"> & {
  node: { name: string };
  ip_region?: string;
}) {
  if (node.region === null) return {}; // The original name was already classified before aliases.
  if (node.region)
    return {
      region: node.region,
      region_source: node.region_source ?? ("declared" as const),
    };
  const hint = nodeLabelRegion(node.node.name, node.upstream_groups);
  if (hint === undefined && node.ip_region)
    return { region: node.ip_region, region_source: "geoip" as const };
  return hint ?? {};
}

function serviceKey(domain: string, sets: RoutingRuleSets, keys = Object.keys(services) as Service[]) {
  return keys.find((key) =>
    sets[key].domains.some(
      suffix => domain === suffix || domain.endsWith("." + suffix),
    ),
  );
}

const exchangeKeys = Object.keys(exchanges) as (keyof typeof exchanges)[];
export function isExchangeDestination(domain: string, sets = defaultRuleSets) {
  return serviceKey(domain, sets, exchangeKeys) !== undefined;
}

// The preview must follow the generated policy, including after admission
// filters the preferred region out of the plan.
export function usesDefaultGroup(
  rules: RecipePlan["rules"],
  key: keyof SmartRouting,
) {
  return rules.some(
    (rule) =>
      rule.type === "DOMAIN-SUFFIX" &&
      rule.policy.kind === "group" &&
      rule.policy.id === "default" &&
      serviceKey(rule.value, defaultRuleSets) === key,
  );
}

export function autoServiceHint(domain: string, prefs?: SmartRouting, sets = defaultRuleSets) {
  const key = serviceKey(domain, sets);
  return key && key !== "apple" && key !== "microsoft" && key !== "telegram" && !prefs?.[key];
}

export function eligibleHint(
  domain: string,
  region: string | undefined,
  prefs?: SmartRouting,
  sets = defaultRuleSets,
) {
  const key = serviceKey(domain, sets);
  if (!key || key === "apple" || key === "microsoft" || key === "telegram")
    return true;
  if (prefs?.[key]) return region === prefs[key];
  return (
    !["openai", "claude", "gemini", "sensitive"].includes(key) ||
    (!!region && sets[key].regions.includes(region))
  );
}

// Called only for the official plan, after admission and explicit source decisions.
export function smartRouting(
  input: readonly RecipeInputNode[],
  groups: RecipePlan["groups"],
  rules: RecipePlan["rules"],
  target: SubscriptionTarget,
  prefs: SmartRouting = {},
  sets = defaultRuleSets,
  fallbacks?: string[],
) {
  const all = groups[0].members.slice();
  const regions = new Map<string, Policy[]>();
  input.forEach((n, i) => {
    const code = regionHint(n).region ?? "unknown";
    if (!regions.has(code)) regions.set(code, []);
    regions.get(code)!.push(all[i]);
  });
  function add(
    id: string,
    name: string,
    members: Policy[],
    type: RecipePlan["groups"][number]["type"] = "select",
  ): Policy {
    if (!members.length) return reject;
    if (groups.length >= 100) return reject;
    groups.push({ id, name, type, members });
    return group(id);
  }
  // Reuse identical health-check groups across services instead of probing each node repeatedly.
  const automatic = new Map<string, Policy>();
  function automaticGroup(
    id: string,
    members: Policy[],
    stable = false,
  ): Policy {
    if (members.length === 1) return members[0];
    const type = stable ? "fallback" : "url-test";
    const key =
      type + members.map((m) => (m.kind === "node" ? m.ref : "")).join(",");
    const existing = automatic.get(key);
    if (existing) return existing;
    const result = add(id, stable ? "Stable" : "Auto", members, type);
    automatic.set(key, result);
    return result;
  }
  const byRegion = new Map<string, Policy>();
  for (const [region, members] of [...regions].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (groups.length >= 80) break;
    byRegion.set(region, add("region-" + region, region, members));
  }
  if (all.length > 1) {
    const auto = automaticGroup("daily-auto", all);
    if (auto.kind === "group") {
      const backup =
        target === "sing-box"
          ? []
          : [automaticGroup("daily-backup", all, true)];
      groups[0].members = [auto, ...backup, ...byRegion.values()];
    }
  }
  const daily = group("default");
  // The default group already contains only admitted nodes. An explicit
  // region remains strict, and a plan with no live candidates stays closed.
  const fallback = all.length ? daily : reject;
  const known = [...byRegion]
    .filter(([code]) => code !== "unknown")
    .map(([, p]) => p);
  const exact = new Set(
    rules.flatMap((r) => (r.type === "DOMAIN-SUFFIX" ? [r.value] : [])),
  );
  for (const key of Object.keys(services) as Service[]) {
    const [name] = services[key];
    const { domains, networks, regions: order } = sets[key];
    const requested =
      key === "apple" || key === "microsoft" || key === "telegram"
        ? undefined
        : prefs[key];
    let policy: Policy;
    if (key === "apple" || key === "microsoft") {
      policy = add(key, name, [direct, daily]);
    } else if (key === "telegram") {
      policy = add(key, name, [daily, ...known]);
    } else if (
      key === "openai" ||
      key === "claude" ||
      key === "gemini" ||
      key === "sensitive" ||
      Object.hasOwn(exchanges, key)
    ) {
      const code = requested ?? order.find((c) => regions.has(c));
      const candidates = code ? (regions.get(code) ?? []) : [];
      const manual = code && byRegion.get(code);
      const options =
        candidates.length < 2 || !manual
          ? candidates
          : target === "sing-box"
            ? [manual]
            : [automaticGroup("stable-" + code, candidates, true), manual];
      policy = !requested && !options.length ? fallback : add(key, name, options);
    } else {
      const hint = groups.find(
        (g) => g.id === (key === "gaming" ? "gaming" : "streaming"),
      );
      const candidates = requested
        ? (regions.get(requested) ?? [])
        : (hint?.members ??
          [...regions].filter(([c]) => c !== "unknown").flatMap(([, m]) => m));
      if (requested) {
        const manual = byRegion.get(requested);
        policy = add(
          "service-" + key,
          name,
          candidates.length > 1 && manual
            ? [automaticGroup("auto-" + requested, candidates), manual]
            : candidates,
        );
      } else if (candidates.length)
        policy = add("service-" + key, name, [
          automaticGroup(key + "-auto", candidates),
          ...known,
        ]);
      else policy = fallback;
    }
    if (policy === daily) fallbacks?.push(key);
    for (const value of networks)
      rules.push({ type: value.includes(":") ? "IP-CIDR6" : "IP-CIDR", value, policy });
    for (const value of domains) {
      const labels = value.split(".");
      if (!labels.some((_, i) => exact.has(labels.slice(i).join("."))))
        rules.push({ type: "DOMAIN-SUFFIX", value, policy });
    }
  }
}
