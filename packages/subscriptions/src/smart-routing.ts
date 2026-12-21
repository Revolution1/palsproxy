import type {
  RecipePlan,
  SmartRouting,
  SubscriptionTarget,
} from "@palsproxy/contracts";
import type { RecipeInputNode } from "./recipe.ts";

// These are hints about the exit, never proof of reachability or a service entitlement.
const places: Record<string, string> = {
  US: "美国|美國|美西|美东|洛杉矶|洛杉磯|硅谷|西雅图|纽约|圣何塞|USA|United States|Los Angeles|Seattle|New York|San Jose",
  CN: "中国大陆|中國大陸|大陆|内地|北京|上海|广州|深圳|China|Mainland",
  HK: "香港|Hong Kong|HongKong|HKG",
  MO: "澳门|澳門|Macau",
  TW: "台湾|台灣|台北|臺灣|Taiwan|Taipei",
  SG: "新加坡|狮城|Singapore|SIN|SGP",
  JP: "日本|东京|東京|大阪|Japan|Tokyo|Osaka|NRT",
  KR: "韩国|韓國|首尔|Korea|Seoul",
  GB: "英国|英國|伦敦|UK|London|United Kingdom",
  DE: "德国|法兰克福|Germany|Frankfurt",
  FR: "法国|巴黎|France|Paris",
  CA: "加拿大|多伦多|Canada|Toronto",
  AU: "澳大利亚|澳洲|悉尼|Australia|Sydney",
  NL: "荷兰|Amsterdam|Netherlands",
  IN: "印度|India",
  RU: "俄罗斯|Russia",
  BR: "巴西|Brazil",
  TR: "土耳其|Turkey",
  TH: "泰国|Thailand",
  VN: "越南|Vietnam",
};
const patterns = Object.entries(places).map(([code, names]) => {
  const parts = names.split("|");
  const english = parts.filter((n) => /^[A-Z]/.test(n));
  return [
    code,
    new RegExp(
      [
        ...parts.filter((n) => !english.includes(n)),
        `(?:^|[^a-z])(?:${[code, ...english].join("|")})(?![a-z])`,
      ].join("|"),
      "i",
    ),
  ] as const;
});
export function inferRegion(name: string): string | undefined {
  const text = name.normalize("NFKC").replace(/\bCN2(?:GIA|GT)?\b/gi, " ");
  const matches = new Set<string>();
  for (const [flag] of text.matchAll(/\p{Regional_Indicator}{2}/gu))
    matches.add(
      [...flag]
        .map((c) => String.fromCharCode(c.codePointAt(0)! - 0x1f1e6 + 65))
        .join(""),
    );
  for (const [code, pattern] of patterns)
    if (pattern.test(text)) matches.add(code);
  return matches.size === 1 ? [...matches][0] : undefined;
}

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

export function regionHint(node: Pick<RecipeInputNode, "region" | "region_source" | "upstream_groups"> & {
  node: { name: string };
}) {
  if (node.region === null) return {}; // The original name was already classified before aliases.
  if (node.region)
    return {
      region: node.region,
      region_source: node.region_source ?? ("declared" as const),
    };
  const upstream = new Set(
    node.upstream_groups?.map(inferRegion).filter(Boolean),
  );
  const region =
    upstream.size === 1
      ? [...upstream][0]
      : upstream.size
        ? undefined
        : inferRegion(node.node.name);
  return region
    ? {
        region,
        region_source: upstream.size
          ? ("upstream" as const)
          : ("inferred" as const),
      }
    : {};
}

function serviceKey(domain: string) {
  return (Object.keys(services) as Service[]).find((key) =>
    services[key].some(
      (suffix, i) =>
        i > 0 && (domain === suffix || domain.endsWith("." + suffix)),
    ),
  );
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
      serviceKey(rule.value) === key,
  );
}

export function autoServiceHint(domain: string, prefs?: SmartRouting) {
  const key = serviceKey(domain);
  return key && key !== "apple" && key !== "microsoft" && key !== "telegram" && !prefs?.[key];
}

export function eligibleHint(
  domain: string,
  region: string | undefined,
  prefs?: SmartRouting,
) {
  const key = serviceKey(domain);
  if (!key || key === "apple" || key === "microsoft" || key === "telegram")
    return true;
  if (prefs?.[key]) return region === prefs[key];
  return (
    !["openai", "claude", "gemini", "sensitive"].includes(key) ||
    (!!region && preferred.includes(region))
  );
}

// Called only for the official plan, after admission and explicit source decisions.
export function smartRouting(
  input: readonly RecipeInputNode[],
  groups: RecipePlan["groups"],
  rules: RecipePlan["rules"],
  target: SubscriptionTarget,
  prefs: SmartRouting = {},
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
    const [name, ...domains] = services[key];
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
      key === "sensitive"
    ) {
      const code = requested ?? preferred.find((c) => regions.has(c));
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
    if (key === "telegram") {
      for (const value of telegramNetworks)
        rules.push({ type: value.includes(":") ? "IP-CIDR6" : "IP-CIDR", value, policy });
    }
    for (const value of domains) {
      const labels = value.split(".");
      if (!labels.some((_, i) => exact.has(labels.slice(i).join("."))))
        rules.push({ type: "DOMAIN-SUFFIX", value, policy });
    }
  }
}
