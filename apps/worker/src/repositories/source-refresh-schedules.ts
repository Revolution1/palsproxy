import type { Principal } from "../services/principal.ts";
import type { SourceSyncJob } from "./source-sync.ts";
import type { DatabaseStatement } from "../database/port.ts";

import { keyPolicySchema, keyScopeSchema, z } from "@palsproxy/contracts";
import type {
  SourceRefreshActor,
  SourceRefreshAuthority,
} from "../services/source-actor.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";
import { AuthRepository } from "./auth.ts";

// Shared by the initial read and the final transaction guard.
const eligible = `
  FROM source_refresh_schedules r
  JOIN sources s ON s.id=r.source_id AND s.owner_id=r.owner_id
  JOIN members m ON m.id=r.owner_id
  LEFT JOIN api_keys k ON k.id=r.delegate_key_id
  WHERE r.status='active'
    AND s.kind='subscription_url' AND s.status='active'
    AND s.deleted_at IS NULL AND s.refresh_paused=0
    AND m.status='active' AND m.source_refresh_epoch=r.owner_epoch
    AND (r.delegate_key_id IS NULL OR (
      k.member_id=r.owner_id AND k.token_hash=r.delegate_key_hash
      AND k.revoked_at IS NULL AND k.expires_at>?
      AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='sources:write')
      AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.sources.existing_ids') WHERE value=r.source_id)
    ))
`;

const executable = `${eligible} AND r.source_id=? AND r.generation=?`;

export class SourceRefreshScheduleRepository extends AuthRepository {
  configure(
    p: Principal,
    sourceId: string,
    interval: number | null,
    now = nowSeconds(),
  ) {
    if (interval === null)
      return [
        this.statement(
          "UPDATE source_refresh_schedules SET status='disabled',next_run_at=NULL,generation=generation+1,blocked_reason=NULL,consecutive_failures=0,updated_at=? WHERE source_id=? AND owner_id=?",
          now,
          sourceId,
          p.id,
        ),
      ];
    return [
      this.statement(
        `INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,delegate_key_id,delegate_key_hash,next_run_at,updated_at)
       SELECT s.id,m.id,m.source_refresh_epoch,?,'active',?,?,CASE WHEN s.refresh_paused=0 THEN ? ELSE NULL END,?
       FROM sources s JOIN members m ON m.id=s.owner_id WHERE s.id=? AND s.owner_id=? AND s.kind='subscription_url' AND s.status='active' AND s.deleted_at IS NULL AND m.status='active'
       ON CONFLICT(source_id) DO UPDATE SET owner_epoch=excluded.owner_epoch,interval_seconds=excluded.interval_seconds,
         status='active',generation=source_refresh_schedules.generation+1,delegate_key_id=excluded.delegate_key_id,
         delegate_key_hash=excluded.delegate_key_hash,next_run_at=excluded.next_run_at,consecutive_failures=0,blocked_reason=NULL,updated_at=excluded.updated_at`,
        interval,
        p.kind === "key" ? p.key_id! : null,
        p.kind === "key" ? p.hash : null,
        now + interval,
        now,
        sourceId,
        p.id,
      ),
    ];
  }

  reconcile(sourceId: string) {
    const now = nowSeconds();
    return [
      this.statement(
        `UPDATE source_refresh_schedules SET
         next_run_at=CASE WHEN EXISTS(SELECT 1 ${eligible} AND r.source_id=?) THEN ?+interval_seconds ELSE NULL END,
         status=CASE WHEN EXISTS(SELECT 1 FROM sources WHERE id=? AND deleted_at IS NOT NULL) THEN 'disabled' ELSE status END,
         generation=generation+CASE WHEN EXISTS(SELECT 1 FROM sources WHERE id=? AND deleted_at IS NOT NULL) THEN 1 ELSE 0 END,
         consecutive_failures=0,updated_at=?
       WHERE source_id=? AND (status='active' OR EXISTS(SELECT 1 FROM sources WHERE id=? AND deleted_at IS NOT NULL))`,
        now,
        sourceId,
        now,
        sourceId,
        sourceId,
        now,
        sourceId,
        sourceId,
      ),
    ];
  }

  async dispatchDue(now = nowSeconds(), limit = 10) {
    const due = (
      await this.statement(
        `SELECT r.source_id,r.generation,s.revision ${eligible}
       AND r.next_run_at<=?
       AND NOT EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.source_id=r.source_id AND j.state IN ('queued','running'))
       ORDER BY r.next_run_at,r.source_id LIMIT ?`,
        now,
        now,
        limit,
      ).all<{ source_id: string; generation: number; revision: number }>()
    ).results;
    let queued = 0;
    for (const item of due) {
      const id = crypto.randomUUID();
      const result = await this.db.batch([
        this.statement(
          `INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,refresh_generation,created_at)
           SELECT ?,r.source_id,s.revision,'queued',r.generation,? ${executable}
           AND s.revision=? AND r.next_run_at<=?
           AND NOT EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.source_id=r.source_id AND j.state IN ('queued','running'))
           ON CONFLICT DO NOTHING`,
          id,
          now,
          now,
          item.source_id,
          item.generation,
          item.revision,
          now,
        ),
        this.statement(
          "UPDATE source_refresh_schedules SET last_attempt_at=?,updated_at=? WHERE source_id=? AND generation=? AND changes()=1",
          now,
          now,
          item.source_id,
          item.generation,
        ),
      ]);
      queued += result[0].meta.changes;
    }
    return { queued };
  }

  finish(job: SourceSyncJob, succeeded: boolean, blockedReason?: string) {
    if (job.refresh_generation == null) return [];
    const now = nowSeconds();
    return [
      this.statement(
        `UPDATE source_refresh_schedules SET
         status=?,blocked_reason=?,generation=generation+?,
         next_run_at=CASE WHEN ? THEN NULL WHEN ? THEN ?+interval_seconds
           ELSE ?+MIN(interval_seconds*(1 << MIN(consecutive_failures+1,16)),86400) END,
         consecutive_failures=CASE WHEN ? THEN 0 ELSE MIN(consecutive_failures+1,16) END,
         updated_at=?
       WHERE source_id=? AND generation=? AND status='active'
         AND EXISTS(SELECT 1 FROM sources s WHERE s.id=source_id AND s.revision=? AND s.status='active' AND s.deleted_at IS NULL AND s.refresh_paused=0)
         AND EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.id=? AND j.source_id=source_refresh_schedules.source_id
           AND j.refresh_generation=source_refresh_schedules.generation AND j.state='running' AND j.lease_token=? AND j.lease_until>?)`,
        blockedReason ? "blocked" : "active",
        blockedReason ?? null,
        blockedReason ? 1 : 0,
        blockedReason ? 1 : 0,
        succeeded ? 1 : 0,
        now,
        now,
        succeeded ? 1 : 0,
        now,
        job.source_id,
        job.refresh_generation,
        job.expected_revision + (succeeded ? 1 : 0),
        job.id,
        job.lease_token,
        now,
      ),
    ];
  }

  async actor(
    sourceId: string,
    generation: number,
  ): Promise<SourceRefreshActor> {
    const authority = await this.authority(sourceId, generation, nowSeconds());
    if (!authority)
      throw new AppError("revision_conflict", 409, "来源或委托已改变。");
    const result = await this.db.batch([
      ...this.authorityGuard(authority, nowSeconds()),
      this.statement(
        "SELECT k.id,k.token_hash,k.scopes,k.resource_policy FROM source_refresh_schedules r JOIN api_keys k ON k.id=r.delegate_key_id WHERE r.source_id=?",
        sourceId,
      ),
    ]);
    const key = result.at(-1)!.results[0] as
      | {
          id: string;
          token_hash: string;
          scopes: string;
          resource_policy: string;
        }
      | undefined;
    return {
      kind: "source_refresh",
      id: authority.owner_id,
      authority,
      ...(key
        ? {
            key: {
              key_id: key.id,
              hash: key.token_hash,
              scopes: z.array(keyScopeSchema).parse(JSON.parse(key.scopes)),
              policy: keyPolicySchema.parse(JSON.parse(key.resource_policy)),
            },
          }
        : {}),
    };
  }

  async commit(
    authority: SourceRefreshAuthority,
    statements: DatabaseStatement[],
    job?: SourceSyncJob,
  ) {
    try {
      await this.db.batch([
        ...this.authorityGuard(authority, nowSeconds()),
        ...statements,
        this.statement(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id,resource_revision) VALUES(?,?,?,?,?,?,?)",
          crypto.randomUUID(),
          authority.owner_id,
          "source.nodes_replaced",
          authority.source_id,
          new Date().toISOString(),
          job?.id ?? null,
          authority.revision + 1,
        ),
      ]);
    } catch (error) {
      if (
        String(error).includes("CHECK constraint failed") ||
        String(error).includes("UNIQUE constraint failed")
      )
        throw new AppError("revision_conflict", 409, "来源或委托已改变。");
      throw error;
    }
  }

  async authority(sourceId: string, generation: number, now: number) {
    const row = await this.statement(
      `SELECT r.source_id,r.owner_id,r.generation,r.owner_epoch,s.revision ${executable}`,
      now,
      sourceId,
      generation,
    ).first<Omit<SourceRefreshAuthority, "kind">>();
    return row ? { kind: "source_refresh" as const, ...row } : null;
  }

  authorityGuard(authority: SourceRefreshAuthority, now: number) {
    const id = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok)
         SELECT ?,CASE WHEN EXISTS(SELECT 1 ${executable}
           AND r.owner_id=? AND r.owner_epoch=? AND s.revision=?) THEN 1 ELSE 0 END`,
        id,
        now,
        authority.source_id,
        authority.generation,
        authority.owner_id,
        authority.owner_epoch,
        authority.revision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }

  jobAuthorityGuard(
    sourceId: string,
    generation: number,
    revision: number,
    now: number,
  ) {
    const id = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok)
         SELECT ?,CASE WHEN EXISTS(SELECT 1 ${executable}
           AND s.revision=?) THEN 1 ELSE 0 END`,
        id,
        now,
        sourceId,
        generation,
        revision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }

  async invalidateExpired(now: number, limit = 10) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 256)
      throw new Error("invalid schedule limit");
    if (!Number.isSafeInteger(now) || now < 0) {
      throw new Error("invalid schedule time");
    }
    const result = await this.db
      .prepare(
        `
      WITH invalid AS MATERIALIZED (
        SELECT r.source_id,
          CASE
            WHEN s.id IS NULL OR s.owner_id<>r.owner_id OR s.deleted_at IS NOT NULL
              OR s.kind<>'subscription_url' THEN 'source_unavailable'
            WHEN m.id IS NULL OR m.status<>'active' OR m.source_refresh_epoch<>r.owner_epoch
              THEN 'owner_inactive'
            WHEN r.delegate_key_id IS NOT NULL AND (
              k.id IS NULL OR k.member_id<>r.owner_id OR k.token_hash<>r.delegate_key_hash
              OR k.revoked_at IS NOT NULL OR k.expires_at<=?
              OR NOT EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='sources:write')
              OR NOT EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.sources.existing_ids') WHERE value=r.source_id)
            ) THEN 'delegation_invalid'
          END AS reason
        FROM source_refresh_schedules r
        LEFT JOIN sources s ON s.id=r.source_id
        LEFT JOIN members m ON m.id=r.owner_id
        LEFT JOIN api_keys k ON k.id=r.delegate_key_id
        WHERE r.status='active'
      )
      UPDATE source_refresh_schedules
      SET status='blocked',generation=generation+1,next_run_at=NULL,updated_at=?,
        blocked_reason=(SELECT reason FROM invalid WHERE invalid.source_id=source_refresh_schedules.source_id)
      WHERE source_id IN (SELECT source_id FROM invalid WHERE reason IS NOT NULL ORDER BY source_id LIMIT ?)
    `,
      )
      .bind(now, now, limit)
      .run();
    return { invalidated: result.meta.changes };
  }
}
