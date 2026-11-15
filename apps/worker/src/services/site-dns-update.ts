import type { CloudflareDNS } from "../adapters/cloudflare-dns.ts";
import {
  planDNSChanges,
  dnsChangeInputSchema,
} from "../domain/dns-change-plan.ts";
import { parseDNSMutation } from "../domain/dns-mutation-recovery.ts";
type Provider = Pick<
  CloudflareDNS,
  "records" | "authoritySnapshot" | "submit" | "recoverMutation"
>;
export async function executeSiteDNSUpdate(
  task: {
    name: string;
    zone_id: string;
    zone_name: string;
    id: string;
    records: unknown;
    ipv4: string[];
    ipv6: string[];
    submitted: boolean;
    intent: unknown;
  },
  provider: Provider,
  claim: (intent: unknown) => Promise<boolean>,
) {
  const authority = await provider.authoritySnapshot(task.name);
  if (authority.state !== "eligible")
    return { state: "conflict" as const, records: [] };
  let intent = task.intent;
  if (!task.submitted) {
    const plan = await planDNSChanges({
      zone_id: task.zone_id,
      zone_name: task.zone_name,
      name: task.name,
      ipv4: task.ipv4,
      ipv6: task.ipv6,
      ttl: 300,
      current: await provider.records(task.name),
      managed: task.records,
    });
    if (plan.state === "unchanged")
      return {
        state: "confirmed" as const,
        records: dnsChangeInputSchema.shape.managed.parse(task.records),
      };
    if (plan.state !== "changes")
      return { state: "conflict" as const, records: [] };
    intent = parseDNSMutation({
      name: task.name,
      managed: task.records,
      changes: plan.changes,
    });
    if (!(await claim(intent)))
      return { state: "superseded" as const, records: [] };
    try {
      await provider.submit(task.name, plan.changes, task.id);
    } catch {
      /* Never repeat an ambiguous write. */
    }
  }
  return provider.recoverMutation(task.name, task.id, intent);
}
