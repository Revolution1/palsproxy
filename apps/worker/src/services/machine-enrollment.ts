import { AgentCapacityService } from "./agent-capacity.ts";
import { authStore } from "../repositories/identity.ts";
import { agentSlotLimit } from "../domain/agent-capacity.ts";
import { machineEnrollmentInputSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import {
  machineEnrollmentStore,
  type MachineEnrollmentStore,
} from "../repositories/machine-enrollment-store.ts";
import { digest } from "./setup.ts";
import { AppError } from "./errors.ts";

export class MachineEnrollmentService {
  readonly repo: MachineEnrollmentStore;
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
    this.repo = machineEnrollmentStore(env);
  }
  async enroll(authorization: string | undefined, input: unknown) {
    if (!authorization || !/^Bearer pe_[A-Za-z0-9_-]{64}$/.test(authorization))
      throw new AppError("authentication_required", 401, "需要有效配对令牌。");
    const parsed = machineEnrollmentInputSchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "配对请求无效。");
    const enrollmentHash = await digest(authorization.slice(7)),
      credentialHash = await digest(parsed.data.machine_token),
      now = Math.floor(Date.now() / 1000);
    await authStore(this.env).limit(
      await digest("machine-enrollment:" + enrollmentHash),
      now,
      60,
      10,
    );
    const existing = await this.repo.recoverEnrollment(
      enrollmentHash,
      credentialHash,
      now,
    );
    if (existing) return { machine_id: existing.machine_id, replayed: true };
    try {
      const result = await this.repo.consumeEnrollment(
        enrollmentHash,
        credentialHash,
        now,
        agentSlotLimit(this.env),
      );
      return { machine_id: result.machine_id, replayed: false };
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === "enrollment_unavailable"
      ) {
        const concurrent = await this.repo.recoverEnrollment(
          enrollmentHash,
          credentialHash,
          now,
        );
        if (concurrent)
          return { machine_id: concurrent.machine_id, replayed: true };
      }
      if (
        error instanceof AppError &&
        error.code === "enrollment_unavailable"
      ) {
        const id = await this.repo.pendingEnrollmentMachine(
          enrollmentHash,
          now,
        );
        if (id) await new AgentCapacityService(this.env).assertSlot(id);
      }
      throw error;
    }
  }
}
