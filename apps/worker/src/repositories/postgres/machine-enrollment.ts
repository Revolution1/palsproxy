import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { MachineEnrollmentStore } from "../machine-enrollment-store.ts";
import { AppError } from "../../services/errors.ts";
const identity = z.object({
  machine_id: z.string(),
  credential_id: z
    .uuid()
    .transform(
      (value) => value as `${string}-${string}-${string}-${string}-${string}`,
    ),
});
export class PgMachineEnrollment implements MachineEnrollmentStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action:
      | "machine_slots"
      | "machine_enrollment_pending"
      | "machine_enrollment_recover"
      | "machine_enrollment_consume",
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(action, input, z.unknown());
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT machine_enrollment_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({ error: z.enum(["invalid_input", "enrollment_unavailable"]) })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "invalid_input" ? 400 : 409,
        "配对令牌已失效或已使用。",
      );
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError("database_operation_failed", 503, "配对响应无效。");
    return result.data.data;
  }
  pendingEnrollmentMachine: MachineEnrollmentStore["pendingEnrollmentMachine"] =
    (token_hash, now) =>
      this.call(
        "machine_enrollment_pending",
        { token_hash, now },
        z.string().nullable(),
      );
  recoverEnrollment: MachineEnrollmentStore["recoverEnrollment"] = (
    token_hash,
    credential_hash,
    now,
  ) => {
    if (
      ![token_hash, credential_hash].every((value) =>
        /^[a-f0-9]{64}$/.test(value),
      ) ||
      !Number.isSafeInteger(now) ||
      now < 0
    )
      return Promise.resolve(null);
    return this.call(
      "machine_enrollment_recover",
      { token_hash, credential_hash, now },
      identity.nullable(),
    );
  };
  consumeEnrollment: MachineEnrollmentStore["consumeEnrollment"] = (
    token_hash,
    credential_hash,
    now,
    capacity = null,
  ) =>
    this.call(
      "machine_enrollment_consume",
      {
        token_hash,
        credential_hash,
        now,
        capacity,
        credential_id: crypto.randomUUID(),
      },
      identity,
    );
  used: MachineEnrollmentStore["used"] = (machine, now) =>
    this.call(
      "machine_slots",
      { machine, now },
      z.number().int().nonnegative(),
    );
}
