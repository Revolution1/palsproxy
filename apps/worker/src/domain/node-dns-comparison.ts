import ipaddr from "ipaddr.js";
import {
  dnsComparisonSchema,
  type nodeDNSObservationSchema,
  type z,
} from "@palsproxy/contracts";
export const canonicalAddresses = (values: string[]) =>
  [...new Set(values.map((value) => ipaddr.parse(value).toString()))].sort();
export function compareDNS(
  expected: { bound_revision: number | null; ipv4: string[]; ipv6: string[] },
  observed: z.infer<typeof nodeDNSObservationSchema>,
) {
  const result = (
    state: z.infer<typeof dnsComparisonSchema>["state"],
    missing: string[] = [],
    unexpected: string[] = [],
  ) => dnsComparisonSchema.parse({ state, missing, unexpected });
  if (!expected.ipv4.length && !expected.ipv6.length)
    return result("unconfigured");
  if (expected.bound_revision !== observed.node_revision)
    return result("needs_review");
  if (observed.state === "not_applicable") return result("not_applicable");
  if (observed.state !== "current" || !observed.observation)
    return result("unavailable");
  const results = observed.observation.results;
  if (
    ["A", "AAAA"].some(
      (type) => results.filter((row) => row.type === type).length !== 1,
    ) ||
    results.some((row) => row.state === "error")
  )
    return result("unavailable");
  if (
    results.some(
      (row) =>
        row.records.some(
          (record) =>
            ipaddr.parse(record.address).kind() !==
            (row.type === "A" ? "ipv4" : "ipv6"),
        ) ||
        (row.state !== "resolved" && row.records.length > 0),
    )
  )
    return result("unavailable");
  const wanted = new Set(
    canonicalAddresses([...expected.ipv4, ...expected.ipv6]),
  );
  const actual = new Set(
    canonicalAddresses(
      results.flatMap((row) => row.records.map((record) => record.address)),
    ),
  );
  const missing = [...wanted].filter((value) => !actual.has(value)),
    unexpected = [...actual].filter((value) => !wanted.has(value));
  return result(
    missing.length || unexpected.length ? "mismatch" : "match",
    missing,
    unexpected,
  );
}
