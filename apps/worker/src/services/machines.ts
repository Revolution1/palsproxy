import { PgMachineFleet } from "../repositories/postgres/machine-fleet.ts";
import { PgMachineDirectory } from "../repositories/postgres/machine-directory.ts";
import { machineMutationStore } from "../repositories/machine-mutation-store.ts";
import { AgentCapacityService } from "./agent-capacity.ts";
import { agentSlotLimit } from "../domain/agent-capacity.ts";
import { MachineFleetRepository } from "../repositories/machine-fleet.ts";
import {
  machineListQuerySchema,
  type MachineCalibration,
  type MachineDeleteImpact,
  machineInputSchema,
  machineSchema,
  machinesResponseSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { MachineRepository } from "../repositories/machines.ts";
import { AppError } from "./errors.ts";
import { idempotent } from "./idempotency.ts";
import { nowSeconds } from "./auth.ts";
import { cycleStart } from "./traffic.ts";
import { pairingCode } from "./pairing-code.ts";
import { digest } from "./setup.ts";

export class MachineService {
  readonly writes: ReturnType<typeof machineMutationStore>;
  get repo(): Pick<MachineRepository, "list"> {
    return this.env.DATABASE_PROVIDER === "postgres"
      ? new PgMachineDirectory(this.env)
      : new MachineRepository(this.env.DB);
  }
  readonly p: Principal;
  readonly env: Bindings;
  constructor(env: Bindings, p: Principal) {
    this.p = p;
    this.env = env;
    this.writes = machineMutationStore(env, p);
  }
  async create(input: unknown, requestKey?: string) {
    const parsed = machineInputSchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "服务器输入无效。");

    return idempotent(
      this.env,
      this.writes,
      this.p,
      "POST /machines",
      requestKey,
      parsed.data,
      async (prepare) => {
        const machine = machineSchema.parse({
          id: crypto.randomUUID(),
          owner_id: this.p.id,
          name: parsed.data.name,
          revision: 1,
          enrollment_state: "pending",
          node_counts: { current: 0, paused: 0, archived: 0 },
          desired_revision: 0,
          last_received_at: null,
          heartbeat: null,
          created_at: new Date().toISOString(),
        });
        await prepare(machine, "machine", machine.id);
        await this.writes.create(
          this.p,
          machine.id,
          parsed.data,
          machine.created_at,
        );
        return machine;
      },
    );
  }
  async list(input: unknown = {}) {
    const parsed = machineListQuerySchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "服务器筛选参数无效。");
    const { cursor, q, connection } = parsed.data;
    const rows = await this.repo.list(this.p, cursor ?? "", undefined, {
      q,
      connection,
    });
    return machinesResponseSchema.parse({
      items: rows.slice(0, 50),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    });
  }
  async issueEnrollment(id: string, revision: number, requestKey?: string) {
    if (
      !z.uuid().safeParse(id).success ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      throw new AppError("invalid_input", 400, "配对请求无效。");

    return idempotent(
      this.env,
      this.writes,
      this.p,
      "POST /machines/" + id + "/enrollment",
      requestKey,
      { revision },
      async (prepare) => {
        const token = pairingCode("agent", id),
          now = nowSeconds(),
          enrollmentId = crypto.randomUUID();
        const result = {
          token,
          machine_id: id,
          revision: revision + 1,
          expires_at: now + 600,
        };
        await new AgentCapacityService(this.env).assertSlot(id);
        await prepare(result, "machine_enrollment", enrollmentId);
        try {
          await this.writes.issueEnrollment(
            this.p,
            id,
            revision,
            await digest(token),
            now,
            enrollmentId,
            agentSlotLimit(this.env),
          );
        } catch (error) {
          await new AgentCapacityService(this.env).assertSlot(id);
          throw error;
        }
        return result;
      },
    );
  }
  async fleet() {
    return (
      this.env.DATABASE_PROVIDER === "postgres"
        ? new PgMachineFleet(this.env)
        : new MachineFleetRepository(this.env.DB)
    ).read(this.p);
  }
  async get(id: string) {
    if (!z.uuid().safeParse(id).success)
      throw new AppError("invalid_input", 400, "服务器 ID 无效。");
    const row = (await this.repo.list(this.p, "", id))[0];
    if (!row) throw new AppError("not_found", 404, "服务器不存在。");
    return row;
  }
  async rename(id: string, revision: number, input: unknown) {
    const parsed = machineInputSchema.safeParse(input);
    if (!z.uuid().safeParse(id).success || !parsed.success)
      throw new AppError("invalid_input", 400, "服务器输入无效。");
    if (this.env.DATABASE_PROVIDER === "postgres") await this.get(id);
    await machineMutationStore(this.env, this.p).rename(
      this.p,
      id,
      revision,
      parsed.data,
    );
    return { ok: true as const };
  }
  async deleteImpact(id: string) {
    await this.get(id);
    return machineMutationStore(this.env, this.p).deleteImpact(this.p, id);
  }
  async changeConnection(
    id: string,
    revision: number,
    impact?: MachineDeleteImpact,
  ) {
    if (
      !z.uuid().safeParse(id).success ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      throw new AppError("invalid_input", 400, "服务器或版本无效。");
    if (impact && (impact.machine_revision !== revision || impact.dns_pending))
      throw new AppError(
        "revision_conflict",
        409,
        "请刷新后重新确认删除影响。",
      );
    await machineMutationStore(this.env, this.p).changeConnection(
      this.p,
      id,
      revision,
      nowSeconds(),
      impact,
    );
    return { ok: true as const };
  }
  async revoke(id: string, revision: number) {
    if (!z.uuid().safeParse(id).success)
      throw new AppError("invalid_input", 400, "服务器 ID 无效。");
    if (this.env.DATABASE_PROVIDER === "postgres") await this.get(id);
    await machineMutationStore(this.env, this.p).revokeMachine(
      this.p,
      id,
      revision,
      nowSeconds(),
    );
    return { ok: true as const };
  }
  async calibrate(id: string, revision: number, input: MachineCalibration) {
    const machine = await this.get(id);
    const now = new Date();
    if (machine.revision !== revision ||
        cycleStart(now, machine.record.reset_day ?? 1) !== input.period_start)
      throw new AppError("revision_conflict", 409, "套餐或账期已变更，请刷新后重新校准。");
    if (Math.round((machine.record.monthly_traffic_gb ?? 0) * 1e9) <= 0)
      throw new AppError("invalid_input", 400, "请先设置服务器的月流量额度。");
    await this.writes.calibrate(this.p, id, revision, input, now.toISOString());
    return { ok: true as const };
  }
  async setRecord(id: string, revision: number, input: unknown) {
    if (!z.uuid().safeParse(id).success)
      throw new AppError("invalid_input", 400, "服务器 ID 无效。");
    if (this.env.DATABASE_PROVIDER === "postgres") await this.get(id);
    await machineMutationStore(this.env, this.p).setRecord(
      this.p,
      id,
      revision,
      input,
    );
    return { ok: true as const };
  }
}
