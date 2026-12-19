import { usageSampleOrder } from "../domain/usage-sample-time.ts";
import { agentUsageBatchSchema } from "@palsproxy/contracts";
import { MachineRepository } from "./machines.ts";
import { digest } from "../services/setup.ts";
import { AppError } from "../services/errors.ts";

// Batch identity, high-water counters and byte deltas commit together. Time
// buckets remain separate: received-time deltas are not exact hourly traffic.
// Valid assertions select zero rows; only failure attempts ok=0 and aborts
// the batch. Keep no-op DELETE slots so transaction result offsets stay stable.
export class AgentUsageRepository extends MachineRepository {
  async receive(
    tokenHash: string,
    input: unknown,
    receivedAt = new Date().toISOString(),
  ) {
    const { batch, now, sampleOrder } = prepareUsageBatch(
      tokenHash,
      input,
      receivedAt,
    );
    const identity = await this.machineIdentity(tokenHash);
    if (!identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    const payload = JSON.stringify(batch),
      hash = await digest(payload),
      members = JSON.stringify(batch.members.map((m) => m.member_id)),
      guard = crypto.randomUUID();
    try {
      const results = await this.db.batch([
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE NOT COALESCE(CASE WHEN EXISTS(SELECT 1 FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND m.id=? AND m.enrollment_state='paired' AND owner.status='active') THEN 1 ELSE 0 END,0)",
          guard,
          tokenHash,
          identity.machine_id,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE NOT COALESCE(CASE WHEN EXISTS(SELECT 1 FROM node_config_versions WHERE node_id=? AND machine_id=? AND revision=? AND sealed=1 AND julianday(?)>=julianday(created_at)-5.0/1440)
          AND (SELECT count(*) FROM node_version_members WHERE node_id=? AND revision=?)=json_array_length(?)
          AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM node_version_members WHERE node_id=? AND revision=? AND member_id=j.value)) THEN 1 ELSE 0 END,0)`,
          guard,
          batch.node_id,
          identity.machine_id,
          batch.revision,
          batch.sampled_at,
          batch.node_id,
          batch.revision,
          members,
          members,
          batch.node_id,
          batch.revision,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          "INSERT INTO node_usage_epochs(machine_id,node_id,epoch,revision,created_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
          identity.machine_id,
          batch.node_id,
          batch.epoch,
          batch.revision,
          new Date(now).toISOString(),
        ),
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE NOT COALESCE(CASE WHEN EXISTS(SELECT 1 FROM node_usage_epochs WHERE machine_id=? AND node_id=? AND epoch=? AND revision=?) AND NOT EXISTS(SELECT 1 FROM node_usage_batches WHERE machine_id=? AND batch_id=? AND payload_hash<>?) AND NOT EXISTS(SELECT 1 FROM node_usage_receipts WHERE machine_id=? AND batch_id=? AND payload_hash<>?) THEN 1 ELSE 0 END,0)",
          guard,
          identity.machine_id,
          batch.node_id,
          batch.epoch,
          batch.revision,
          identity.machine_id,
          batch.batch_id,
          hash,
          identity.machine_id,
          batch.batch_id,
          hash,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE NOT COALESCE(CASE WHEN NOT EXISTS(
          SELECT 1 FROM json_each(?) j JOIN node_usage_current_counters c ON c.machine_id=? AND c.node_id=? AND c.epoch=? AND c.member_id=json_extract(j.value,'$.member_id')
          WHERE (?>=c.sampled_at AND (CAST(json_extract(j.value,'$.upload_bytes') AS INTEGER)<CAST(c.upload_bytes AS INTEGER) OR CAST(json_extract(j.value,'$.download_bytes') AS INTEGER)<CAST(c.download_bytes AS INTEGER)))
          OR (?<=c.sampled_at AND (CAST(json_extract(j.value,'$.upload_bytes') AS INTEGER)>CAST(c.upload_bytes AS INTEGER) OR CAST(json_extract(j.value,'$.download_bytes') AS INTEGER)>CAST(c.download_bytes AS INTEGER)))
        ) THEN 1 ELSE 0 END,0)`,
          guard,
          JSON.stringify(batch.members),
          identity.machine_id,
          batch.node_id,
          batch.epoch,
          sampleOrder,
          sampleOrder,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          `INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) SELECT ?,?,?,?,?,?,?,?,(
 SELECT json_group_array(json_object('member_id',json_extract(j.value,'$.member_id'),
 'upload_bytes',CAST(MAX(0,CAST(json_extract(j.value,'$.upload_bytes') AS INTEGER)-COALESCE(CAST(c.upload_bytes AS INTEGER),0)) AS TEXT),
 'download_bytes',CAST(MAX(0,CAST(json_extract(j.value,'$.download_bytes') AS INTEGER)-COALESCE(CAST(c.download_bytes AS INTEGER),0)) AS TEXT)))
 FROM json_each(?) j LEFT JOIN node_usage_current_counters c ON c.machine_id=? AND c.node_id=? AND c.epoch=? AND c.member_id=json_extract(j.value,'$.member_id')
 ) WHERE NOT EXISTS(SELECT 1 FROM node_usage_receipts WHERE machine_id=? AND batch_id=?) ON CONFLICT DO NOTHING`,
          identity.machine_id,
          batch.batch_id,
          batch.node_id,
          batch.epoch,
          hash,
          payload,
          batch.sampled_at,
          new Date(now).toISOString(),
          JSON.stringify(batch.members),
          identity.machine_id,
          batch.node_id,
          batch.epoch,
          identity.machine_id,
          batch.batch_id,
        ),
        this.statement("SELECT changes() AS inserted"),
      ]);
      return {
        batch_id: batch.batch_id,
        replayed:
          (results.at(-1)!.results[0] as { inserted: number }).inserted === 0,
      };
    } catch (error) {
      if (String(error).includes("CHECK constraint failed")) {
        if (!(await this.machineIdentity(tokenHash)))
          throw new AppError(
            "authentication_required",
            401,
            "机器凭证已失效。",
          );
        throw new AppError(
          "usage_batch_conflict",
          409,
          "用量批次与历史授权或已保存内容不一致。",
        );
      }
      throw error;
    }
  }
}

export function prepareUsageBatch(
  tokenHash: string,
  input: unknown,
  receivedAt: string,
) {
  const parsed = agentUsageBatchSchema.safeParse(input),
    now = Date.parse(receivedAt);
  if (
    !parsed.success ||
    !/^[a-f0-9]{64}$/.test(tokenHash) ||
    !Number.isFinite(now)
  )
    throw new AppError("invalid_input", 400, "用量批次无效。");
  const batch = {
    ...parsed.data,
    members: [...parsed.data.members].sort((a, b) =>
      a.member_id < b.member_id ? -1 : a.member_id > b.member_id ? 1 : 0,
    ),
  };
  if (batch.accesses) {
    const totals=new Map(batch.members.map(m=>[m.member_id,{up:BigInt(m.upload_bytes),down:BigInt(m.download_bytes)}]));
    const seen=new Set<string>();
    batch.accesses.sort((a,b)=>a.access_id.localeCompare(b.access_id));
    for(const entry of batch.accesses){
      const sum=totals.get(entry.member_id);
      if(!sum || seen.has(entry.access_id))throw new AppError("usage_batch_conflict",409,"订阅计量身份不一致。");
      seen.add(entry.access_id);
      sum.up-=BigInt(entry.upload_bytes);
      sum.down-=BigInt(entry.download_bytes);
    }
    if([...totals.values()].some(s=>s.up!==0n||s.down!==0n))
      throw new AppError("usage_batch_conflict",409,"订阅用量与成员合计不一致。");
  }
  const sampled = Date.parse(batch.sampled_at);
  const sampleOrder = usageSampleOrder(batch.sampled_at);
  if (sampled > now + 300_000 || sampled < now - 7 * 86400_000)
    throw new AppError(
      "usage_sample_expired",
      409,
      "用量采样时间超出补报范围。",
    );

  return { batch, now, sampleOrder };
}
