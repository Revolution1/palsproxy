import { setupSchema, type SystemStatus } from "@palsproxy/contracts";
import type {InstanceStore} from "../repositories/identity.ts";
import { AppError } from "./errors.ts";
export async function digest(value: string) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  ]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}
export function setupConfigured(secret?: string) {
  return !!secret && secret.length >= 32 && secret.length <= 256;
}
export async function authorizeSetup(
  configured: string | undefined,
  authorization: string | undefined,
) {
  if (!setupConfigured(configured))
    throw new AppError("setup_disabled", 503, "初始化密钥尚未配置。");
  const supplied = authorization?.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";
  if (
    !supplied ||
    supplied.length > 256 ||
    (await digest(supplied)) !== (await digest(configured!))
  )
    throw new AppError("authentication_required", 401, "初始化凭证无效。");
}
export async function systemStatus(
  repo: InstanceStore,
  secret?: string,
): Promise<SystemStatus> {
  return describeInstance(await repo.read(), secret);
}
export function describeInstance(state: Omit<import("../repositories/instance.ts").InstanceRow, "setup_key" | "setup_request_hash"> | null, secret?: string): SystemStatus {
  return {
    initialized: !!state,
    site_name: state?.site_name ?? null,
    description: state?.description ?? "",
    help_url: state?.help_url ?? "",
    default_language: state?.default_language ?? "zh-CN",
    timezone: state?.timezone ?? "Asia/Shanghai",
    authentication: "available",
    setup_available: !state && setupConfigured(secret),
  };
}
export async function initialize(
  repo: InstanceStore,
  body: unknown,
  key: string | undefined,
) {
  if (!key || !/^[A-Za-z0-9_-]{16,128}$/.test(key))
    throw new AppError(
      "idempotency_key_required",
      400,
      "请提供 16–128 位 Idempotency-Key。",
    );
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success)
    throw new AppError(
      "invalid_input",
      400,
      "请检查站点名称、所有者名称和邮箱。",
    );
  const hash = await digest(JSON.stringify(parsed.data));
  const checkExisting = (
    state: Awaited<ReturnType<InstanceStore["read"]>>,
  ) => {
    if (!state) return false;
    if (state.setup_key === key && state.setup_request_hash === hash)
      return true;
    throw new AppError(
      "instance_already_initialized",
      409,
      "实例已初始化，不能重复创建所有者。",
    );
  };
  if (checkExisting(await repo.read()))
    return { initialized: true as const, replayed: true };
  try {
    await repo.initialize(parsed.data, key, hash);
  } catch (error) {
    if (checkExisting(await repo.read()))
      return { initialized: true as const, replayed: true };
    throw new AppError(
      "storage_unavailable",
      503,
      "初始化未完成，请使用相同请求重试。",
      true,
    );
  }
  return { initialized: true as const, replayed: false };
}
