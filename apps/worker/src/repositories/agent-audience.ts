import { z } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { ManagedSourceAudienceRepository } from "./managed-source-audience.ts";
import { ManagedSourceLifecycleRepository } from "./managed-source-lifecycle.ts";
import { AppError } from "../services/errors.ts";

export const changeSchema = z
  .object({
    node_id: z.uuid(),
    revision: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER - 1),
    ciphertext: z
      .string()
      .max(1024 * 1024)
      .regex(/^v1\.[a-f0-9]{24}\.[a-f0-9]{32,}$/),
    members: z.array(z.uuid()).max(1000),
    desired_members: z.array(z.uuid()).max(1000).optional(),
  })
  .strict()
  .refine((c) => new Set(c.members).size === c.members.length)
  .refine(
    (c) =>
      c.desired_members === undefined ||
      (new Set(c.desired_members).size === c.desired_members.length &&
        c.members.every((id) => c.desired_members!.includes(id))),
  );
export type AudienceChange = z.infer<typeof changeSchema>;

type NodeMetadata = {
  node_id: string;
  revision: number;
  tls_required: boolean;
  deferred?: "certificate" | "access" | null;
  deferred_revision?: number | null;
};

/** Machine-authenticated, internal member-only publication. The service must
 * retain and verify all existing settings before sealing a new version. */
export class AgentAudienceRepository extends CircleRepository {
  async assertCurrent(
    hash: string,
    machineId: string,
    revision: number,
    audiences: { node_id: string; members: string[] }[],
    metadata: NodeMetadata[] = [],
    desiredRevision?:number,
  ) {
    // A readonly batch gives one current authority/audience snapshot. Only the
    // first publication or a change in readiness needs a guarded write.
    const audience = new ManagedSourceAudienceRepository(this.db);
    const checks = await this.db.batch([
      this.statement(
        "SELECT CASE WHEN EXISTS(SELECT 1 FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND m.id=? AND m.revision=? AND m.desired_revision=coalesce(?,m.desired_revision) AND m.enrollment_state='paired' AND owner.status='active') THEN 1 ELSE 0 END AS ok",
        hash,
        machineId,
        revision,
        desiredRevision??null,
      ),
      ...audiences.map((a) => audience.audienceAssertion(a.node_id, a.members)),
      this.statement(
        `SELECT EXISTS(SELECT 1 FROM json_each(?) v JOIN node_instances n ON n.id=json_extract(v.value,'$.node_id')
         WHERE n.machine_id=? AND n.archived_at IS NULL AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=json_extract(v.value,'$.revision')
         AND NOT EXISTS(SELECT 1 FROM node_connection_metadata c WHERE c.node_id=n.id
           AND c.deferred IS json_extract(v.value,'$.deferred') AND c.deferred_revision IS json_extract(v.value,'$.deferred_revision'))) AS missing`,
        JSON.stringify(metadata),
        machineId,
      ),
    ]);
    if (
      checks.slice(0, -1).some((r) => (r.results[0] as { ok: number }).ok !== 1)
    )
      throw new AppError(
        "revision_conflict",
        409,
        "节点身份或权限已改变，请重试。",
      );
    if (!(checks.at(-1)!.results[0] as { missing: number }).missing) return;
    await this.assertAndBackfill(
      hash,
      machineId,
      revision,
      audiences,
      metadata,
      desiredRevision,
    );
  }
  private async assertAndBackfill(
    hash: string,
    machineId: string,
    revision: number,
    audiences: { node_id: string; members: string[] }[],
    metadata: NodeMetadata[],
    desiredRevision?:number,
  ) {
    const guard = crypto.randomUUID(),
      audience = new ManagedSourceAudienceRepository(this.db);
    try {
      await this.db.batch([
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND m.id=? AND m.revision=? AND m.desired_revision=coalesce(?,m.desired_revision) AND m.enrollment_state='paired' AND owner.status='active') THEN 1 ELSE 0 END",
          guard,
          hash,
          machineId,
          revision,
          desiredRevision??null,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        ...audiences.flatMap((a) =>
          audience.audienceGuard(a.node_id, a.members),
        ),
        ...(metadata.length
          ? [
              this.statement(
                `INSERT INTO node_connection_metadata(node_id,tls_required,deferred,deferred_revision)
                 SELECT n.id,json_extract(v.value,'$.tls_required'),json_extract(v.value,'$.deferred'),json_extract(v.value,'$.deferred_revision')
                 FROM json_each(?) v JOIN node_instances n ON n.id=json_extract(v.value,'$.node_id')
                 WHERE n.machine_id=? AND n.archived_at IS NULL AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=json_extract(v.value,'$.revision')
                 ON CONFLICT(node_id) DO UPDATE SET deferred=excluded.deferred,deferred_revision=excluded.deferred_revision
                 WHERE deferred IS NOT excluded.deferred OR deferred_revision IS NOT excluded.deferred_revision`,
                JSON.stringify(metadata),
                machineId,
              ),
            ]
          : []),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "节点身份或权限已改变，请重试。",
        );
      throw error;
    }
  }
  async apply(
    hash: string,
    machineId: string,
    machineRevision: number,
    changes: AudienceChange[],
  ) {
    const parsed = z.array(changeSchema).min(1).max(100).safeParse(changes);
    if (
      !/^[a-f0-9]{64}$/.test(hash) ||
      !z.uuid().safeParse(machineId).success ||
      !Number.isSafeInteger(machineRevision) ||
      machineRevision < 1 ||
      machineRevision >= Number.MAX_SAFE_INTEGER ||
      !parsed.success ||
      new Set(changes.map((c) => c.node_id)).size !== changes.length
    )
      throw new AppError("invalid_input", 400, "节点身份更新无效。");
    const guard = crypto.randomUUID(),
      now = new Date().toISOString();
    const statements = [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND m.id=? AND m.revision=? AND m.desired_revision<9007199254740991 AND m.enrollment_state='paired' AND owner.status='active') THEN 1 ELSE 0 END`,
        guard,
        hash,
        machineId,
        machineRevision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
    const audience = new ManagedSourceAudienceRepository(this.db),
      sources = new ManagedSourceLifecycleRepository(this.db);
    for (const c of parsed.data) {
      statements.push(
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM node_instances n WHERE n.id=? AND n.machine_id=? AND n.sharing_managed=1 AND n.archived_at IS NULL AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=?) THEN 1 ELSE 0 END`,
          guard,
          c.node_id,
          machineId,
          c.revision,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        ...audience.audienceGuard(c.node_id, c.desired_members ?? c.members),
        this.statement(
          "INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(?,?,?,?,?)",
          c.node_id,
          machineId,
          c.revision + 1,
          c.ciphertext,
          now,
        ),
        this.statement(
          "INSERT INTO node_version_members(node_id,revision,member_id) SELECT ?,?,value FROM json_each(?)",
          c.node_id,
          c.revision + 1,
          JSON.stringify(c.members),
        ),
        this.statement(
          "UPDATE node_config_versions SET sealed=1 WHERE node_id=? AND revision=?",
          c.node_id,
          c.revision + 1,
        ),
        this.statement(
          "UPDATE node_dns_expectations SET node_revision=?,revision=revision+1 WHERE node_id=? AND node_revision=? AND EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=? AND operation_kind='create' AND state IN ('waiting_address','pending'))",
          c.revision + 1, c.node_id, c.revision, c.node_id,
        ),
        this.statement(
          "UPDATE node_certificate_selections SET member_revision=? WHERE node_id=? AND COALESCE(member_revision,(SELECT node_revision FROM certificate_deployments WHERE request_id=node_certificate_selections.request_id))=?",
          c.revision + 1, c.node_id, c.revision,
        ),
        ...sources.changed(c.node_id),
        this.statement(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,resource_revision) SELECT ?,owner_id,'agent.node_members_reconciled',?,?,? FROM machines WHERE id=?",
          crypto.randomUUID(),
          c.node_id,
          now,
          c.revision + 1,
          machineId,
        ),
      );
    }
    statements.push(
      this.statement(
        "UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=?",
        machineId,
      ),
    );
    try {
      await this.db.batch(statements);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "节点身份或权限已改变，请重试。",
        );
      throw error;
    }
  }
}
