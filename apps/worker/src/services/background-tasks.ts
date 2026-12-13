import { PgStorageRetention } from "../repositories/postgres/storage-retention.ts";
import { PgMachineHistory } from "../repositories/postgres/machine-history.ts";
import { withDatabaseBudget } from "../database/budget.ts";
import { databaseConfig } from "../database/config.ts";
import { retentionBudgetCeiling } from "../domain/storage-retention.ts";
import { StorageRetentionRepository } from "../repositories/storage-retention.ts";
import { dispatchSiteCertificates } from "./site-certificate-dispatch.ts";
import { SiteDNSRunner } from "./site-dns-runner.ts";
import { CertificateRenewalsService } from "./certificate-renewals.ts";
import { CertificateWorkflowRunner } from "./certificate-workflow-runner.ts";
import { SubscriptionGenerationService } from "./subscription-generation.ts";
import { ResourceHistoryRepository } from "../repositories/resource-history.ts";
import type { ScheduledController } from "@cloudflare/workers-types";
import type { Bindings } from "../types.ts";
import { SourceService } from "./sources.ts";
import { sourceRefreshStore } from "../repositories/source-refresh-store.ts";
import {
  backgroundLane,
  maintenanceTask,
} from "../domain/background-schedule.ts";

export async function runBackgroundTask(
  controller: Pick<ScheduledController, "cron" | "scheduledTime">,
  env: Bindings,
) {
  const pool =
    backgroundLane(controller.cron, env) === "maintenance" &&
    maintenanceTask(controller.scheduledTime, env) === "retention"
      ? "retention"
      : "ordinary";
  return withDatabaseBudget(env, pool, (scoped) => runTask(controller, scoped));
}
async function runTask(
  controller: Pick<ScheduledController, "cron" | "scheduledTime">,
  env: Bindings,
) {
  const limits = databaseConfig(env).limits;
  switch (backgroundLane(controller.cron, env)) {
    case "certificates":
      await new CertificateWorkflowRunner(env).runPending(
        limits.background_batch_size,
      );
      return;
    case "dns":
      await new SiteDNSRunner(env).runPending(limits.background_batch_size);
      await dispatchSiteCertificates(env, limits.background_batch_size);
      return;
    case "subscriptions":
      await new SubscriptionGenerationService(env).runPending(
        limits.background_batch_size,
        { requestedOnly: true },
      );
      return;
    case "maintenance":
      switch (maintenanceTask(controller.scheduledTime, env)) {
        case "sources": {
          const schedules = sourceRefreshStore(env);
          await schedules.invalidateExpired(
            Math.floor(Date.now() / 1000),
            limits.background_batch_size,
          );
          await schedules.dispatchDue(undefined, limits.background_batch_size);
          await SourceService.runPendingSyncs(
            env,
            limits.background_batch_size,
          );
          return;
        }
        case "renewals":
          await new CertificateRenewalsService(env).runPending(
            limits.background_batch_size,
          );
          return;
        case "retention":
          // Set-based bounded deletes; no Worker loop for each thousand rows.
          await (
            env.DATABASE_PROVIDER === "postgres"
              ? new PgMachineHistory(env)
              : new ResourceHistoryRepository(env.DB)
          ).prune(Date.now(), limits.heartbeat_delete_batch_rows);
          await (
            env.DATABASE_PROVIDER === "postgres"
              ? new PgStorageRetention(env)
              : new StorageRetentionRepository(env.DB)
          ).run(
            Date.now(),
            retentionBudgetCeiling(env.DEPLOYMENT_RESOURCE_PROFILE),
            limits,
          );
      }
  }
}
