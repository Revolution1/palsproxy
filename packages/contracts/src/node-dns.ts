import { z } from "zod";
export const nodeDNSCheckInputSchema = z.object({}).strict();
export const dnsResultSchema = z
  .object({
    type: z.enum(["A", "AAAA"]),
    state: z.enum(["resolved", "no_records", "nxdomain", "error"]),
    dnssec_verified: z.boolean(),
    records: z
      .array(
        z
          .object({
            address: z.union([z.ipv4(), z.ipv6()]),
            ttl: z.number().int().nonnegative().max(4294967295),
          })
          .strict(),
      )
      .max(256),
    error: z.enum(["resolver_failed", "invalid_response"]).nullable(),
  })
  .strict();
export type DNSResult = z.infer<typeof dnsResultSchema>;
export const nodeDNSCheckSchema = z
  .object({
    machine_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    host: z.string().max(253),
    checked_at: z.iso.datetime(),
    resolver: z.literal("cloudflare-doh"),
    mode: z.enum(["dns", "literal"]),
    literal_ip: z.union([z.ipv4(), z.ipv6()]).nullable(),
    results: z.array(dnsResultSchema).max(2),
  })
  .strict();

export const nodeDNSObservationSchema = z
  .object({
    machine_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    state: z.enum([
      "never",
      "current",
      "stale",
      "configuration_changed",
      "not_applicable",
    ]),
    valid_until: z.iso.datetime().nullable(),
    observation: nodeDNSCheckSchema.nullable(),
  })
  .strict();
/** TTL is bounded to five minutes; negative/error answers have a one-minute observation window. */
export function nodeDNSObservation(
  machineId: string,
  nodeId: string,
  revision: number,
  observation: z.infer<typeof nodeDNSCheckSchema> | null,
  now = Date.now(),
) {
  let state: z.infer<typeof nodeDNSObservationSchema>["state"] = "never",
    valid_until: string | null = null;
  if (observation) {
    if (observation.node_revision !== revision) state = "configuration_changed";
    else if (observation.mode === "literal") state = "not_applicable";
    else {
      const ttl = Math.min(
        300,
        ...(observation.results.length?[]:[60]),
        ...observation.results.flatMap((result) =>
          result.records.length
            ? result.records.map((record) => record.ttl)
            : [60],
        ),
      );
      valid_until = new Date(
        Date.parse(observation.checked_at) + ttl * 1000,
      ).toISOString();
      state =
        now >= Date.parse(observation.checked_at) &&
        now < Date.parse(valid_until)
          ? "current"
          : "stale";
    }
  }
  return nodeDNSObservationSchema.parse({
    machine_id: machineId,
    node_id: nodeId,
    node_revision: revision,
    state,
    valid_until,
    observation,
  });
}

export const nodeDNSExpectationInputSchema=z.object({node_revision:z.number().int().positive(),ipv4:z.array(z.ipv4()).max(16),ipv6:z.array(z.ipv6()).max(16)}).strict();
export const dnsComparisonSchema=z.object({state:z.enum(['unconfigured','needs_review','unavailable','match','mismatch','not_applicable']),missing:z.array(z.string()),unexpected:z.array(z.string())}).strict();
export const nodeDNSExpectationSchema=z.object({machine_id:z.uuid(),node_id:z.uuid(),revision:z.number().int().positive(),node_revision:z.number().int().positive(),bound_revision:z.number().int().positive().nullable(),ipv4:z.array(z.ipv4()).max(16),ipv6:z.array(z.ipv6()).max(16),comparison:dnsComparisonSchema,valid_until:z.iso.datetime().nullable()}).strict();
