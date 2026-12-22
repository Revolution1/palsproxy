import { readProjection } from "./source-catalog.ts";
import type { UpstreamUsage } from "@palsproxy/contracts";
import type { DatabaseStatement } from "../database/port.ts";

import { UsageBudgetRepository } from "./usage-budgets.ts";
import { sourceReadAccess, sharedSourceFilter } from "./source-access.ts";
import type { SourceActor, SourceReadActor } from "../services/source-actor.ts";
import { SourceRefreshScheduleRepository } from "./source-refresh-schedules.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";
import { type SourceSyncJob } from "./source-sync.ts";
import { SourceLifecycleRepository } from "./source-lifecycle.ts";
import type { SourceImpactSnapshot } from "./source-lifecycle.ts";
import { type IdentityPlan } from "./source-identities.ts";
import type { Principal } from "../services/principal.ts";
import type {
  DistributionPolicy,
  Source,
  SourceInput,
  SourceEdit,
  SourceListFilters,
  SourceImportFormat,
} from "@palsproxy/contracts";
import { defaultDistributionPolicy } from "@palsproxy/contracts";
export type Snapshot = { id: string; sealed_nodes: string; safe_nodes: string };
type Row = Omit<Source, "nodes" | "sharing" | "record" | "remote" | "managed_ready"> & {
  purpose_json: string;
  remote_json: string | null;
  managed_ready: number | null;
  governance_json: string | null;
  safe_nodes: string;
  node_metadata: string;
  sharing: string;
  record: string;
};
export class SourceRepository extends SourceLifecycleRepository {
  async ownerName(id: string) {
    const row = await this.statement(
      "SELECT display_name FROM members WHERE id=?",
      id,
    ).first<{ display_name: string }>();
    if (!row) throw new AppError("not_found", 404, "成员不存在。");
    return row.display_name;
  }
  // Re-evaluate sharing and the caller’s membership on every read.
  access(p: SourceReadActor) {
    return sourceReadAccess(p);
  }
  async list(
    p: SourceReadActor,
    cursor: string,
    id?: string,
    ownerId?: string,
    filters: SourceListFilters = { view: "all" },
    accessMode?: "member_catalog",
  ) {
    const access = sourceReadAccess(p);
    const conditions: string[] = [];
    const args: string[] = [];
    if (filters.q) {
      conditions.push("instr(lower(s.name),lower(?))>0");
      args.push(filters.q);
    }
    if (filters.kind) {
      conditions.push("s.kind=?");
      args.push(filters.kind);
    }
    if (filters.status) {
      conditions.push("s.status=?");
      args.push(filters.status);
    }
    if (filters.view === "mine" || filters.view === "shared") {
      conditions.push("s.owner_id=?");
      args.push(p.id);
    }
    if (filters.view === "friends") {
      conditions.push("s.owner_id<>?");
      args.push(p.id);
    }
    if (filters.view === "shared" || filters.view === "visible_shared")
      conditions.push(sharedSourceFilter);
    const results = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT (SELECT json_object('state',g.state,'reason',g.reason,'updated_at',g.updated_at) FROM source_governance g WHERE g.source_id=s.id AND s.owner_id=?) AS governance_json,(SELECT machine_id FROM machine_managed_sources WHERE source_id=s.id) AS managed_machine_id,
          CASE WHEN s.kind='managed' THEN EXISTS(
            SELECT 1 FROM source_managed_nodes b JOIN node_instances ni ON ni.id=b.node_id JOIN machine_runtime mr ON mr.id=ni.machine_id
            JOIN node_config_versions cv ON cv.node_id=ni.id AND cv.sealed=1
              AND cv.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=ni.id AND sealed=1)
            JOIN node_version_members a ON a.node_id=ni.id AND a.revision=cv.revision AND a.member_id=?
            WHERE b.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0 AND mr.owner_id=s.owner_id AND mr.enrollment_state='paired'
              AND mr.last_received_at BETWEEN strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 seconds') AND strftime('%Y-%m-%dT%H:%M:%fZ','now')
              AND json_extract(mr.heartbeat,'$.core_state')='running' AND json_extract(mr.heartbeat,'$.applied_revision')=mr.desired_revision
          ) END AS managed_ready,m.display_name AS owner_name,s.id,s.owner_id,s.name,s.purposes AS purpose_json,s.kind,s.sharing,CASE WHEN s.kind='managed' THEN (SELECT machine.record FROM machine_managed_sources link JOIN machines machine ON machine.id=link.machine_id AND machine.owner_id=s.owner_id WHERE link.source_id=s.id) ELSE s.record END AS record,s.status,s.refresh_paused,s.distribution_paused,s.revision,s.snapshot_id,s.created_at,CASE WHEN s.kind='managed' THEN (SELECT json_group_array(json_object('id',ni.id,'name',ni.name,'protocol',CASE ni.protocol WHEN 'shadowsocks' THEN 'ss' ELSE ni.protocol END)) FROM source_managed_nodes mb JOIN node_instances ni ON ni.id=mb.node_id WHERE mb.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0) ELSE n.safe_nodes END AS safe_nodes,CASE WHEN f.source_id IS NULL THEN NULL ELSE json_object('refresh_route',f.refresh_route,'last_success_at',f.last_success_at,'usage',json(f.subscription_usage),'checked_at',f.checked_at,'last_error',f.last_error,'format',f.format,'input_format',f.input_format,'header_names',json(f.header_names),'refresh',json((SELECT json_object('interval_seconds',CASE WHEN r.status='disabled' THEN NULL ELSE r.interval_seconds END,'status',r.status,'authorization',CASE WHEN r.delegate_key_id IS NULL THEN 'owner' ELSE 'key' END,'next_run_at',r.next_run_at,'last_attempt_at',r.last_attempt_at,'consecutive_failures',r.consecutive_failures,'blocked_reason',r.blocked_reason) FROM source_refresh_schedules r WHERE r.source_id=s.id AND s.owner_id=?)),'sync',json((SELECT json_object('id',j.id,'state',CASE WHEN j.state='running' AND j.lease_until<=unixepoch() THEN 'queued' ELSE j.state END,'created_at',j.created_at,'started_at',j.started_at,'finished_at',j.finished_at,'error_code',j.error_code,'eligible_at',CASE WHEN j.state='queued' AND j.refresh_generation IS NOT NULL THEN (SELECT CASE WHEN a.attempted_at+p.refresh_minutes*60>unixepoch() THEN a.attempted_at+p.refresh_minutes*60 ELSE NULL END FROM source_fetch_attempts a JOIN usage_policy p ON p.id=1 WHERE a.source_id=s.id) ELSE NULL END) FROM source_sync_jobs j WHERE j.source_id=s.id ORDER BY j.created_at DESC,j.rowid DESC LIMIT 1))) END AS remote_json,(SELECT json_group_object(node_id,CASE WHEN json_array_length(blocked_hostnames)=0 THEN json_object('region',region,'tags',json(tags)) ELSE json_object('region',region,'tags',json(tags),'blocked_hostnames',json(blocked_hostnames)) END) FROM source_node_metadata metadata WHERE metadata.source_id=s.id) AS node_metadata FROM sources s LEFT JOIN source_remote f ON f.source_id=s.id JOIN members m ON m.id=s.owner_id LEFT JOIN source_snapshots n ON n.id=s.snapshot_id AND n.source_id=s.id WHERE (s.kind='managed' OR n.id IS NOT NULL) AND ${access.sql} AND ${id ? "s.id=?" : "s.id>?"} ${ownerId ? "AND s.owner_id=?" : ""} ${conditions.length ? "AND " + conditions.join(" AND ") : ""} ORDER BY s.id LIMIT 51`,
        p.id,
        p.id,
        p.id,
        ...access.args,
        id ?? cursor,
        ...(ownerId ? [ownerId] : []),
        ...args,
      ),
    ]).catch((error) => {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "来源访问权限已改变。");
      throw error;
    });
    return (results.at(-1)!.results as Row[]).map(
      ({
        purpose_json,
        safe_nodes,
        node_metadata,
        sharing,
        record,
        remote_json,
        governance_json,
        managed_ready,
        ...row
      }) => {
        const metadata = JSON.parse(node_metadata || "{}");
        const remote = remote_json ? JSON.parse(remote_json) : null;
        if (remote?.refresh === null) delete remote.refresh;
        return {
          ...row,
          purposes: JSON.parse(purpose_json),
          ...(managed_ready == null ? {} : { managed_ready: Boolean(managed_ready) }),
          ...(governance_json
            ? { governance: JSON.parse(governance_json) }
            : {}),
          refresh_paused: Boolean(row.refresh_paused),
          distribution_paused: Boolean(row.distribution_paused),
          remote,
          ...readProjection((JSON.parse(safe_nodes) as Source["nodes"]).map((node) =>
            metadata[node.id] ? { ...node, metadata: metadata[node.id] } : node,
          )),
          sharing: JSON.parse(sharing),
          record: JSON.parse(record),
        } as Source;
      },
    );
  }
  remote(id: string) {
    return this.statement(
      "SELECT refresh_route,retry_after_until,sealed_url,input_format,sealed_headers FROM source_remote WHERE source_id=?",
      id,
    ).first<{
      refresh_route: "direct" | "cn";
      retry_after_until: number | null;
      sealed_url: string;
      input_format: SourceImportFormat;
      sealed_headers: string | null;
    }>();
  }
  async snapshot(id: string, sourceId: string, member?: Principal) {
    if (member) {
      const access = sourceReadAccess(member);
      const result = await this.db.batch([
        ...this.principalGuard(member),
        this.statement(
          `SELECT n.id,n.sealed_nodes,n.safe_nodes FROM sources s JOIN members m ON m.id=s.owner_id
           JOIN source_snapshots n ON n.source_id=s.id AND n.id=s.snapshot_id
           WHERE s.id=? AND n.id=? AND s.status='active' AND s.distribution_paused=0 AND ${access.sql}`,
          sourceId, id, ...access.args,
        ),
      ]).catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("forbidden", 403, "来源访问权限已改变。");
        throw error;
      });
      return (result.at(-1)!.results[0] as Snapshot | undefined) ?? null;
    }
    return this.statement(
      "SELECT id,sealed_nodes,safe_nodes FROM source_snapshots WHERE id=? AND source_id=?",
      id,
      sourceId,
    ).first<Snapshot>();
  }
  async assertNodeRead(
    p: Principal,
    source: Pick<Source, "id" | "revision" | "snapshot_id">,
    writing = false,
  ) {
    const guard = crypto.randomUUID();
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources WHERE id=? AND owner_id=? AND revision=? AND snapshot_id=? AND kind='manual' AND deleted_at IS NULL) THEN 1 ELSE 0 END",
          guard,
          source.id,
          p.id,
          source.revision,
          source.snapshot_id,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "来源或授权已改变，请重新读取。",
        );
      throw error;
    }
  }
  activeSharingGroups(p: Principal, input: SourceInput["sharing"]) {
    if (!input.groups.length) return [];
    const guard = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok)
         SELECT ?,COUNT(*)=? FROM member_groups
         WHERE created_by=? AND status='active' AND id IN (SELECT value FROM json_each(?))`,
        guard,
        input.groups.length,
        p.id,
        JSON.stringify(input.groups.map((group) => group.id)),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async create(
    p: Principal,
    source: Source,
    snapshot: Snapshot,
    sealedUrl: string | undefined,
    identities: IdentityPlan,
    job?: SourceSyncJob,
    policy?: DistributionPolicy,
    sealedHeaders?: string,
  ) {
    const initialPolicy = policy ?? defaultDistributionPolicy;
    const statements = [
      ...new UsageBudgetRepository(this.db).resourceGuard(p.id, "sources"),
      this.statement(
        "INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,status,snapshot_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
        source.id,
        p.id,
        source.name,
        source.kind,
        source.sharing.visibility,
        JSON.stringify(source.sharing),
        JSON.stringify(source.record),
        source.status,
        snapshot.id,
        source.created_at,
      ),
      this.statement(
        "INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES(?,?,?,?,?)",
        snapshot.id,
        source.id,
        snapshot.sealed_nodes,
        snapshot.safe_nodes,
        source.created_at,
      ),
      this.statement(
        "INSERT INTO source_limit_groups(id,owner_id,enabled,max_unique_ips,window_seconds) VALUES(?,?,?,?,?)",
        source.id,
        p.id,
        Number(initialPolicy.enabled),
        initialPolicy.max_unique_ips,
        initialPolicy.window_seconds,
      ),
      this.statement(
        "INSERT INTO source_limit_bindings(source_id,group_id) VALUES(?,?)",
        source.id,
        source.id,
      ),
      ...this.identityStatements(p, source.id, snapshot.id, identities),
      ...this.activeSharingGroups(p, source.sharing),
      ...(sealedUrl && source.remote
        ? [
            this.statement(
              "INSERT INTO source_remote(source_id,sealed_url,last_success_at,checked_at,last_error,format,input_format,sealed_headers,header_names) VALUES(?,?,?,?,NULL,?,?,?,?)",
              source.id,
              sealedUrl,
              source.remote.last_success_at,
              source.remote.checked_at,
              source.remote.format,
              source.remote.input_format,
              sealedHeaders ?? null,
              JSON.stringify(source.remote.header_names),
            ),
          ]
        : []),
      ...(job ? [this.insertJob(job)] : []),
    ];

    const interval = source.remote?.refresh?.interval_seconds;
    if (interval != null && job)
      statements.push(
        ...new SourceRefreshScheduleRepository(this.db).configure(
          p,
          source.id,
          interval,
          job.created_at,
        ),
      );
    await this.write(p, "source.created", source.id, statements);
  }
  update(
    p: Principal,
    id: string,
    revision: number,
    input: SourceEdit,
    sharingChanged: boolean,
    statusChanged = false,
  ) {
    return this.write(p, "source.updated", id, [
      this.statement(
        "UPDATE sources SET name=?,visibility=?,sharing=?,purposes=COALESCE(?,purposes),record=CASE WHEN kind='managed' THEN record ELSE COALESCE(?,record) END,status=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL",
        input.name,
        input.sharing.visibility,
        JSON.stringify(input.sharing),
        input.purposes === undefined ? null : JSON.stringify(input.purposes),
        input.record === undefined ? null : JSON.stringify(input.record),
        input.status,
        id,
        p.id,
        revision,
      ),
      ...this.guard(),
      ...(sharingChanged ? this.activeSharingGroups(p, input.sharing) : []),
      ...(statusChanged
        ? new SourceRefreshScheduleRepository(this.db).reconcile(id)
        : []),
      this.statement(
        "UPDATE node_instances SET sharing_managed=1 WHERE id IN (SELECT b.node_id FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id WHERE s.id=? AND s.kind='managed')",
        id,
      ),
    ]);
  }
  record(p: Principal, id: string, revision: number, record: Source["record"]) {
    return this.write(p, "source.record_updated", id, [
      this.statement(
        "UPDATE sources SET record=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL AND kind<>'managed'",
        JSON.stringify(record),
        id,
        p.id,
        revision,
      ),
      ...this.guard(),
    ]);
  }
  importSettings(
    p: Principal,
    id: string,
    revision: number,
    inputFormat: SourceImportFormat,
    headers?: {
      sealed: string;
      names: string[];
      identities: IdentityPlan;
      snapshotId: string;
    },
    refreshInterval?: number | null,
    job?: SourceSyncJob,
  ) {
    return this.write(p, "source.import_settings_updated", id, [
      this.statement(
        "UPDATE sources SET revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND kind='subscription_url' AND status='active' AND deleted_at IS NULL AND (?=0 OR refresh_paused=0)",
        id,
        p.id,
        revision,
        job ? 1 : 0,
      ),
      ...this.guard(),
      ...(headers
        ? [
            this.statement(
              "UPDATE source_remote SET sealed_headers=?,header_names=? WHERE source_id=?",
              headers.sealed,
              JSON.stringify(headers.names),
              id,
            ),
            ...this.guard(),
            ...this.identityStatements(
              p,
              id,
              headers.snapshotId,
              headers.identities,
            ),
          ]
        : []),
      this.statement(
        "UPDATE source_remote SET input_format=? WHERE source_id=?",
        inputFormat,
        id,
      ),
      ...this.guard(),
      ...new SourceRefreshScheduleRepository(this.db).reconcile(id),
      ...(refreshInterval === undefined
        ? []
        : new SourceRefreshScheduleRepository(this.db).configure(
            p,
            id,
            refreshInterval,
          )),
      ...this.cancelJobs(id, "source_import_settings_changed"),
      ...(job ? [this.insertJob(job)] : []),
    ]);
  }
  replace(
    p: SourceActor,
    id: string,
    revision: number,
    snapshot: Snapshot,
    identities: IdentityPlan,
    remote?: {
      route?: "direct" | "cn";
      sealedUrl?: string;
      format: string;
      usage?: UpstreamUsage | null;
      sealedHeaders?: string;
      headerNames?: string[];
    },
    job?: SourceSyncJob,
    edit?: {
      action:
        "source.node_added" | "source.node_updated" | "source.node_deleted";
      impact?: { nodeId?: string; snapshot: SourceImpactSnapshot };
    },
  ) {
    if (
      p.kind === "source_refresh" &&
      (edit ||
        !job ||
        job.refresh_generation !== p.authority.generation ||
        id !== p.authority.source_id ||
        p.id !== p.authority.owner_id ||
        remote?.sealedUrl !== undefined ||
        remote?.sealedHeaders !== undefined)
    )
      throw new AppError("forbidden", 403, "周期委托只能更新指定来源节点。");
    const schedules = new SourceRefreshScheduleRepository(this.db);
    const write =
      p.kind === "source_refresh"
        ? (statements: DatabaseStatement[]) =>
            schedules.commit(p.authority, statements, job)
        : (statements: DatabaseStatement[]) =>
            this.write(
              p,
              edit?.action ?? "source.nodes_replaced",
              id,
              statements,
              undefined,
              { task_id: job?.id, resource_revision: revision + 1 },
            );
    return write([
      ...(edit?.impact && p.kind !== "source_refresh"
        ? this.dependencyGuard(
            p,
            id,
            revision,
            edit.impact.snapshot,
            edit.impact.nodeId,
          )
        : []),
      ...(job ? [...this.jobGuard(job), this.captureJobSnapshot(job)] : []),
      this.statement(
        "UPDATE sources SET snapshot_id=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND status='active' AND deleted_at IS NULL AND (kind<>'subscription_url' OR refresh_paused=0)",
        snapshot.id,
        id,
        p.id,
        revision,
      ),
      ...this.guard(),
      ...(remote
        ? [
            this.statement(
              "UPDATE source_remote SET refresh_route=?,retry_after_until=NULL,sealed_url=COALESCE(?,sealed_url),last_success_at=?,checked_at=?,last_error=NULL,format=?,subscription_usage=?,sealed_headers=COALESCE(?,sealed_headers),header_names=COALESCE(?,header_names) WHERE source_id=?",
              remote.route ?? "direct",
              remote.sealedUrl ?? null,
              nowSeconds(),
              nowSeconds(),
              remote.format,
              remote.usage ? JSON.stringify(remote.usage) : null,
              remote.sealedHeaders ?? null,
              remote.headerNames ? JSON.stringify(remote.headerNames) : null,
              id,
            ),
            ...this.guard(),
          ]
        : []),
      this.statement(
        "INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES(?,?,?,?,?)",
        snapshot.id,
        id,
        snapshot.sealed_nodes,
        snapshot.safe_nodes,
        new Date().toISOString(),
      ),
      ...this.identityStatements(p, id, snapshot.id, identities),
      ...(remote?.sealedUrl !== undefined || remote?.sealedHeaders !== undefined
        ? schedules.reconcile(id)
        : []),
      ...(job
        ? [
            ...schedules.finish(job, true),
            this.completeJob(job),
            ...this.guard(),
            this.terminalEvent(job),
          ]
        : []),
    ]);
  }
}
