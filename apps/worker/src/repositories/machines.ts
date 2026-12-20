import {agentSlotsSQL} from "../domain/agent-capacity.ts";
import {machineCertificateSummary} from "./machine-certificate-summary.ts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { machineDeleteImpactSchema, type MachineDeleteImpact, type MachineCalibration, machineRecordSchema, machineInputSchema, machineSchema, type MachineInput } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";

const deleteImpactSQL = `SELECT m.id,m.owner_id,m.revision AS machine_revision,
 (SELECT count(*) FROM node_instances n WHERE n.machine_id=m.id AND n.archived_at IS NULL) AS nodes,
 (SELECT count(DISTINCT sub.id) FROM subscriptions sub,json_each(sub.inputs) i
 WHERE json_extract(i.value,'$.source_id') IN (SELECT source_id FROM machine_managed_sources WHERE machine_id=m.id)) AS subscriptions,
 (SELECT count(*) FROM node_instances n WHERE n.machine_id=m.id AND n.archived_at IS NULL AND
 (EXISTS(SELECT 1 FROM node_domain_bindings WHERE node_id=n.id) OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state='configured'))) AS dns_nodes,
 EXISTS(SELECT 1 FROM node_instances n WHERE n.machine_id=m.id AND n.archived_at IS NULL AND
 (EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN ('confirmed','cancelled'))
 OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state IN ('pending','submitting','unconfirmed','cleaning')))) AS dns_pending
 FROM machines m WHERE m.deleted_at IS NULL`;

// Member sessions and keys share the same ownership checks.
export class MachineRepository extends CircleRepository {
  async pendingEnrollmentMachine(hash:string,now:number){return this.statement("SELECT machine_id FROM machine_enrollments WHERE token_hash=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?",hash,now).first<string>("machine_id")}
  async recoverEnrollment(tokenHash: string, credentialHash: string, now: number) {
    if (![tokenHash,credentialHash].every((v)=>/^[a-f0-9]{64}$/.test(v)) || !Number.isSafeInteger(now) || now<0) return null;
    return this.statement("SELECT m.id AS machine_id,c.id AS credential_id FROM machine_enrollments e JOIN machine_runtime m ON m.id=e.machine_id JOIN machine_credentials c ON c.id=e.credential_id AND c.machine_id=m.id JOIN members owner ON owner.id=m.owner_id WHERE e.token_hash=? AND c.token_hash=? AND e.consumed_at IS NOT NULL AND e.consumed_at<=? AND e.expires_at>? AND e.revoked_at IS NULL AND c.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active'",tokenHash,credentialHash,now,now).first<{machine_id:string;credential_id:string}>();
  }
  // Preliminary authentication only. Mutating report transactions must recheck this identity.
  async machineIdentity(tokenHash: string) {
    if (!/^[a-f0-9]{64}$/.test(tokenHash)) return null;
    return this.statement("SELECT c.id AS credential_id,m.id AS machine_id,m.owner_id FROM machine_credentials c JOIN machine_runtime m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active'", tokenHash).first<{credential_id:string;machine_id:string;owner_id:string}>();
  }
  async deleteImpact(p: Principal, id: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT machine_revision,nodes,subscriptions,dns_nodes,dns_pending FROM (${deleteImpactSQL}) WHERE id=? AND owner_id=?`,
        id,
        p.id,
      ),
    ]);
    const row = result.at(-1)?.results[0] as
      Record<string, unknown> | undefined;
    if (!row) throw new AppError("not_found", 404, "服务器不存在。");
    return machineDeleteImpactSchema.parse({
      ...row,
      dns_pending: !!row.dns_pending,
    });
  }
  async changeConnection(
    p: Principal,
    id: string,
    revision: number,
    now: number,
    impact?: MachineDeleteImpact,
  ) {
    const guard = crypto.randomUUID(),
      stamp = new Date(now * 1000).toISOString();
    const active =
      "SELECT id FROM node_instances WHERE machine_id=? AND archived_at IS NULL";
    await this.write(
      p,
      impact ? "machine.deleted" : "machine.pairing_reset",
      id,
      [
        impact
          ? this.statement(
              `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,EXISTS(SELECT 1 FROM (${deleteImpactSQL}) WHERE id=? AND owner_id=? AND machine_revision=? AND nodes=? AND subscriptions=? AND dns_nodes=? AND dns_pending=0)`,
              guard,
              id,
              p.id,
              revision,
              impact.nodes,
              impact.subscriptions,
              impact.dns_nodes,
            )
          : this.statement(
              "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,EXISTS(SELECT 1 FROM machine_runtime WHERE id=? AND owner_id=? AND revision=? AND enrollment_state IN ('paired','revoked'))",
              guard,
              id,
              p.id,
              revision,
            ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        ...(impact
          ? [
              this.statement(
                `INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason)
          SELECT operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,?,'node_archived' FROM node_domain_bindings WHERE node_id IN (${active})`,
                now,
                id,
              ),
              this.statement(
                `DELETE FROM node_domain_bindings WHERE node_id IN (${active})`,
                id,
              ),
              this.statement(
                "UPDATE sources SET revision=revision+1,deleted_at=? WHERE kind='managed' AND owner_id=? AND id IN (SELECT source_id FROM machine_managed_sources WHERE machine_id=?)",
                stamp,
                p.id,
                id,
              ),
              this.statement(
                `DELETE FROM source_managed_nodes WHERE node_id IN (${active})`,
                id,
              ),
              this.statement(
                "UPDATE node_instances SET archived_at=? WHERE machine_id=? AND archived_at IS NULL",
                stamp,
                id,
              ),
              this.statement(
                "DELETE FROM node_listeners WHERE machine_id=?",
                id,
              ),
            ]
          : []),
        this.statement(
          "UPDATE machine_credentials SET revoked_at=? WHERE machine_id=? AND revoked_at IS NULL",
          now,
          id,
        ),
        this.statement(
          "UPDATE machine_enrollments SET revoked_at=? WHERE machine_id=? AND revoked_at IS NULL",
          now,
          id,
        ),
        this.statement(
          "UPDATE machines SET enrollment_state=?,deleted_at=?,revision=revision+1,reset_generation=COALESCE((SELECT max(generation) FROM machine_heartbeat_boots WHERE machine_id=?),0) WHERE id=?",
          impact ? "revoked" : "pending",
          impact ? stamp : null,
          id,
          id,
        ),
      ],
    );
  }
  async revokeMachine(p: Principal, machineId: string, revision: number, now: number) {

    if(!Number.isSafeInteger(revision) || revision<1) throw new AppError("invalid_input",400,"版本无效。");
    if (!Number.isSafeInteger(now) || now < 0) throw new AppError("invalid_input",400,"时间无效。");
    const guard = crypto.randomUUID();
    await this.write(p,"machine.revoked",machineId,[
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_runtime WHERE id=? AND owner_id=? AND revision=?) THEN 1 ELSE 0 END",guard,machineId,p.id,revision),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?",guard),
      this.statement("UPDATE machine_credentials SET revoked_at=? WHERE machine_id=? AND revoked_at IS NULL",now,machineId),
      this.statement("UPDATE machine_enrollments SET revoked_at=? WHERE machine_id=? AND revoked_at IS NULL",now,machineId),
      this.statement("UPDATE machines SET enrollment_state='revoked',revision=revision+1 WHERE id=?",machineId),
    ]);
  }
  async consumeEnrollment(tokenHash: string, credentialHash: string, now: number,capacity:number|null=null) {
    if (![tokenHash, credentialHash].every((v) => /^[a-f0-9]{64}$/.test(v)) || tokenHash === credentialHash || !Number.isSafeInteger(now) || now < 0)
      throw new AppError("invalid_input", 400, "配对参数无效。");
    const guard = crypto.randomUUID(), credentialId = crypto.randomUUID();
    try {
      const results = await this.db.batch([
        this.statement(`INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_enrollments e JOIN machine_runtime m ON m.id=e.machine_id JOIN members owner ON owner.id=m.owner_id WHERE e.token_hash=? AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.created_at<=? AND e.expires_at>? AND m.enrollment_state='pending' AND owner.status='active') AND (? IS NULL OR (${agentSlotsSQL})<?) THEN 1 ELSE 0 END`, guard, tokenHash, now, now,capacity,(await this.pendingEnrollmentMachine(tokenHash,now))??'',now,capacity),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement("INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) SELECT ?,machine_id,?,? FROM machine_enrollments WHERE token_hash=?", credentialId, credentialHash, now, tokenHash),
        this.statement("UPDATE machine_enrollments SET consumed_at=?,credential_id=? WHERE token_hash=?", now, credentialId, tokenHash),
        this.statement("UPDATE machines SET enrollment_state='paired',revision=revision+1 WHERE id=(SELECT machine_id FROM machine_enrollments WHERE token_hash=?)", tokenHash),
        this.statement("SELECT machine_id FROM machine_credentials WHERE id=?", credentialId),
      ]);
      return { machine_id: (results.at(-1)!.results[0] as {machine_id:string}).machine_id, credential_id: credentialId };
    } catch (error) {
      if (String(error).includes("constraint failed"))
        throw new AppError("enrollment_unavailable", 409, "配对令牌已失效或已使用。");
      throw error;
    }
  }
  async create(p: Principal, id: string, input: MachineInput, createdAt=new Date().toISOString()) {

    const data = machineInputSchema.parse(input);
    await this.write(p, "machine.created", id, [this.statement(
      "INSERT INTO machines(id,owner_id,name,created_at) VALUES(?,?,?,?)",
      id, p.id, data.name, createdAt,
    ),]);
  }
  async list(p: Principal, cursor = "", id?: string, filters:{q?:string;connection?:string}={}, now=Date.now()) {

    const result = await this.db.batch([
      this.memberReadCheck(p),
      this.statement(`SELECT id,owner_id,name,revision,enrollment_state,desired_revision,last_received_at,heartbeat,created_at,record,
        (SELECT json_object('current',COUNT(CASE WHEN archived_at IS NULL THEN 1 END),'paused',COUNT(CASE WHEN archived_at IS NULL AND paused=1 THEN 1 END),'archived',COUNT(archived_at)) FROM node_instances WHERE machine_id=machines.id) AS node_counts,
        (SELECT json_object('boot_id',json_extract(payload,'$.boot_id'),'sequence',json_extract(payload,'$.sequence'),'applied_revision',json_extract(payload,'$.applied_revision'),'sampled_at',json_extract(payload,'$.sampled_at')) FROM machine_presence_runtime WHERE machine_id=machines.id) AS summary_snapshot,
        (SELECT json_group_array(json_object(
          'paused',n.paused,
          'tls_required',COALESCE(metadata.tls_required,CASE WHEN n.protocol='shadowsocks' THEN 0 WHEN n.protocol IN ('http','socks') THEN NULL ELSE 1 END),
          'revision',(SELECT MAX(v.revision) FROM node_config_versions v WHERE v.node_id=n.id AND v.sealed=1),
          'reported_revision',json_extract(observation.value,'$.revision'),
          'certificate',json_extract(observation.value,'$.certificate')
        )) FROM node_instances n
          LEFT JOIN node_connection_metadata metadata ON metadata.node_id=n.id
          LEFT JOIN machine_presence_runtime presence ON presence.machine_id=n.machine_id
          LEFT JOIN json_each(presence.payload,'$.nodes') observation ON json_extract(observation.value,'$.node_id')=n.id
          WHERE n.machine_id=machines.id AND n.archived_at IS NULL) AS summary_nodes
        FROM machine_runtime AS machines WHERE owner_id=? AND id${id ? "=" : ">"}? AND instr(lower(name),lower(?))>0
        AND (?='all' OR CASE WHEN enrollment_state<>'paired' THEN enrollment_state WHEN julianday(last_received_at) IS NULL OR julianday(last_received_at)>julianday(?) THEN 'unknown' WHEN julianday(last_received_at)<julianday(?) THEN 'stale' ELSE 'connected' END=?)  ORDER BY id LIMIT 51`, p.id, id ?? cursor,filters.q??"",filters.connection??"all",new Date(now).toISOString(),new Date(now-90000).toISOString(),filters.connection??"all",),
    ]);
    if ((result[0].results[0] as {allowed:number})?.allowed !== 1) throw new AppError("forbidden",403,"服务器读取权限已改变。");
    return (result.at(-1)!.results as Record<string, unknown>[]).map(({summary_nodes,summary_snapshot,...row}) => {
      const machine=machineSchema.parse({...row,node_counts:JSON.parse(row.node_counts as string),record:JSON.parse(row.record as string),heartbeat:row.heartbeat===null?null:JSON.parse(row.heartbeat as string)});
      return {...machine,certificate_summary:machineCertificateSummary(machine,summary_nodes as string,summary_snapshot as string|null,now)};
    });
  }
  async rename(p: Principal, id: string, revision: number, input: MachineInput) {

    if(!Number.isSafeInteger(revision) || revision < 1) throw new AppError("invalid_input",400,"版本无效。");
    const data = machineInputSchema.parse(input);
    const guard = crypto.randomUUID();
    await this.write(p, "machine.updated", id, [
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_runtime WHERE id=? AND owner_id=? AND revision=?) THEN 1 ELSE 0 END", guard, id, p.id, revision),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement("UPDATE machines SET name=?,revision=revision+1 WHERE id=? AND owner_id=?", data.name, id, p.id),
    ]);
  }
  async calibrate(p: Principal, id: string, revision: number, input: MachineCalibration, at: string) {
    const guard = crypto.randomUUID();
    await this.write(p, "machine.traffic_calibrated", id, [
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL) THEN 1 ELSE 0 END", guard, id, p.id, revision),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement("UPDATE machines SET revision=revision+1 WHERE id=?", id),
      input.used_bytes === null
        ? this.statement("DELETE FROM machine_traffic_calibrations WHERE machine_id=?", id)
        : this.statement(`INSERT INTO machine_traffic_calibrations(machine_id,period_start,calibrated_at,used_bytes)
          VALUES(?,?,?,?) ON CONFLICT(machine_id) DO UPDATE SET period_start=excluded.period_start,
          calibrated_at=excluded.calibrated_at,used_bytes=excluded.used_bytes`, id, input.period_start, at, input.used_bytes),
    ]);
  }
  async setRecord(p:Principal,id:string,revision:number,input:unknown) {

    const parsed=machineRecordSchema.safeParse(input);
    if(!parsed.success || !Number.isSafeInteger(revision) || revision<1) throw new AppError("invalid_input",400,"记录或版本无效。");
    const guard=crypto.randomUUID();
    await this.write(p,"machine.record_updated",id,[
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_runtime WHERE id=? AND owner_id=? AND revision=?) THEN 1 ELSE 0 END",guard,id,p.id,revision),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?",guard),
      this.statement("UPDATE machines SET record=?,revision=revision+1 WHERE id=?",JSON.stringify(parsed.data),id),
    ]);
  }
  async issueEnrollment(p: Principal, machineId: string, revision: number, tokenHash: string, now: number, enrollmentId=crypto.randomUUID(), capacity:number|null=null) {

    if (!/^[a-f0-9]{64}$/.test(tokenHash) || !Number.isSafeInteger(now) || now < 0)
      throw new AppError("invalid_input", 400, "配对令牌参数无效。");
    const guard = crypto.randomUUID(), id = enrollmentId, expiresAt = now + 600;
    await this.write(p, "machine.enrollment_issued", machineId, [
      this.statement(`INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_runtime WHERE id=? AND owner_id=? AND revision=? AND enrollment_state='pending') AND (? IS NULL OR (${agentSlotsSQL})<?) THEN 1 ELSE 0 END`, guard, machineId, p.id, revision,capacity,machineId,now,capacity),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement("UPDATE machine_enrollments SET revoked_at=? WHERE machine_id=? AND consumed_at IS NULL AND revoked_at IS NULL", now, machineId),
      this.statement("INSERT INTO machine_enrollments(id,machine_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)", id, machineId, tokenHash, now, expiresAt),
      this.statement("UPDATE machines SET revision=revision+1 WHERE id=?", machineId),
    ]);
    return { id, expires_at: expiresAt, revision: revision + 1 };
  }
}
