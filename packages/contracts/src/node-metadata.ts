import { routeDestinationText, parseDestinationText } from "./destination-text.ts";
export { routeDestinationText, parseDestinationText };
import ipaddr from "ipaddr.js";
import { z } from "zod";

export const regionSourceSchema = z.enum(["declared", "agent", "upstream", "inferred", "geoip"]);
export const nodeRegionSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/);
export const nodeTagSchema = z.string().trim().min(1).max(32);
export const nodeTagsSchema = z
  .array(nodeTagSchema)
  .max(10)
  .refine((tags) => new Set(tags).size === tags.length);
export const routeHostnameSchema = z.string().trim().toLowerCase().max(253).regex(
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
);
// Require the network address itself. This keeps a mistyped host from silently widening a route.
const cidrSchema = z.union([z.cidrv4(), z.cidrv6()]);
export const routeNetworkSchema = z.string().trim().pipe(cidrSchema)
  .transform((value, ctx) => {
    const [address, bits] = ipaddr.parseCIDR(value);
    const network = value.includes(":") ? ipaddr.IPv6.networkAddressFromCIDR(value) : ipaddr.IPv4.networkAddressFromCIDR(value);
    if (network.toString() !== address.toString()) {
      ctx.addIssue({ code: "custom", message: "network_address_required" });
      return z.NEVER;
    }
    return network.toString() + "/" + bits;
  }).pipe(cidrSchema);
const destinationFields = {
  hostname: { hostname: routeHostnameSchema },
  suffix: { suffix: routeHostnameSchema },
  cidr: { cidr: routeNetworkSchema },
};
export const routeDestinationSchema = z.union([
  z.strictObject(destinationFields.hostname), z.strictObject(destinationFields.suffix), z.strictObject(destinationFields.cidr),
]);
// The metadata list uses the same textual notation as source purpose destinations.
export const blockedHostnamesSchema = z.array(z.string().max(254).transform(parseDestinationText)
  .pipe(routeDestinationSchema).transform(routeDestinationText).pipe(z.string().max(254)
    .describe("Exact hostname, dot-prefixed domain suffix including the apex, or IPv4/IPv6 CIDR network."))).max(16)
  .refine((values) => new Set(values).size === values.length);

/** Network prefixes compare by address bits, including compressed IPv6 and partial octets. */
export function routeNetworkPrefix(cidr: string) {
  const [address, bits] = ipaddr.parseCIDR(cidr);
  return address.kind() + ":" + address.toByteArray().map((byte) =>
    byte.toString(2).padStart(8, "0")).join("").slice(0, bits);
}
const purposeFields = {
  name: z.string().trim().min(1).max(40).regex(/^[^,\u0000-\u001f\u007f]+$/),
  tag: nodeTagSchema.optional(),
};
/** Shared source declarations. A missing tag selects all nodes of this source. */
export const sourcePurposeSchema = z.union([
  z.strictObject({ ...purposeFields, ...destinationFields.hostname }),
  z.strictObject({ ...purposeFields, ...destinationFields.suffix }),
  z.strictObject({ ...purposeFields, ...destinationFields.cidr }),
]);
export const sourcePurposesSchema = z.array(sourcePurposeSchema).max(16)
  .refine((rules) => new Set(rules.map(routeDestinationText)).size === rules.length);
export type SourcePurpose = z.infer<typeof sourcePurposeSchema>;

/** Owner-provided labels and restrictions, not measured exit geography. */
export const nodeMetadataSchema = z
  .object({
    region: nodeRegionSchema.nullable(),
    tags: nodeTagsSchema,
    blocked_hostnames: blockedHostnamesSchema.optional(),
  })
  .strict();
export type NodeMetadata = z.infer<typeof nodeMetadataSchema>;

export const upstreamGroupNameSchema = z.string().min(1).max(80)
  .regex(/^[^,\u0000-\u001f\u007f]+$/).refine((name) => name === name.trim() && !name.includes("://"));
export const maxUpstreamHints = 16;
export const upstreamGroupsSchema = z.array(upstreamGroupNameSchema).max(maxUpstreamHints);

// Only exact hostnames are eligible for automatic upstream routing.
export const upstreamRouteSchema = z.object({
  hostname: routeHostnameSchema,
  purpose: z.enum(["ai", "gaming", "streaming"]),
}).strict();
export const upstreamRoutesSchema = z.array(upstreamRouteSchema).max(maxUpstreamHints);
export type UpstreamRoute = z.infer<typeof upstreamRouteSchema>;

// Node positions refer only to this snapshot, never to an upstream URL or a credential.
// Named references denote other local groups or a supported built-in policy.
export const upstreamTiming = {
  interval: z.int().min(30).max(86400).optional(),
  tolerance: z.int().min(0).max(60000).optional(),
  lazy: z.boolean().optional(),
  timeout: z.int().min(1000).max(30000).optional(),
  strategy: z.enum(["consistent-hashing", "round-robin", "sticky-sessions"]).optional(),
};
export const upstreamPoliciesSchema = z.array(z.strictObject({
  name: upstreamGroupNameSchema,
  type: z.enum(["select", "url-test", "fallback", "load-balance", "unsupported"]),
  members: z.array(z.union([z.int().min(0).max(499), upstreamGroupNameSchema])).max(1000),
  ...upstreamTiming,
})).max(100);
export type UpstreamPolicy = z.infer<typeof upstreamPoliciesSchema>[number];
