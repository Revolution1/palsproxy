import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { DeliveryPrincipal } from "../../services/principal.ts";
import type {
  Admission,
  DistributionCandidate,
} from "../../services/distribution-admission.ts";
import { groupSchema } from "./distribution.ts";
import { AppError } from "../../services/errors.ts";
const admission = z.object({
  accepted_ids: z.array(z.string()),
  omitted: z.array(
    z.object({
      source_id: z.string(),
      reason: z.enum(["ip_limit", "ip_unavailable"]),
    }),
  ),
  guard: z.object({ revision: z.number().int(), groups: z.array(groupSchema) }),
});
export async function reservePgDistribution(
  env: Bindings,
  principal: DeliveryPrincipal,
  candidates: DistributionCandidate[],
  ip_key: string | undefined,
  now: number,
): Promise<Admission> {
  const input = { principal, candidates, ip_key, now };
  let raw: unknown;
  if (env.PG_IDENTITY_RPC)
    raw = await env.PG_IDENTITY_RPC.call(
      "distribution_admit",
      input,
      z.unknown(),
      principal.kind === "subscription" ? undefined : principal.request_id,
    );
  else if (env.PG)
    raw = await env.PG.transaction(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT distribution_admit_v1($1::jsonb) AS result",
            [JSON.stringify(input)],
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  const failure = z
    .object({
      error: z.enum([
        "forbidden",
        "invalid_input",
        "revision_conflict",
        "storage_unavailable",
      ]),
    })
    .safeParse(raw);
  if (failure.success) {
    const code = failure.data.error;
    throw new AppError(
      code,
      code === "forbidden"
        ? 403
        : code === "invalid_input"
          ? 400
          : code === "revision_conflict"
            ? 409
            : 503,
      "来源权限、账户关联或限制已改变。",
    );
  }
  const parsed = z.object({ data: admission }).safeParse(raw);
  if (!parsed.success)
    throw new AppError("database_operation_failed", 503, "分发准入响应无效。");
  return parsed.data.data;
}
