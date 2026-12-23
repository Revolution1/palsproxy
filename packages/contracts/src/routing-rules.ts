import { z } from "zod";
import {
  nodeRegionSchema,
  routeHostnameSchema,
  routeNetworkPrefix,
  routeNetworkSchema,
} from "./node-metadata.ts";

export const exchangeServices = ["binance", "okx", "bybit", "bitget"] as const;
export const regionalServices = [
  "openai",
  "claude",
  "gemini",
  "sensitive",
  ...exchangeServices,
] as const;
export const routingServices = [
  ...regionalServices,
  "netflix",
  "disney",
  "youtube",
  "gaming",
  "apple",
  "microsoft",
  "telegram",
] as const;
export type RoutingService = (typeof routingServices)[number];
export const builtinRuleNames = [
  "builtin:exchanges",
  ...routingServices.map((key) => `builtin:${key}` as const),
] as const;

export function referencedServices(name: string): readonly RoutingService[] {
  if (name === "builtin:exchanges") return exchangeServices;
  return routingServices.filter((key) => name === "builtin:" + key);
}

const serviceRules = z.strictObject({
  domains: z.array(routeHostnameSchema).min(1).max(512),
  networks: z
    .array(routeNetworkSchema.refine((cidr) => !cidr.endsWith("/0")))
    .max(128),
  regions: z.array(nodeRegionSchema).max(32),
});
export const routingRuleSetsSchema = z
  .record(z.enum(routingServices), serviceRules)
  .superRefine((sets, ctx) => {
    const issue = (path: PropertyKey[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    // Bound the expanded plan and the script snapshot copied to a personal library.
    if (
      JSON.stringify(sets).length > 30000 ||
      Object.values(sets).reduce(
        (n, s) => n + s.domains.length + s.networks.length,
        0,
      ) > 1000
    )
      issue([], "rule_set_too_large");
    const domains = new Set<string>();
    const prefixes = new Set<string>();
    for (const key of routingServices) {
      const { domains: names, networks, regions } = sets[key];
      const regional = regionalServices.some((k) => k === key);
      if (
        regional !== !!regions.length ||
        new Set(regions).size !== regions.length
      )
        issue([key, "regions"], "invalid_region_order");
      for (const name of names) {
        if (domains.has(name)) issue([key, "domains"], "duplicate_domain");
        domains.add(name);
      }
      for (const network of networks) {
        const prefix = routeNetworkPrefix(network);
        if (prefixes.has(prefix)) issue([key, "networks"], "duplicate_network");
        prefixes.add(prefix);
      }
    }
    for (const key of routingServices)
      for (const name of sets[key].domains) {
        for (let i = name.indexOf("."); i >= 0; i = name.indexOf(".", i + 1))
          if (domains.has(name.slice(i + 1)))
            issue([key, "domains"], "overlapping_domains");
      }
    const sorted = [...prefixes].sort();
    if (sorted.some((prefix, i) => i > 0 && prefix.startsWith(sorted[i - 1])))
      issue([], "overlapping_networks");
  });
export type RoutingRuleSets = z.infer<typeof routingRuleSetsSchema>;
export const routingRulesSchema = z.strictObject({
  revision: z.number().int().positive(),
  sets: routingRuleSetsSchema,
  previous: routingRuleSetsSchema.optional(),
});
export type RoutingRules = z.infer<typeof routingRulesSchema>;
export const routingRulesInputSchema = z.union([
  z.strictObject({ sets: routingRuleSetsSchema }),
  z.strictObject({ rollback: z.literal(true) }),
]);
export type RoutingRulesInput = z.infer<typeof routingRulesInputSchema>;
