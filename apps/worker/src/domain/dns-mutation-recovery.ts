import { z } from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
import { dnsChangeInputSchema } from "./dns-change-plan.ts";
import { dnsCreationSchema } from "./dns-creation-recovery.ts";
const record = dnsChangeInputSchema.shape.current.element;
const address = dnsCreationSchema.element;
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), after: address }).strict(),
  z
    .object({ action: z.literal("update"), before: record, after: address })
    .strict(),
  z.object({ action: z.literal("delete"), before: record }).strict(),
]);
const intent = z
  .object({
    name: z.hostname().transform((value) => value.toLowerCase()),
    managed: z.array(record).min(1).max(32),
    changes: z.array(change).min(1).max(64),
  })
  .strict();
type Record = z.infer<typeof record>;
const shape = (row: Omit<Record, "id" | "version">) =>
  JSON.stringify([
    row.name,
    row.type,
    ipaddr.parse(row.content).toString(),
    row.ttl,
    row.proxied,
  ]);
const same = (a: Record, b: Record) =>
  a.id === b.id && a.version === b.version && shape(a) === shape(b);

// Only persisted server-owned intent may enter this module; IDs are not user input.
export function parseDNSMutation(raw: unknown) {
  const parsed = intent.parse(raw);
  const owned = new Map(parsed.managed.map((row) => [row.id, row]));
  if (owned.size !== parsed.managed.length)
    throw Error("duplicate managed DNS ID");
  const desired = new Map(
    parsed.managed.map((row) => {
      const { id, version: _version, ...value } = row;
      address.parse(value);
      if (row.name !== parsed.name) throw Error("invalid mutation hostname");
      return [id, value];
    }),
  );
  const touched = new Set<string>();
  const created: z.infer<typeof address>[] = [];
  for (const item of parsed.changes) {
    if ("before" in item) {
      const old = owned.get(item.before.id);
      if (!old || touched.has(old.id) || !same(old, item.before))
        throw Error("invalid mutation before snapshot");
      touched.add(old.id);
      desired.delete(old.id);
      if (
        item.action === "update" &&
        (item.after.type !== old.type || shape(item.after) === shape(old))
      )
        throw Error("invalid DNS update");
    }
    if ("after" in item) {
      if (item.after.name !== parsed.name)
        throw Error("invalid mutation hostname");
      if (item.action === "create") created.push(item.after);
      else desired.set(item.before.id, item.after);
    }
  }
  const final = [...desired.values(), ...created];
  const keys = final.map(
    (row) => `${row.type}:${ipaddr.parse(row.content).toString()}`,
  );
  if (final.length > 32 || new Set(keys).size !== keys.length)
    throw Error("invalid final DNS address set");
  return parsed;
}

// Observes matching state, not causality or public propagation. Never retries writes.
export function reconcileDNSMutation(
  rawIntent: unknown,
  rawRecords: unknown,
  markedIds: ReadonlySet<string>,
) {
  const proposal = parseDNSMutation(rawIntent);
  const current = z.array(record).max(1000).parse(rawRecords);
  if (
    new Set(current.map((row) => row.id)).size !== current.length ||
    current.some((row) => row.name !== proposal.name)
  )
    throw Error("invalid DNS recovery snapshot");
  const rows = new Map(current.map((row) => [row.id, row]));
  const owned = new Set(proposal.managed.map((row) => row.id));
  const changes = new Map(
    proposal.changes.flatMap((item) =>
      "before" in item ? [[item.before.id, item] as const] : [],
    ),
  );
  const creations = proposal.changes.flatMap((item) =>
    item.action === "create" ? [shape(item.after)] : [],
  );
  const remaining = new Set(creations);
  const matched: Record[] = [];
  let conflict = false,
    missing = false;
  const validAddress = (row: Record) =>
    address.safeParse({
      name: row.name,
      type: row.type,
      content: row.content,
      ttl: row.ttl,
      proxied: row.proxied,
    }).success;
  for (const before of proposal.managed) {
    const found = rows.get(before.id),
      item = changes.get(before.id);
    if (markedIds.has(before.id)) conflict = true;
    if (!found) {
      if (item?.action !== "delete") missing = true;
      continue;
    }
    if (!validAddress(found)) {
      conflict = true;
      continue;
    }
    if (!item) {
      if (same(before, found)) matched.push(found);
      else conflict = true;
    } else if (item.action === "update" && shape(found) === shape(item.after))
      matched.push(found);
    else if (same(before, found)) missing = true;
    else conflict = true;
  }
  for (const row of current) {
    if (owned.has(row.id)) continue;
    if (markedIds.has(row.id)) {
      if (!validAddress(row) || !remaining.delete(shape(row))) conflict = true;
      else matched.push(row);
    } else if (
      ["A", "AAAA", "CNAME", "NS", "DNAME", "HTTPS", "SVCB"].includes(row.type)
    )
      conflict = true;
  }
  if ([...markedIds].some((id) => !rows.has(id))) conflict = true;
  if (conflict) return { state: "conflict" as const, records: [] };
  if (missing || remaining.size)
    return { state: "unconfirmed" as const, records: [] };
  return {
    state: "confirmed" as const,
    records: matched.sort((a, b) => a.id.localeCompare(b.id)),
  };
}
