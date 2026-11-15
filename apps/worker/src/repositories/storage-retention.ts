import { databaseLimitsSchema, type DatabaseLimits } from "../database/config.ts";
import {
  storageRetentionInputSchema,
  storageRetentionSchema,
  type StorageRetentionInput,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import {
  retentionProtectedFrom,
} from "../domain/storage-retention.ts";
import { usageSampleOrder } from "../domain/usage-sample-time.ts";
type Policy = StorageRetentionInput & { revision: number };
type Row = Omit<Policy, "enabled"> & {
  enabled: number;
  active: number;
  last_run_slot: number;
  status: "idle" | "reclaiming" | "protected" | "disabled";
  last_compacted_rows: number;
  last_run_at: string | null;
  scan_received_at: string | null;
  scan_machine_id: string | null;
  scan_batch_id: string | null;
};
const policySQL =
  "SELECT p.*,s.active,s.last_run_slot,s.status,s.last_compacted_rows,s.last_run_at,s.scan_received_at,s.scan_machine_id,s.scan_batch_id FROM storage_retention_policy p JOIN storage_retention_state s ON s.id=p.id WHERE p.id=1";
export class StorageRetentionRepository extends CircleRepository {
  async read(p: Principal, now = Date.now(), maximumBudget = 10000000000) {
    requireManager(p);
    try {
      const rows = await this.db.batch([
          ...this.principalGuard(p),
          ...this.credentialScopeGuard(p, "site:manage"),
          this.statement(policySQL),
        ]),
        result = rows.at(-1)!,
        row = result.results[0] as Row;
      return storageRetentionSchema.parse({
        policy: {
          enabled: !!row.enabled,
          budget_bytes: row.budget_bytes,
          high_percent: row.high_percent,
          low_percent: row.low_percent,
          minimum_days: row.minimum_days,
          revision: row.revision,
        },
        sampled_at: new Date(now).toISOString(),
        effective_budget_bytes: Math.min(row.budget_bytes, maximumBudget),
        maximum_budget_bytes: maximumBudget,
        database_bytes: result.meta.size_after,
        status: !row.enabled
          ? "disabled"
          : result.meta.size_after <=
              (Math.min(row.budget_bytes, maximumBudget) * row.low_percent) /
                100
            ? "idle"
            : !row.active
              ? result.meta.size_after >=
                (Math.min(row.budget_bytes, maximumBudget) * row.high_percent) /
                  100
                ? "pending"
                : "idle"
              : row.status,
        last_compacted_rows: row.last_compacted_rows,
        last_run_at: row.last_run_at,
        protected_from: retentionProtectedFrom(now, row.minimum_days),
      });
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "存储策略权限已改变。");
      throw error;
    }
  }
  async update(p: Principal, revision: number, input: StorageRetentionInput) {
    requireManager(p);
    const v = storageRetentionInputSchema.parse(input);
    await this.write(p, "site.storage_retention_updated", "instance", [
      ...this.credentialScopeGuard(p, "site:manage"),
      this.statement(
        "UPDATE storage_retention_policy SET enabled=?,budget_bytes=?,high_percent=?,low_percent=?,minimum_days=?,revision=revision+1 WHERE id=1 AND revision=?",
        +v.enabled,
        v.budget_bytes,
        v.high_percent,
        v.low_percent,
        v.minimum_days,
        revision,
      ),
      ...this.guard(),
    ]);
    return { ok: true as const };
  }
  async run(now = Date.now(), maximumBudget = 500000000, limits: DatabaseLimits = databaseLimitsSchema.parse({})) {
    const retentionBatchSize = limits.retention_batch_rows, retentionLeaseMs = limits.retention_lease_seconds*1000;
    const read = await this.statement(policySQL).all(),
      p = read.results[0] as Row;
    p.budget_bytes = Math.min(p.budget_bytes, maximumBudget);
    // Store an absolute bucket timestamp: changing the interval must not leave
    // a larger old quotient blocking cleanup for years.
    const interval = limits.retention_interval_seconds * 1000;
    const slot = Math.floor(now / interval) * interval;
    if (p.last_run_slot >= slot)
      return {
        compacted: 0,
        status: "busy",
        before_bytes: read.meta.size_after,
        after_bytes: read.meta.size_after,
      };
    const bytes = read.meta.size_after,
      at = new Date(now).toISOString(),
      cutoff = retentionProtectedFrom(now, p.minimum_days),
      sampleCutoff = usageSampleOrder(cutoff);
    if (
      !p.enabled ||
      (!p.active && bytes < (p.budget_bytes * p.high_percent) / 100) ||
      bytes <= (p.budget_bytes * p.low_percent) / 100
    ) {
      await this.statement(
        "UPDATE storage_retention_state SET active=0,status=?,last_compacted_rows=0,last_run_at=?,last_run_slot=? WHERE id=1 AND lease_until<=? AND last_run_slot<?",
        p.enabled ? "idle" : "disabled",
        at,
        slot,
        now,
        slot,
      ).run();
      return {
        compacted: 0,
        status: p.enabled ? "idle" : "disabled",
        before_bytes: bytes,
        after_bytes: bytes,
      };
    }
    const token = crypto.randomUUID();
    const claim = await this.statement(
      "UPDATE storage_retention_state SET active=1,status='reclaiming',lease_token=?,lease_until=?,policy_revision=?,protected_from=?,last_run_slot=? WHERE id=1 AND lease_until<=? AND last_run_slot<? AND EXISTS(SELECT 1 FROM storage_retention_policy WHERE id=1 AND enabled=1 AND revision=?)",
      token,
      now + retentionLeaseMs,
      p.revision,
      cutoff,
      slot,
      now,
      slot,
      p.revision,
    ).run();
    if (!claim.meta.changes)
      return {
        compacted: 0,
        status: "busy",
        before_bytes: bytes,
        after_bytes: bytes,
      };
    const eligible = `b.payload IS NOT NULL AND b.received_at<? AND b.sample_order<? AND b.batch_id<>(SELECT batch_id FROM node_usage_batches WHERE machine_id=b.machine_id AND node_id=b.node_id AND epoch=b.epoch AND delta_payload IS NOT NULL ORDER BY sample_order DESC,batch_id DESC LIMIT 1)`;
    // Scan a bounded page even when old epoch heads dominate the database.
    const cursor = [
      p.scan_received_at ?? "",
      p.scan_machine_id ?? "",
      p.scan_batch_id ?? "",
    ];
    const page = await this.statement(
      `SELECT b.machine_id,b.batch_id,b.received_at,CASE WHEN b.sample_order<? AND b.batch_id<>(SELECT batch_id FROM node_usage_batches WHERE machine_id=b.machine_id AND node_id=b.node_id AND epoch=b.epoch AND delta_payload IS NOT NULL ORDER BY sample_order DESC,batch_id DESC LIMIT 1) THEN 1 ELSE 0 END AS eligible FROM node_usage_batches b INDEXED BY usage_detail_retention WHERE b.payload IS NOT NULL AND b.received_at<? AND (b.received_at,b.machine_id,b.batch_id)>(?,?,?) ORDER BY b.received_at,b.machine_id,b.batch_id LIMIT ?`,
      sampleCutoff,
      cutoff,
      ...cursor,
      limits.retention_scan_rows,
    ).all<{
      machine_id: string;
      batch_id: string;
      received_at: string;
      eligible: number;
    }>();
    const candidates = page.results
      .filter((r) => r.eligible)
      .slice(0, retentionBatchSize);
    const scanned =
      candidates.length === retentionBatchSize
        ? candidates.at(-1)
        : page.results.at(-1);
    const ids = JSON.stringify(
      candidates.map((r) => [r.machine_id, r.batch_id]),
    );
    const selected = `(b.machine_id,b.batch_id) IN(SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?)) AND ${eligible}`;
    const results = await this.db.batch<Record<string, unknown>>([
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE NOT EXISTS(SELECT 1 FROM storage_retention_state s JOIN storage_retention_policy p ON p.id=s.id WHERE s.id=1 AND s.lease_token=? AND s.lease_until>? AND s.policy_revision=p.revision AND p.revision=? AND p.enabled=1)",
        token,
        token,
        now,
        p.revision,
      ),
      this.statement(
        `INSERT INTO usage_history_boundaries(machine_id,node_id,removed_through) SELECT b.machine_id,b.node_id,MAX(b.sample_order) FROM node_usage_batches b WHERE ${selected} GROUP BY b.machine_id,b.node_id ON CONFLICT(machine_id,node_id) DO UPDATE SET removed_through=MAX(removed_through,excluded.removed_through)`,
        ids,
        cutoff,
        sampleCutoff,
      ),
      this.statement(
        `INSERT INTO node_usage_receipts(machine_id,batch_id,payload_hash) SELECT b.machine_id,b.batch_id,b.payload_hash FROM node_usage_batches b WHERE ${selected} ON CONFLICT DO NOTHING`,
        ids,
        cutoff,
        sampleCutoff,
      ),
      this.statement(
        `DELETE FROM node_usage_batches AS b WHERE ${selected}`,
        ids,
        cutoff,
        sampleCutoff,
      ),
      this.statement("SELECT changes() AS compacted"),
      this.statement(
        "UPDATE storage_retention_state SET last_compacted_rows=changes(),last_run_at=?,scan_received_at=?,scan_machine_id=?,scan_batch_id=? WHERE id=1 AND lease_token=?",
        at,
        scanned?.received_at ?? null,
        scanned?.machine_id ?? null,
        scanned?.batch_id ?? null,
        token,
      ),
    ]);
    const compacted = Number(results[4].results[0].compacted),
      after = (await this.statement("SELECT 1").all()).meta.size_after;
    const status =
      after <= (p.budget_bytes * p.low_percent) / 100
        ? "idle"
        : compacted === 0 && page.results.length < limits.retention_scan_rows
          ? "protected"
          : "reclaiming";
    await this.statement(
      "UPDATE storage_retention_state SET active=?,status=?,last_compacted_rows=?,lease_token=NULL,lease_until=0 WHERE id=1 AND lease_token=?",
      status === "idle" ? 0 : 1,
      status,
      compacted,
      token,
    ).run();
    return { compacted, status, before_bytes: bytes, after_bytes: after };
  }
}
