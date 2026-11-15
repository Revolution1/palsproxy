import type { CloudflareDNS } from "../adapters/cloudflare-dns.ts";
import { dnsChangeInputSchema } from "../domain/dns-change-plan.ts";
import { z } from "@palsproxy/contracts";
const recordsSchema = z
  .array(dnsChangeInputSchema.shape.current.element)
  .min(1)
  .max(32);
type Provider = Pick<CloudflareDNS, "records" | "submit" | "recoverMutation">;
/** Cleanup never adopts records by prefix and never resubmits an unknown write. */
export async function executeSiteDNSCleanup(
  task: {
    name: string;
    creationId: string;
    cleanupId: string;
    records: unknown;
    submitted: boolean;
  },
  provider: Provider,
  claim: () => Promise<boolean>,
) {
  const records = recordsSchema.parse(task.records);
  if (records.some((r) => r.name !== task.name))
    throw new Error("invalid cleanup binding");
  const intent = {
    name: task.name,
    managed: records,
    changes: records.map((before) => ({ action: "delete" as const, before })),
  };
  if (!task.submitted) {
    const current = await provider.records(task.name);
    const observed = records.filter((record) =>
      current.some((row) => row.id === record.id),
    );
    if (
      current.some(
        (row) =>
          records.some((saved) => saved.id === row.id) &&
          !records.some((saved) =>
            [
              "id",
              "name",
              "type",
              "content",
              "ttl",
              "proxied",
              "version",
            ].every(
              (key) =>
                saved[key as keyof typeof saved] ===
                row[key as keyof typeof row],
            ),
          ),
      )
    )
      return { state: "conflict" as const, records: [] };
    if (!observed.length) return { state: "confirmed" as const, records: [] };
    if (!(await claim())) return { state: "superseded" as const, records: [] };
    try {
      await provider.submit(
        task.name,
        observed.map((before) => ({ action: "delete" as const, before })),
        task.cleanupId,
      );
    } catch {
      /* Read-only recovery follows ambiguous writes. */
    }
  }
  return provider.recoverMutation(task.name, task.cleanupId, intent);
}
