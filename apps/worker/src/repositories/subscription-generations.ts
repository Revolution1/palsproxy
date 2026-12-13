import type { ManagedGuard } from "./managed-sources.ts";
import { ManagedSourceRepository } from "./managed-sources.ts";
import { SourceRepository } from "./sources.ts";
import { sourceReadGuards } from "./source-read-guards.ts";

import { SubscriptionRepository } from "./subscriptions.ts";
import type { GenerationPrincipal, Principal } from "../services/principal.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";

export type GenerationState = {
  subscription_id: string;
  status: "pending" | "succeeded" | "failed";
  checked_revision: number | null;
  checked_at: string | null;
  error_code: string | null;
  node_count: number | null;
  fingerprint: string | null;
  output_ciphertext: string | null;
  last_success_at: string | null;
};
export type GenerationEventRow = {
  sequence: number;
  configuration_revision: number;
  status: "succeeded" | "failed";
  node_count: number | null;
  node_changes: string | null;
  error_code: string | null;
  created_at: string;
};
export type GenerationResult = {
  status: "succeeded" | "failed";
  error_code: string | null;
  node_count: number | null;
  fingerprint: string | null;
  output_ciphertext: string | null;
  node_changes: { added: number; removed: number; renamed: number } | null;
};
export type GenerationChecks = {
  sources: { id: string; revision: number }[];
  managed: ManagedGuard[];
};
export class SubscriptionGenerationRepository extends SubscriptionRepository {
  snapshot(p: GenerationPrincipal) {
    return this.getOwned(p.id, p.subscription_id);
  }
  async read(p: Principal, id: string, revision: number, cursor: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      ...this.subscriptionGuard(p.id, id, revision),
      this.statement(
        "SELECT status,checked_revision,checked_at,last_success_at,lease_until,lease_revision,requested_at,requested_revision FROM subscription_generation_state WHERE subscription_id=?",
        id,
      ),
      this.statement(
        "SELECT sequence,configuration_revision,status,node_count,node_changes,error_code,created_at FROM subscription_generations WHERE subscription_id=? AND sequence<? ORDER BY sequence DESC LIMIT 51",
        id,
        cursor ? Number(cursor) : Number.MAX_SAFE_INTEGER,
      ),
    ]);
    return {
      state: result.at(-2)!.results[0] as
        | {
            status: string;
            checked_revision: number | null;
            checked_at: string | null;
            last_success_at: string | null;
            lease_until: number;
            lease_revision: number | null;
            requested_at: string | null;
            requested_revision: number | null;
          }
        | undefined,
      items: result.at(-1)!.results as GenerationEventRow[],
    };
  }
  async request(
    p: Principal,
    id: string,
    revision: number,
    requestedAt: string,
    requestId: string,
  ) {
    const guard = crypto.randomUUID();
    await this.write(
      p,
      "subscription.generation_requested",
      id,
      [
        ...this.subscriptionGuard(p.id, id, revision),
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM subscriptions WHERE id=? AND owner_id=? AND status='active') THEN 1 ELSE 0 END",
          guard,
          id,
          p.id,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          "INSERT INTO subscription_generation_state(subscription_id,due_at,requested_at,requested_revision) VALUES(?,0,?,?) ON CONFLICT(subscription_id) DO UPDATE SET due_at=0,requested_at=excluded.requested_at,requested_revision=excluded.requested_revision,lease_until=CASE WHEN lease_revision=excluded.requested_revision THEN lease_until ELSE 0 END,lease_token=CASE WHEN lease_revision=excluded.requested_revision THEN lease_token ELSE NULL END",
          id,
          requestedAt,
          revision,
        ),
        this.statement(
          "INSERT INTO subscription_generation_requests(id,subscription_id,configuration_revision,created_at) VALUES(?,?,?,?)",
          requestId,
          id,
          revision,
          requestedAt,
        ),
      ],
      requestId,
    );
  }
  async initialize() {
    await this.statement(
      "INSERT OR IGNORE INTO subscription_generation_state(subscription_id) SELECT s.id FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.status='active' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM subscription_generation_state g WHERE g.subscription_id=s.id) ORDER BY s.id LIMIT 100",
    ).run();
  }
  async claim(limit = 5, requestedId?: string, requestedOnly = false): Promise<GenerationPrincipal[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 5)
      throw new AppError("invalid_input", 400, "任务数量无效。");
    const now = nowSeconds();
    const rows = await this.statement(
      "SELECT s.id,s.owner_id,s.revision,m.role FROM subscription_generation_state g JOIN subscriptions s ON s.id=g.subscription_id JOIN members m ON m.id=s.owner_id WHERE g.due_at<=? AND g.lease_until<=? AND s.status='active' AND m.status='active' AND (? IS NULL OR s.id=?) AND (?=0 OR (g.requested_at IS NOT NULL AND g.requested_revision=s.revision)) ORDER BY g.due_at,s.id LIMIT ?",
      now,
      now,
      requestedId ?? null,
      requestedId ?? null,
      requestedOnly || requestedId !== undefined ? 1 : 0,
      limit,
    ).all<{
      id: string;
      owner_id: string;
      revision: number;
      role: GenerationPrincipal["role"];
    }>();
    const claimed: GenerationPrincipal[] = [];
    for (const row of rows.results) {
      const token = crypto.randomUUID();
      // Lease admission and daily accounting commit together. Concurrent schedulers
      // cannot oversubscribe the site or charge an unsuccessful claim.
      const result = await this.db.batch([
        this.statement(
          `UPDATE subscription_generation_state SET lease_token=?,lease_revision=?,lease_until=?
           WHERE subscription_id=? AND due_at<=? AND lease_until<=?
           AND (?=0 OR (requested_at IS NOT NULL AND requested_revision=?))
           AND EXISTS(SELECT 1 FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.id=subscription_id AND s.revision=? AND s.status='active' AND m.status='active')
           AND (SELECT COUNT(*) FROM subscription_generation_state WHERE lease_until>?)<(SELECT concurrent_builds FROM usage_policy WHERE id=1)
           AND COALESCE((SELECT admitted FROM usage_daily WHERE day=CAST(unixepoch()/86400 AS INTEGER) AND metric='builds'),0)<(SELECT daily_builds FROM usage_policy WHERE id=1)
           RETURNING subscription_id`,
          token,
          row.revision,
          now + 120,
          row.id,
          now,
          now,
          requestedOnly || requestedId !== undefined ? 1 : 0,
          row.revision,
          row.revision,
          now,
        ),
        this.statement(
          `INSERT INTO usage_daily(day,metric,admitted)
           SELECT CAST(unixepoch()/86400 AS INTEGER),'builds',1 WHERE changes()=1
           ON CONFLICT(day,metric) DO UPDATE SET admitted=admitted+1`,
        ),
      ]);
      if (result[0].results.length)
        claimed.push({
          kind: "subscription_generation",
          id: row.owner_id,
          role: row.role,
          subscription_id: row.id,
          subscription_revision: row.revision,
          lease_token: token,
        });
    }
    return claimed;
  }
  async discard(p: GenerationPrincipal) {
    // An obsolete worker may release only its own lease, never its replacement's.
    await this.statement(
      "UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=? AND lease_token=?",
      p.subscription_id,
      p.lease_token,
    ).run();
    return false;
  }
  async current(p: GenerationPrincipal) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        "SELECT * FROM subscription_generation_state WHERE subscription_id=?",
        p.subscription_id,
      ),
    ]);
    return result.at(-1)!.results[0] as GenerationState;
  }
  private pinnedGuards(p: GenerationPrincipal) {
    const guard = crypto.randomUUID();
    const stages = ["template", "script"]
      .map(
        (kind) =>
          `(s.${kind}_recipe_id IS NULL OR EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=s.${kind}_recipe_id AND r.owner_id=s.owner_id AND v.version=s.${kind}_version))`,
      )
      .join(" AND ");
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=? AND s.owner_id=? AND ${stages}) THEN 1 ELSE 0 END`,
        guard,
        p.subscription_id,
        p.id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async finish(
    p: GenerationPrincipal,
    result: GenerationResult,
    checks?: GenerationChecks,
  ) {
    const now = new Date().toISOString();
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...(checks
          ? [
              ...sourceReadGuards(
                new SourceRepository(this.db),
                p,
                checks.sources,
              ),
              ...checks.managed.flatMap((g) =>
                new ManagedSourceRepository(this.db).currentGuard(p, g),
              ),
            ]
          : []),
        ...(result.status === "succeeded" ? this.pinnedGuards(p) : []),
        this.statement(
          `INSERT INTO subscription_generations(subscription_id,configuration_revision,status,node_count,node_changes,error_code,created_at,task_id)
          SELECT ?,?,?,?,?,?,?,? FROM subscription_generation_state g WHERE g.subscription_id=? AND (g.requested_at IS NOT NULL OR g.checked_revision IS NULL OR g.status<>? OR COALESCE(g.error_code,'')<>COALESCE(?,'') OR (?='succeeded' AND COALESCE(g.fingerprint,'')<>COALESCE(?,'')))`,
          p.subscription_id,
          p.subscription_revision,
          result.status,
          result.node_count,
          result.node_changes ? JSON.stringify(result.node_changes) : null,
          result.error_code,
          now,
          p.lease_token,
          p.subscription_id,
          result.status,
          result.error_code,
          result.status,
          result.fingerprint,
        ),
        // Record only an actual history insertion. Unchanged scheduled checks remain quiet.
        this.statement(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,task_id,resource_revision) SELECT ?,?,CASE WHEN st.requested_at IS NOT NULL THEN ? ELSE ? END,?,?,?,g.task_id,g.configuration_revision FROM subscription_generations g JOIN subscription_generation_state st ON st.subscription_id=g.subscription_id WHERE g.task_id=? AND g.subscription_id=?",
          p.lease_token,
          p.id,
          "subscription.generation_" + result.status,
          "subscription.automatic_generation_" + result.status,
          p.subscription_id,
          now,
          result.error_code,
          p.lease_token,
          p.subscription_id,
        ),
        this.statement(
          "UPDATE subscription_generation_requests SET generation_sequence=(SELECT sequence FROM subscription_generations WHERE task_id=? AND subscription_id=?) WHERE subscription_id=? AND configuration_revision=? AND generation_sequence IS NULL AND EXISTS(SELECT 1 FROM subscription_generations WHERE task_id=?)",
          p.lease_token,
          p.subscription_id,
          p.subscription_id,
          p.subscription_revision,
          p.lease_token,
        ),
        this.statement(
          `UPDATE subscription_generation_state SET checked_revision=?,checked_at=?,status=?,error_code=?,node_count=?,fingerprint=CASE WHEN ?='succeeded' THEN ? ELSE fingerprint END,output_ciphertext=CASE WHEN ?='succeeded' THEN ? ELSE output_ciphertext END,last_success_at=CASE WHEN ?='succeeded' THEN ? ELSE last_success_at END,due_at=?,lease_token=NULL,lease_revision=NULL,lease_until=0,requested_at=NULL,requested_revision=NULL WHERE subscription_id=?`,
          p.subscription_revision,
          now,
          result.status,
          result.error_code,
          result.node_count,
          result.status,
          result.fingerprint,
          result.status,
          result.output_ciphertext,
          result.status,
          now,
          result.error_code === "usage_budget_exceeded"
            ? (Math.floor(nowSeconds() / 86400) + 1) * 86400
            : nowSeconds() + 300,
          p.subscription_id,
        ),
      ]);
      return true;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        return this.discard(p);
      throw error;
    }
  }
}
