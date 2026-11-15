import {agentSlotsSQL} from "../domain/agent-capacity.ts";
import {machineCertificateSummary} from "./machine-certificate-summary.ts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { machineRecordSchema, machineInputSchema, machineSchema, type MachineInput } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";

// All member operations preserve ownership; keys additionally require explicit scopes and resource access.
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
  async revokeMachine(p: Principal, machineId: string, revision: number, now: number) {
    if(p.kind === "key" && (!p.scopes?.includes("machines:enroll") || !p.policy?.machines?.existing_ids.includes(machineId))) throw new AppError("forbidden",403,"密钥没有此服务器的凭证管理权限。");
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
    if(p.kind === "key" && (!p.scopes?.includes("machines:write") || p.policy?.machines?.allow_create !== true)) throw new AppError("forbidden",403,"密钥不能创建服务器。");
    const data = machineInputSchema.parse(input);
    await this.write(p, "machine.created", id, [this.statement(
      "INSERT INTO machines(id,owner_id,name,created_at) VALUES(?,?,?,?)",
      id, p.id, data.name, createdAt,
    ),...(p.kind === "key" ? [
      this.statement("UPDATE api_keys SET resource_policy=json_insert(resource_policy,'$.machines.existing_ids[#]',?) WHERE id=? AND json_extract(resource_policy,'$.machines.allow_create')=1 AND json_array_length(resource_policy,'$.machines.existing_ids')<100",id,p.key_id!),
      ...this.guard(),
    ] : [])]);
  }
  async list(p: Principal, cursor = "", id?: string, filters:{q?:string;connection?:string}={}, now=Date.now()) {
    if(p.kind === "key" && !p.scopes?.includes("machines:read")) throw new AppError("forbidden",403,"密钥没有服务器读取权限。");
    const result = await this.db.batch([
      ...this.principalGuard(p),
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
        AND (?='all' OR CASE WHEN enrollment_state<>'paired' THEN enrollment_state WHEN julianday(last_received_at) IS NULL OR julianday(last_received_at)>julianday(?) THEN 'unknown' WHEN julianday(last_received_at)<julianday(?) THEN 'stale' ELSE 'connected' END=?) ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=machines.id))" : ""} ORDER BY id LIMIT 51`, p.id, id ?? cursor,filters.q??"",filters.connection??"all",new Date(now).toISOString(),new Date(now-90000).toISOString(),filters.connection??"all",...(p.kind === "key" ? [p.hash] : [])),
    ]);
    return (result.at(-1)!.results as Record<string, unknown>[]).map(({summary_nodes,summary_snapshot,...row}) => {
      const machine=machineSchema.parse({...row,node_counts:JSON.parse(row.node_counts as string),record:JSON.parse(row.record as string),heartbeat:row.heartbeat===null?null:JSON.parse(row.heartbeat as string)});
      return {...machine,certificate_summary:machineCertificateSummary(machine,summary_nodes as string,summary_snapshot as string|null,now)};
    });
  }
  async rename(p: Principal, id: string, revision: number, input: MachineInput) {
    if(p.kind === "key" && (!p.scopes?.includes("machines:write") || !p.policy?.machines?.existing_ids.includes(id)))
      throw new AppError("forbidden",403,"密钥没有修改此服务器的权限。");
    if(!Number.isSafeInteger(revision) || revision < 1) throw new AppError("invalid_input",400,"版本无效。");
    const data = machineInputSchema.parse(input);
    const guard = crypto.randomUUID();
    await this.write(p, "machine.updated", id, [
      this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_runtime WHERE id=? AND owner_id=? AND revision=?) THEN 1 ELSE 0 END", guard, id, p.id, revision),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement("UPDATE machines SET name=?,revision=revision+1 WHERE id=? AND owner_id=?", data.name, id, p.id),
    ]);
  }
  async setRecord(p:Principal,id:string,revision:number,input:unknown) {
    if(p.kind === "key" && (!p.scopes?.includes("machines:write") || !p.policy?.machines?.existing_ids.includes(id))) throw new AppError("forbidden",403,"密钥没有此服务器的修改权限。");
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
    if(p.kind === "key" && (!p.scopes?.includes("machines:enroll") || !p.policy?.machines?.existing_ids.includes(machineId))) throw new AppError("forbidden",403,"密钥没有此服务器的配对权限。");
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
