import { CloudflareDNS } from "../adapters/cloudflare-dns.ts";
import { planDNSChanges } from "../domain/dns-change-plan.ts";
import { dnsCreationSchema } from "../domain/dns-creation-recovery.ts";

// The repository owns leases, current authorization and durable intent. This
// executor cannot infer permission from a provider comment or retry a write.
export type SiteDNSExecution = {
  id: string;
  name: string;
  zone_id: string;
  zone_name: string;
  state: "pending" | "submitting" | "unconfirmed";
  ipv4: string[];
  ipv6: string[];
  intent: unknown;
  authority_fingerprint?: string | null;
};
type Provider = Pick<
  CloudflareDNS,
  "authoritySnapshot" | "records" | "submit" | "recoverCreation"
>;
export async function executeSiteDNSCreation(
  task: SiteDNSExecution,
  provider: Provider,
  persistAndClaim: (
    intent: unknown,
    authorityFingerprint: string,
  ) => Promise<boolean>,
  authorizeRecovery: () => Promise<boolean>,
) {
  const authority = await provider.authoritySnapshot(task.name);
  if (authority.state !== "eligible")
    return { state: "conflict" as const, records: [] };
  if (
    task.state !== "pending" &&
    task.authority_fingerprint &&
    task.authority_fingerprint !== authority.fingerprint
  )
    return { state: "conflict" as const, records: [] };
  let desired = task.intent;
  if (task.state === "pending") {
    const plan = await planDNSChanges({
      zone_id: task.zone_id,
      zone_name: task.zone_name,
      name: task.name,
      ipv4: task.ipv4,
      ipv6: task.ipv6,
      ttl: 300,
      current: await provider.records(task.name),
      managed: [],
    });
    if (
      plan.state !== "changes" ||
      plan.changes.some((c) => c.action !== "create")
    )
      return { state: "conflict" as const, records: [] };
    desired = dnsCreationSchema.parse(
      plan.changes.map((c) => ("after" in c ? c.after : null)),
    );
    if (!(await persistAndClaim(desired, authority.fingerprint)))
      return { state: "superseded" as const, records: [] };
    try {
      await provider.submit(task.name, plan.changes, task.id);
    } catch {
      /* Submission may have committed. Only read-only recovery follows. */
    }
  }
  const intent = dnsCreationSchema.parse(desired);
  if (intent.some((record) => record.name !== task.name))
    throw new Error("invalid DNS task intent");
  if (!(await authorizeRecovery()))
    return { state: "superseded" as const, records: [] };
  return provider.recoverCreation(task.name, task.id, intent);
}
