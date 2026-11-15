import { z } from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
import { canonicalAddresses } from "./node-dns-comparison.ts";

// Provider adapters supply complete, exact-name snapshots. Never pass a partial page.
const dnsName = z.hostname().transform((value) => value.toLowerCase());
const record = z
  .object({
    id: z.string().min(1).max(128),
    name: dnsName,
    type: z
      .string()
      .regex(/^[A-Z0-9]+$/)
      .max(16),
    content: z.string().max(4096),
    ttl: z.number().int().positive(),
    proxied: z.boolean(),
    // Adapter fingerprint includes provider metadata, not just the address.
    version: z.string().min(1).max(256),
  })
  .strict();
export const dnsChangeInputSchema = z
  .object({
    mode: z.enum(["upsert", "delete"]).default("upsert"),
    zone_id: z.string().min(1).max(128),
    zone_name: dnsName,
    name: dnsName,
    ipv4: z.array(z.ipv4()).max(16),
    ipv6: z.array(z.ipv6()).max(16),
    ttl: z.union([z.literal(1), z.number().int().min(60).max(86400)]),
    current: z.array(record).max(1000),
    // Last confirmed provider records owned by this binding; never client supplied.
    managed: z.array(record).max(32),
  })
  .strict()
  .refine((input) =>
    input.mode === "delete"
      ? input.ipv4.length + input.ipv6.length === 0 && input.managed.length > 0
      : input.ipv4.length + input.ipv6.length > 0,
  );
type Record = z.infer<typeof record>;
type Change =
  | { action: "create"; after: Omit<Record, "id" | "version"> }
  | { action: "delete"; before: Record }
  | { action: "update"; before: Record; after: Omit<Record, "id" | "version"> };
type Conflict = {
  reason:
    | "outside_zone"
    | "invalid_snapshot"
    | "external_record"
    | "managed_record_changed";
  record_id: string | null;
};
const normalize = (row: Record): Record => ({
  ...row,
  content: ["A", "AAAA"].includes(row.type)
    ? ipaddr.parse(row.content).toString()
    : row.content,
});
const signature = (row: Record) =>
  JSON.stringify([
    row.id,
    row.name,
    row.type,
    row.content,
    row.ttl,
    row.proxied,
    row.version,
  ]);
export async function planDNSChanges(raw: unknown) {
  const input = dnsChangeInputSchema.parse(raw);
  const conflicts: Conflict[] = [];
  const conflict = (
    reason: Conflict["reason"],
    record_id: string | null = null,
  ) => conflicts.push({ reason, record_id });
  if (
    input.name !== input.zone_name &&
    !input.name.endsWith("." + input.zone_name)
  )
    conflict("outside_zone");
  for (const rows of [input.current, input.managed]) {
    if (new Set(rows.map((row) => row.id)).size !== rows.length)
      conflict("invalid_snapshot");
    for (const row of rows) {
      if (row.name !== input.name) conflict("invalid_snapshot", row.id);
      if (
        (row.type === "A" && !z.ipv4().safeParse(row.content).success) ||
        (row.type === "AAAA" && !z.ipv6().safeParse(row.content).success)
      )
        conflict("invalid_snapshot", row.id);
    }
  }
  // Invalid input cannot be normalized or used to construct any provider operation.
  if (conflicts.length)
    return {
      state: "blocked" as const,
      conflicts,
      changes: [] as Change[],
      fingerprint: null,
    };
  const current = input.current
    .map(normalize)
    .sort((a, b) => a.id.localeCompare(b.id));
  const managed = input.managed
    .map(normalize)
    .sort((a, b) => a.id.localeCompare(b.id));
  const owned = new Map(managed.map((row) => [row.id, row]));
  for (const row of managed) {
    const found = current.find((item) => item.id === row.id);
    if (
      !["A", "AAAA"].includes(row.type) ||
      !found ||
      signature(found) !== signature(row)
    )
      conflict("managed_record_changed", row.id);
  }
  for (const row of current) {
    // TXT/MX/CAA remain untouched; delegation/alias/address records need explicit review.
    if (
      ["A", "AAAA", "CNAME", "NS", "DNAME", "HTTPS", "SVCB"].includes(
        row.type,
      ) &&
      !owned.has(row.id)
    )
      conflict("external_record", row.id);
  }
  const desired = [
    ...canonicalAddresses(input.ipv4).map((content) => ({
      name: input.name,
      type: "A",
      content,
      ttl: input.ttl,
      proxied: false,
    })),
    ...canonicalAddresses(input.ipv6).map((content) => ({
      name: input.name,
      type: "AAAA",
      content,
      ttl: input.ttl,
      proxied: false,
    })),
  ];
  const changes: Change[] = [];
  const remaining = [...desired];
  const unmatched: Record[] = [];
  for (const row of managed) {
    const index = remaining.findIndex(
      (item) =>
        item.type === row.type &&
        item.content === row.content &&
        item.ttl === row.ttl &&
        item.proxied === row.proxied,
    );
    if (index >= 0) remaining.splice(index, 1);
    else unmatched.push(row);
  }
  // Preserve provider IDs and unrelated metadata through PATCH where possible.
  for (const before of unmatched) {
    const index = remaining.findIndex((after) => after.type === before.type);
    if (index < 0) changes.push({ action: "delete", before });
    else
      changes.push({
        action: "update",
        before,
        after: remaining.splice(index, 1)[0],
      });
  }
  for (const after of remaining) changes.push({ action: "create", after });
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify({
        ...(input.mode === "delete" ? { mode: input.mode } : {}),
        zone_id: input.zone_id,
        zone_name: input.zone_name,
        name: input.name,
        desired,
        current,
        managed,
      }),
    ),
  );
  const fingerprint = Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return {
    state: conflicts.length
      ? ("blocked" as const)
      : changes.length
        ? ("changes" as const)
        : ("unchanged" as const),
    conflicts,
    changes: conflicts.length ? [] : changes,
    fingerprint,
  };
}
