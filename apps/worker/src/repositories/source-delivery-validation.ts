import type { DeliveryPrincipal } from "../services/principal.ts";
import { managedGuardSchema, type ManagedGuard } from "./managed-sources.ts";
import type { LimitGroup } from "./distribution.ts";
import { AppError } from "../services/errors.ts";
export function validateDistributionRecord(
  p: DeliveryPrincipal,
  sources: { id: string; revision: number }[],
  admission: { revision: number; groups: LimitGroup[] },
  now: number,
  managed: ManagedGuard[],
) {
  if ((p as { kind: string }).kind === "subscription_generation")
    throw new AppError("forbidden", 403, "自动检查不能分发节点。");
  if (
    !sources.length ||
    sources.length > 50 ||
    new Set(sources.map((s) => s.id)).size !== sources.length ||
    sources.some((s) => !Number.isSafeInteger(s.revision) || s.revision < 1) ||
    !Number.isSafeInteger(now) ||
    now < 0 ||
    now > 8640000000000 ||
    !Array.isArray(managed) ||
    managed.some((g) => !managedGuardSchema.safeParse(g).success) ||
    new Set(managed.map((g) => g.source_id)).size !== managed.length ||
    managed.some(
      (g) =>
        !sources.some(
          (s) => s.id === g.source_id && s.revision === g.source_revision,
        ),
    ) ||
    (sources.length > managed.length && !admission.groups.length)
  )
    throw new AppError("invalid_input", 400, "分发记录参数无效。");
}
