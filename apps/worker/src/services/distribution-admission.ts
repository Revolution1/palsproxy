import { reservePgDistribution } from "../repositories/postgres/distribution-admission.ts";
import type { Bindings } from "../types.ts";
import type { DeliveryPrincipal } from "./principal.ts";
import {
  DistributionRepository,
  effectivePolicy,
  type LimitGroup,
} from "../repositories/distribution.ts";
import { secretDigest } from "../crypto/secrets.ts";
import { canonicalIP } from "./client-ip.ts";
import { nowSeconds } from "./auth.ts";
import { AppError } from "./errors.ts";
export type DistributionCandidate = { id: string; revision: number };
export type Admission = {
  guard: { revision: number; groups: LimitGroup[] };
  accepted_ids: string[];
  omitted: { source_id: string; reason: "ip_limit" | "ip_unavailable" }[];
};
export class DistributionAdmission {
  private d1Repo?: DistributionRepository;
  get repo() {
    return (this.d1Repo ??= new DistributionRepository(this.env.DB));
  }
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async reserve(
    p: DeliveryPrincipal,
    candidates: DistributionCandidate[],
    rawIP: string | undefined,
    now = nowSeconds(),
  ): Promise<Admission> {
    if ((p as { kind: string }).kind === "subscription_generation")
      throw new AppError("forbidden", 403, "自动检查不能分发节点。");
    if (
      !candidates.length ||
      candidates.length > 50 ||
      candidates.some(
        (c) => !Number.isSafeInteger(c.revision) || c.revision < 1,
      ) ||
      new Set(candidates.map((c) => c.id)).size !== candidates.length
    )
      throw new AppError("invalid_input", 400, "来源选择无效。");
    const ip = canonicalIP(rawIP);
    const key = ip
      ? await secretDigest(
          this.env.DATA_ENCRYPTION_KEY,
          JSON.stringify(["distribution-ip-v2", ip]),
        )
      : undefined;
    if (this.env.DATABASE_PROVIDER === "postgres")
      return reservePgDistribution(this.env, p, candidates, key, now);
    const bindings = await this.repo.groupsForSources(
      candidates.map((c) => c.id),
    );
    if (bindings.length !== candidates.length)
      throw new AppError("not_found", 404, "来源不存在。");
    const bySource = new Map(bindings.map((b) => [b.source_id, b.group.id]));
    const graph = await this.repo.accountGraph([...bySource.values()]);
    const statements = [
      ...this.repo.principalGuard(p),
      ...this.repo.accountGuard(graph.revision),
    ];
    const access = this.repo.access(p);
    for (const c of candidates) {
      const guard = crypto.randomUUID();
      statements.push(
        this.repo.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s JOIN members m ON m.id=s.owner_id JOIN source_limit_bindings b ON b.source_id=s.id WHERE s.id=? AND s.revision=? AND s.status='active' AND s.distribution_paused=0 AND s.deleted_at IS NULL AND b.group_id=? AND ${access.sql}) THEN 1 ELSE 0 END`,
          guard,
          c.id,
          c.revision,
          bySource.get(c.id)!,
          ...access.args,
        ),
        this.repo.statement(
          "DELETE FROM auth_transaction_guards WHERE id=?",
          guard,
        ),
      );
    }
    const offsets = new Map<string, number>();
    const rootToAccount = new Map<string, string>();
    for (const [root, groups] of graph.accounts) {
      const account = groups[0].id;
      rootToAccount.set(root, account);
      if (offsets.has(account)) continue;
      const ids = JSON.stringify(groups.map((g) => g.id)),
        policy = effectivePolicy(groups);
      for (const g of groups) statements.push(...this.repo.groupGuard(g));
      statements.push(
        this.repo.statement(
          "DELETE FROM source_ip_issues WHERE group_id IN (SELECT value FROM json_each(?)) AND last_issued_at<=?",
          ids,
          now - 604800,
        ),
      );
      // One canonical ledger entry per connected account. The union retains histories across linked groups.
      if (key)
        statements.push(
          this.repo.statement(
            `INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) SELECT ?,?,? WHERE ?=0 OR (SELECT COUNT(DISTINCT ip_key) FROM source_ip_issues WHERE group_id IN (SELECT value FROM json_each(?)) AND last_issued_at>?)<? OR EXISTS(SELECT 1 FROM source_ip_issues WHERE group_id IN (SELECT value FROM json_each(?)) AND ip_key=? AND last_issued_at>?) ON CONFLICT(group_id,ip_key) DO UPDATE SET last_issued_at=MAX(last_issued_at,excluded.last_issued_at)`,
            account,
            key,
            now,
            policy.enabled ? 1 : 0,
            ids,
            now - policy.window_seconds,
            policy.max_unique_ips,
            ids,
            key,
            now - policy.window_seconds,
          ),
        );
      offsets.set(account, statements.length);
      statements.push(
        this.repo.statement(
          "SELECT CASE WHEN ?=0 OR EXISTS(SELECT 1 FROM source_ip_issues WHERE group_id=? AND ip_key=? AND last_issued_at>=?) THEN 1 ELSE 0 END AS admitted",
          policy.enabled ? 1 : 0,
          account,
          key ?? "",
          now,
        ),
      );
    }
    try {
      const results = await this.repo.db.batch(statements),
        accepted_ids: string[] = [],
        omitted: Admission["omitted"] = [];
      for (const c of candidates) {
        const account = rootToAccount.get(bySource.get(c.id)!)!;
        const row = results[offsets.get(account)!].results[0] as {
          admitted: number;
        };
        if (row.admitted) accepted_ids.push(c.id);
        else
          omitted.push({
            source_id: c.id,
            reason: ip ? "ip_limit" : "ip_unavailable",
          });
      }
      return {
        accepted_ids,
        omitted,
        guard: {
          revision: graph.revision,
          groups: [
            ...new Map(
              [...graph.accounts.values()].flat().map((g) => [g.id, g]),
            ).values(),
          ],
        },
      };
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "来源权限、账户关联或限制已改变，请重新验证。",
        );
      throw error;
    }
  }
}
