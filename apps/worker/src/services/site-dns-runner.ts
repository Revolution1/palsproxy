import {PgSiteDNS} from "../repositories/postgres/site-dns.ts";
import { executeSiteDNSUpdate } from "./site-dns-update.ts";
import { executeSiteDNSCleanup } from "./site-dns-cleanup.ts";
import ipaddr from "ipaddr.js";
import type { Bindings } from "../types.ts";
import { siteDNSConfig } from "../domain/site-dns.ts";
import { CloudflareDNS } from "../adapters/cloudflare-dns.ts";
import { SiteDNSRepository } from "../repositories/site-dns.ts";
import { executeSiteDNSCreation } from "./site-dns-execution.ts";
export class SiteDNSRunner {
  private env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async runPending(limit = 10) {
    const config = siteDNSConfig(this.env);
    if (!config) return;
    const repo = this.env.DATABASE_PROVIDER==="postgres"?new PgSiteDNS(this.env):new SiteDNSRepository(this.env.DB);
    for (const task of await repo.cleanupCandidates(
      config.instance,
      config.zone_id,
      limit,
    )) {
      try {
        await repo.attempted(task);
        if (task.zone_name !== config.zone_name) continue;
        const cleanupId = task.cleanup_id ?? crypto.randomUUID();
        const provider = new CloudflareDNS({
          token: this.env.SITE_DNS_TOKEN!,
          zone_id: task.zone_id,
          zone_name: task.zone_name,
          names: [task.name],
          ownership: {
            instance: task.instance_id,
            node: task.node_id,
            binding: task.binding_id,
          },
        });
        const result = await executeSiteDNSCleanup(
          {
            name: task.name,
            creationId: task.binding_id,
            cleanupId,
            records: JSON.parse(task.records),
            submitted: task.state === "cleaning",
          },
          provider,
          async () => {
            const claimed = await repo.claimCleanup(
              task.node_id,
              task.revision,
              cleanupId,
            );
            if (claimed) task.revision++;
            return claimed;
          },
        );
        if (result.state !== "superseded")
          await repo.finishCleanup(
            task.node_id,
            task.revision,
            result.state === "confirmed"
              ? "cleaned"
              : result.state === "conflict"
                ? "conflict"
                : "cleaning",
          );
      } catch {
        /* Keep original records and operation identity for recovery. */
      }
    }
    for (const task of await repo.pending(config.instance, config.zone_id, limit)) {
      try {
        await repo.attempted(task);
        if (task.zone_name !== config.zone_name) continue;
        if (task.state !== "submitting" && task.state !== "unconfirmed") {
          if (![...task.ipv4, ...task.ipv6].length) continue;
          if (
            [...task.ipv4, ...task.ipv6].some(
              (address) => ipaddr.process(address).range() !== "unicast",
            )
          )
            continue;
        }
        if ((task.state as string) === "waiting_address") {
          if (!await repo.activate(task)) continue;
          task.state = "pending";
          task.revision++;
        }
        const provider = new CloudflareDNS({
          token: this.env.SITE_DNS_TOKEN!,
          zone_id: task.zone_id,
          zone_name: task.zone_name,
          names: [task.name],
          ownership: {
            instance: task.instance_id,
            node: task.node_id,
            binding: task.binding_id,
          },
        });
        const result =
          task.operation_kind === "update"
            ? await executeSiteDNSUpdate(
                {
                  ...task,
                  records: JSON.parse(task.records),
                  submitted: task.state !== "pending",
                },
                provider,
                async (intent) => {
                  const claimed = await repo.claimUpdate(task, intent);
                  if (claimed) task.revision++;
                  return claimed;
                },
              )
            : await executeSiteDNSCreation(
                task,
                provider,
                async (intent, fingerprint) => {
                  const claimed = await repo.claim(task, intent, fingerprint);
                  if (claimed) task.revision++;
                  return claimed;
                },
                () => repo.authorized(task),
              );
        if (result.state !== "superseded")
          await repo.finish(
            task,
            result.state === "confirmed" ? "configured" : result.state,
            result.records,
          );
      } catch {
        /* Keep durable state for a later read-only recovery; never log credentials. */
      }
    }
  }
}
