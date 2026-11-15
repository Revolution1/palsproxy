import { validateDistributionRecord } from "./source-delivery-validation.ts";
import type { DeliveryAuthorization } from "./delivery-authorization.ts";
import { SubscriptionRepository } from "./subscriptions.ts";

import {
  ManagedSourceRepository,
  type ManagedGuard,
} from "./managed-sources.ts";
import type { LimitGroup } from "./distribution.ts";
import { SourceUsageReader } from "./source-usage-reader.ts";
import type { Principal, DeliveryPrincipal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

/** Internal transaction boundary. Call only after rendering the final output. */
export class SourceUsageRepository extends SourceUsageReader {
  async recordDistribution(
    p: DeliveryPrincipal,
    sources: { id: string; revision: number }[],
    admission: { revision: number; groups: LimitGroup[] },
    now: number,
    managed: ManagedGuard[] = [],
    authorization?: DeliveryAuthorization,
  ) {
    validateDistributionRecord(p, sources, admission, now, managed);
    const managedById = new Map(managed.map((g) => [g.source_id, g]));
    const managedRepository = new ManagedSourceRepository(this.db);
    const statements = [
      ...this.principalGuard(p),
      ...(authorization
        ? [
            ...this.principalGuard(authorization.principal),
            ...new SubscriptionRepository(this.db).keyGuard(
              authorization.principal,
              "subscriptions:links",
              authorization.subscription_id,
            ),
            ...new SubscriptionRepository(this.db).subscriptionGuard(
              authorization.principal.id,
              authorization.subscription_id,
              authorization.revision,
            ),
          ]
        : []),
      ...(sources.length > managed.length
        ? this.accountGuard(admission.revision)
        : []),
      ...admission.groups.flatMap((g) => this.groupGuard(g)),
    ];
    const access = this.access(p);
    for (const source of sources) {
      const guard = crypto.randomUUID();
      const managedGuard = managedById.get(source.id);
      if (managedGuard)
        statements.push(...managedRepository.currentGuard(p, managedGuard));
      else
        statements.push(
          this.statement(
            `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s JOIN members m ON m.id=s.owner_id JOIN source_limit_bindings b ON b.source_id=s.id WHERE s.id=? AND s.revision=? AND s.kind<>'managed' AND s.status='active' AND s.distribution_paused=0 AND s.deleted_at IS NULL AND b.group_id IN (SELECT value FROM json_each(?)) AND ${access.sql}) THEN 1 ELSE 0 END`,
            guard,
            source.id,
            source.revision,
            JSON.stringify(admission.groups.map((g) => g.id)),
            ...access.args,
          ),
          this.statement(
            "DELETE FROM auth_transaction_guards WHERE id=?",
            guard,
          ),
        );
      statements.push(
        this.statement(
          `INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count) VALUES(?,?,?,?,1) ON CONFLICT(source_id,member_id) DO UPDATE SET first_distributed_at=MIN(first_distributed_at,excluded.first_distributed_at),last_distributed_at=MAX(last_distributed_at,excluded.last_distributed_at),distribution_count=distribution_count+1`,
          source.id,
          p.id,
          now,
          now,
        ),
      );
    }
    if (p.kind === "subscription") {
      statements.push(
        p.subscription_link_id && p.subscription_link_id !== "default"
          ? this.statement(
              "UPDATE subscription_links SET last_download_at=MAX(COALESCE(last_download_at,0),?) WHERE id=? AND subscription_id=?",
              now,
              p.subscription_link_id,
              p.subscription_id,
            )
          : this.statement(
              "UPDATE subscriptions SET default_link_last_download_at=MAX(COALESCE(default_link_last_download_at,0),?) WHERE id=?",
              now,
              p.subscription_id,
            ),
      );
    }
    try {
      await this.db.batch(statements);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "来源权限或分发策略已改变，请重试。",
        );
      throw error;
    }
  }
}
