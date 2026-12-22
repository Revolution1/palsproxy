import { SourceRefreshScheduleRepository } from "./source-refresh-schedules.ts";
import { SourceIdentityRepository } from "./source-identities.ts";
import type { Principal } from "../services/principal.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";
import type { IdentityPlan } from "./source-identities.ts";

export type SourceSyncJob = {
  id: string;
  source_id: string;
  expected_revision: number;
  refresh_generation?: number | null;
  authorization_sealed: string | null;
  replacement_sealed: string | null;
  replacement_headers_sealed?: string | null;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
  error_code: string | null;
  lease_token: string | null;
  lease_until: number | null;
  attempts: number;
};

export class SourceSyncRepository extends SourceIdentityRepository {
  // Read checks alone cannot authorize a slow fetch's eventual write.

  insertJob(job: SourceSyncJob) {
    return this.statement(
      "INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,replacement_sealed,replacement_headers_sealed,created_at,refresh_generation) VALUES(?,?,?,'queued',?,?,?,?,?)",
      job.id,
      job.source_id,
      job.expected_revision,
      job.authorization_sealed,
      job.replacement_sealed,
      job.replacement_headers_sealed ?? null,
      job.created_at,
      job.refresh_generation ?? null,
    );
  }

  async enqueue(p: Principal, job: SourceSyncJob) {
    await this.write(p, "source.sync_queued", job.source_id, [
      this.statement(
        "UPDATE sources SET revision=revision WHERE id=? AND owner_id=? AND revision=? AND kind='subscription_url' AND status='active' AND deleted_at IS NULL AND refresh_paused=0",
        job.source_id,
        p.id,
        job.expected_revision,
      ),
      ...this.guard(),
      this.insertJob(job),
    ]);
  }
  async claim(id: string, requestedByOwner = false) {
    const token = crypto.randomUUID(),
      now = nowSeconds();
    const result = await this.db.batch([
      this.statement(
        `UPDATE source_sync_jobs SET state='running',started_at=COALESCE(started_at,?),lease_token=?,lease_until=?,attempts=attempts+1
         WHERE id=? AND (state='queued' OR (state='running' AND lease_until<=?))
         AND (refresh_generation IS NULL OR state='running' OR ?=1 OR NOT EXISTS(
           SELECT 1 FROM source_fetch_attempts a WHERE a.source_id=source_sync_jobs.source_id
           AND a.attempted_at+(SELECT refresh_minutes*60 FROM usage_policy WHERE id=1)>?))
         RETURNING *`,
        now,token,now+60,id,now,Number(requestedByOwner),now,
      ),
      this.statement(
        `INSERT INTO source_fetch_attempts(source_id,attempted_at)
         SELECT source_id,? FROM source_sync_jobs WHERE id=? AND lease_token=? AND changes()=1
         ON CONFLICT(source_id) DO UPDATE SET attempted_at=excluded.attempted_at`,
        now,id,token,
      ),
    ]);
    return (result[0].results[0] as SourceSyncJob | undefined) ?? null;
  }

  jobGuard(job: SourceSyncJob) {
    const schedule = new SourceRefreshScheduleRepository(this.db);
    const id = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM source_sync_jobs WHERE id=? AND state='running' AND lease_token=? AND lease_until>? AND source_id=? AND expected_revision=? AND refresh_generation IS ?) THEN 1 ELSE 0 END",
        id,
        job.id,
        job.lease_token,
        nowSeconds(),
        job.source_id,
        job.expected_revision,
        job.refresh_generation ?? null,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
      ...(job.refresh_generation == null
        ? []
        : schedule.jobAuthorityGuard(
            job.source_id,
            job.refresh_generation,
            job.expected_revision,
            nowSeconds(),
          )),
    ];
  }
  async validateJob(job: SourceSyncJob) {
    await this.db.batch(this.jobGuard(job));
  }
  async authorize(p: Principal, job: SourceSyncJob) {
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...this.jobGuard(job),
        this.statement(
          "UPDATE sources SET revision=revision WHERE id=? AND owner_id=? AND revision=? AND status='active' AND deleted_at IS NULL AND refresh_paused=0 AND kind='subscription_url'",
          job.source_id,
          p.id,
          job.expected_revision,
        ),
        ...this.guard(),
      ]);
    } catch {
      throw new AppError(
        "revision_conflict",
        409,
        "来源或授权已改变，请重新同步。",
      );
    }
  }
  captureJobSnapshot(job: SourceSyncJob) {
    return this.statement("UPDATE source_sync_jobs SET previous_snapshot_id=(SELECT snapshot_id FROM sources WHERE id=source_id) WHERE id=? AND lease_token=? AND state='running'", job.id, job.lease_token);
  }
  completeJob(job: SourceSyncJob) {
    return this.statement(
      "UPDATE source_sync_jobs SET result_snapshot_id=(SELECT snapshot_id FROM sources WHERE id=source_id),state='succeeded',finished_at=?,authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND state='running'",
      nowSeconds(),
      job.id,
      job.lease_token,
    );
  }
  cancelJobs(sourceId: string, code: string) {
    const now = nowSeconds();
    return [
      this.statement(
        "INSERT OR IGNORE INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) SELECT j.id,s.owner_id,'source.sync_cancelled',j.source_id,?,j.id FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id WHERE j.source_id=? AND j.state IN ('queued','running')",
        new Date().toISOString(),
        sourceId,
      ),
      this.statement(
        "UPDATE source_sync_jobs SET state='cancelled',finished_at=?,error_code=?,authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE source_id=? AND state IN ('queued','running')",
        now,
        code,
        sourceId,
      ),
    ];
  }
  terminalEvent(job: SourceSyncJob) {
    return this.statement(
      "INSERT OR IGNORE INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) SELECT j.id,s.owner_id,'source.sync_'||j.state,j.source_id,?,j.id FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id WHERE j.id=? AND j.state IN ('succeeded','failed','cancelled') AND j.finished_at IS NOT NULL",
      new Date().toISOString(),
      job.id,
    );
  }
  async failJob(job: SourceSyncJob, code: string, cancelled: boolean, retryUntil?: number) {
    // Terminal metadata is conditional on the same task lease and delegation.
    await this.db.batch([
      ...new SourceRefreshScheduleRepository(this.db).finish(
        job,
        false,
        code === "forbidden" || code === "storage_unavailable"
          ? code
          : undefined,
      ),
      this.statement(
        "UPDATE source_sync_jobs SET state=?,finished_at=?,error_code=?,authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND state='running' AND lease_token=? AND lease_until>?",
        cancelled ? "cancelled" : "failed",
        nowSeconds(),
        code,
        job.id,
        job.lease_token,
        nowSeconds(),
      ),
      this.statement(
        "UPDATE source_remote SET retry_after_until=COALESCE(?,retry_after_until),checked_at=?,last_error=? WHERE source_id=? AND changes()=1 AND EXISTS(SELECT 1 FROM sources WHERE id=? AND revision=? AND status='active' AND deleted_at IS NULL AND refresh_paused=0) AND (? IS NULL OR EXISTS(SELECT 1 FROM source_refresh_schedules WHERE source_id=? AND generation=? AND status='active'))",
        retryUntil ?? null,
        nowSeconds(),
        code,
        job.source_id,
        job.source_id,
        job.expected_revision,
        job.refresh_generation ?? null,
        job.source_id,
        job.refresh_generation ?? null,
      ),
      ...(retryUntil ? [this.statement(
        "UPDATE source_refresh_schedules SET next_run_at=MAX(next_run_at,?) WHERE source_id=? AND status='active' AND changes()=1",
        retryUntil,job.source_id,
      )] : []),
      this.terminalEvent(job),
    ]);
  }
  async pending(limit = 10) {
    return (
      await this.statement(
        "SELECT id FROM source_sync_jobs WHERE state='queued' OR (state='running' AND lease_until<=?) ORDER BY created_at,id LIMIT ?",
        nowSeconds(),
        limit,
      ).all<{ id: string }>()
    ).results;
  }
}
