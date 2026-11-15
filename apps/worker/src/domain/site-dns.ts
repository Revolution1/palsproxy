import ipaddr from "ipaddr.js";
import {
  managedNodeSettingsSchema,
  usesManagedTLS,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AppError } from "../services/errors.ts";

export const siteDNSConfigSchema = z
  .object({
    instance: z.uuid(),
    zone_id: z.string().regex(/^[a-f0-9]{32}$/),
    zone_name: z.hostname().transform((v) => v.toLowerCase()),
    template: z
      .string()
      .max(235)
      .transform((v) => v.toLowerCase())
      .refine(
        (v) =>
          v.startsWith("*.") &&
          z.hostname().safeParse(v.slice(2)).success &&
          !v.slice(2).includes("*"),
      ),
  })
  .strict()
  .refine(
    (v) =>
      v.template.slice(2) === v.zone_name ||
      v.template.slice(2).endsWith("." + v.zone_name),
  );

// Deployment-owned configuration, never a member-supplied provider grant.
export function siteDNSConfig(env: Bindings) {
  if (env.SITE_DNS_ENABLED !== "true") return null;
  const parsed = siteDNSConfigSchema.safeParse({
    instance: env.SITE_DNS_INSTANCE_ID,
    zone_id: env.SITE_DNS_ZONE_ID,
    zone_name: env.SITE_DNS_ZONE_NAME,
    template: env.SITE_DNS_TEMPLATE,
  });
  if (!parsed.success || !env.SITE_DNS_TOKEN || env.SITE_DNS_TOKEN.length > 512)
    throw new AppError("service_unavailable", 503, "站点 DNS 配置不可用。");
  return parsed.data;
}
export function allocateSiteDNS(
  config: z.infer<typeof siteDNSConfigSchema>,
  nodeId: string,
) {
  const verified = siteDNSConfigSchema.parse(config);
  z.uuid().parse(nodeId);
  const label = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return {
    ...verified,
    name: verified.template.replace("*", label),
    binding: crypto.randomUUID(),
  };
}
export const siteDNSAllocationSchema = siteDNSConfigSchema.safeExtend({
  name: z.hostname(),
  binding: z.uuid(),
});

/** Only an explicitly supplied public literal becomes a DNS target. */
export function siteDNSAddresses(server: string) {
  if (!ipaddr.isValid(server)) return { ipv4: [], ipv6: [] };
  const address = ipaddr.process(server);
  if (address.range() !== "unicast") return { ipv4: [], ipv6: [] };
  const value = address.toString();
  return address.kind() === "ipv4"
    ? { ipv4: [value], ipv6: [] }
    : { ipv4: [], ipv6: [value] };
}

// Ordinary TLS uses the assigned certificate identity. Reality retains its own
// independently configured handshake target and SNI.
export function applySiteDNSName(
  raw: z.infer<typeof managedNodeSettingsSchema>,
  name: string,
) {
  z.hostname().parse(name);
  return managedNodeSettingsSchema.parse({
    ...raw,
    server: name,
    ...(usesManagedTLS(raw) ? { server_name: name } : {}),
  });
}
