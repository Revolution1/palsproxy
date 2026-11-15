import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AppError } from "../services/errors.ts";
export const postgresOptionsSchema = z
  .object({
    transport: z.enum(["direct", "supabase_rpc"]).default("direct"),
    schema: z
      .string()
      .regex(/^palsproxy(?:_[a-z0-9_]{1,53})?$/)
      .default("palsproxy"),
    connect_timeout_ms: z.number().int().min(1).max(60000).default(15000),
    statement_timeout_ms: z.number().int().min(1).max(120000).default(8000),
    lock_timeout_ms: z.number().int().min(1).max(120000).default(3000),
    serialization_retries: z.number().int().min(0).max(5).default(3),
  })
  .strict();
export function postgresOptions(env: Bindings) {
  try {
    if (
      env.DATABASE_PROVIDER !== "postgres" ||
      env.POSTGRES_FEATURE_SET !== "identity-preview"
    )
      throw Error();
    const raw = JSON.parse(env.POSTGRES_OPTIONS_JSON ?? "{}");
    const v = postgresOptionsSchema.parse({
      transport: "supabase_rpc",
      ...raw,
    });
    if (v.transport !== "supabase_rpc") throw Error();
    // RPC schema and SQL execution limits belong to deployment-time functions.
    if (
      v.transport === "supabase_rpc" &&
      Object.keys(raw).some(
        (key) =>
          ![
            "transport",
            "connect_timeout_ms",
            "serialization_retries",
          ].includes(key),
      )
    )
      throw Error();
    if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw Error();
    return {
      transport: v.transport,
      schema: v.schema,
      connectTimeoutMs: v.connect_timeout_ms,
      statementTimeoutMs: v.statement_timeout_ms,
      lockTimeoutMs: v.lock_timeout_ms,
      serializationRetries: v.serialization_retries,
    };
  } catch {
    throw new AppError(
      "database_configuration_invalid",
      503,
      "PostgreSQL部署配置无效。",
    );
  }
}
