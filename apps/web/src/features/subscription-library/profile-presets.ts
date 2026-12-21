import type { Rule, Policy } from "./local-routing.ts";

export const resolvers = {
  recommended: "recommended",
  default: undefined,
  system: "system",
  cloudflare: "cloudflare-doh",
  ali: "223.5.5.5",
  quad9: "9.9.9.9",
};
export function resolverKey(value?: string) {
  return (
    Object.entries(resolvers).find(([, v]) => v === value)?.[0] ?? "custom"
  );
}

type Condition =
  | Pick<Exclude<Rule, { type: "MATCH" | "RULE-SET" }>, "type" | "value">
  | Pick<Extract<Rule, { type: "RULE-SET" }>, "type" | "value">;
const networks = (...values: string[]): Condition[] =>
  values.map((value) => ({
    type: value.includes(":") ? "IP-CIDR6" : "IP-CIDR",
    value,
  }));
const suffix = (value: string): Condition => ({ type: "DOMAIN-SUFFIX", value });
export const rulePresets = {
  lan: [
    suffix("local"),
    suffix("lan"),
    suffix("home.arpa"),
    ...networks(
      "10.0.0.0/8",
      "172.16.0.0/12",
      "192.168.0.0/16",
      "169.254.0.0/16",
      "fc00::/7",
      "fe80::/10",
    ),
  ],
  loop: [
    suffix("localhost"),
    ...networks("127.0.0.0/8", "::1/128"),
    { type: "RULE-SET", value: "proxy-servers" },
  ],
  tailscale: [
    suffix("ts.net"),
    ...networks("100.64.0.0/10", "fd7a:115c:a1e0::/48"),
  ],
  gfw: [{ type: "RULE-SET", value: "gfwlist" }],
} satisfies Record<string, Condition[]>;
export type Preset = keyof typeof rulePresets;
export const presetKeys = Object.keys(rulePresets) as Preset[];

// Keep explicitly configured matches, including their comments and priorities.
export function insertConditions(
  current: Rule[],
  selected: Condition[],
  policy: Policy,
  first: boolean | "geoip",
) {
  const key = (c: Condition) => c.type + "," + c.value.toLowerCase();
  const seen = new Set(
    current.flatMap((r) => (r.type === "MATCH" ? [] : [key(r)])),
  );
  const added: Rule[] = [];
  for (const condition of selected) {
    if (seen.has(key(condition))) continue;
    seen.add(key(condition));
    // Keep only the matcher, never the original template's policy or notes.
    added.push({ ...condition, policy });
  }
  const geo = first === "geoip" ? current.findIndex(r => r.type === "GEOIP") : -1;
  const index = first === true ? 0 : geo >= 0 ? geo : current.length - 1;
  return {
    added,
    index,
    rules: [...current.slice(0, index), ...added, ...current.slice(index)],
  };
}
