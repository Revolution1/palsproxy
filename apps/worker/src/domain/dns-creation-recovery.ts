import { z } from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
import { dnsChangeInputSchema } from "./dns-change-plan.ts";
const record = dnsChangeInputSchema.shape.current.element;
export const dnsCreationSchema = z
  .array(
    record
      .omit({ id: true, version: true })
      .extend({
        type: z.enum(["A", "AAAA"]),
        proxied: z.literal(false),
        ttl: z.union([z.literal(1), z.number().int().min(60).max(86400)]),
      })
      .refine(
        (row) =>
          (row.type === "A" ? z.ipv4() : z.ipv6()).safeParse(row.content)
            .success,
      ),
  )
  .min(1)
  .max(32);
export const dnsRecordOwnershipSchema = z.object({
  instance: z.uuid(),
  node: z.uuid(),
  binding: z.uuid(),
}).strict();
export type DNSRecordOwnership = z.infer<typeof dnsRecordOwnershipSchema>;
export function dnsOperationComment(operationId: string, ownership?: DNSRecordOwnership) {
  const op = z.uuid().parse(operationId).toLowerCase();
  if (!ownership) return "palsproxy:v1:" + op;
  const ids = dnsRecordOwnershipSchema.parse(ownership);
  const hex = [ids.instance,ids.node,ids.binding,op].join("").replaceAll("-", "");
  const bytes = hex.match(/../g)!.map(value => String.fromCharCode(Number.parseInt(value,16))).join("");
  return "palsproxy:v2:" + btoa(bytes).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}
// Metadata decoding is for inspection only, never sufficient authorization to delete.
export function decodeDNSOwnershipComment(comment: string) {
  if (!/^palsproxy:v2:[A-Za-z0-9_-]{86}$/.test(comment)) return null;
  try {
    const bytes=atob(comment.slice(13).replaceAll("-","+").replaceAll("_","/")+"==");
    if(bytes.length!==64)return null;
    const ids=Array.from({length:4},(_,index)=>{
      const hex=Array.from(bytes.slice(index*16,index*16+16),c=>c.charCodeAt(0).toString(16).padStart(2,"0")).join("");
      return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
    });
    const ownership=dnsRecordOwnershipSchema.parse({instance:ids[0],node:ids[1],binding:ids[2]});
    const op=z.uuid().parse(ids[3]);
    if(dnsOperationComment(op,ownership)!==comment)return null;
    return {...ownership,op};
  }catch{return null;}
}
const signature = (row: z.infer<typeof record>) =>
  JSON.stringify([
    row.name,
    row.type,
    ipaddr.parse(row.content).toString(),
    row.ttl,
    row.proxied,
  ]);
// Only a trusted adapter supplies marked IDs. These are evidence, not ownership
// authorization: the executor must also hold the stored intent and current grant.
export function reconcileDNSCreation(
  rawDesired: unknown,
  rawRecords: unknown,
  markedIds: ReadonlySet<string>,
) {
  const desired = dnsCreationSchema.parse(rawDesired),
    current = z.array(record).max(1000).parse(rawRecords);
  const name = desired[0].name;
  if (
    desired.some((row) => row.name !== name) ||
    new Set(current.map((row) => row.id)).size !== current.length ||
    current.some((row) => row.name !== name)
  )
    throw new Error("invalid DNS recovery snapshot");
  const expected = desired.map((row) =>
    signature({ ...row, id: "expected", version: "expected" }),
  );
  if (new Set(expected).size !== expected.length)
    throw new Error("duplicate DNS creation intent");
  const remaining = new Set(expected),
    matched: z.infer<typeof record>[] = [];
  let conflict = false;
  for (const row of current) {
    if (markedIds.has(row.id)) {
      if (
        !["A", "AAAA"].includes(row.type) ||
        (row.type === "A"
          ? !z.ipv4().safeParse(row.content).success
          : !z.ipv6().safeParse(row.content).success) ||
        !remaining.delete(signature(row))
      )
        conflict = true;
      else matched.push(row);
    } else if (
      ["A", "AAAA", "CNAME", "NS", "DNAME", "HTTPS", "SVCB"].includes(row.type)
    )
      conflict = true;
  }
  if ([...markedIds].some((id) => !current.some((row) => row.id === id)))
    conflict = true;
  // Missing records cannot prove a timed-out request was not committed. Never
  // resubmit solely because a read currently sees nothing or only a partial set.
  if (conflict) return { state: "conflict" as const, records: [] };
  if (remaining.size) return { state: "unconfirmed" as const, records: [] };
  return {
    state: "confirmed" as const,
    records: matched.sort((a, b) => a.id.localeCompare(b.id)),
  };
}
