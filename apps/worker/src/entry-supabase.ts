import {RefreshEgress as Egress} from "./egress/object.ts";
import {connectDevice} from "./egress/client.ts";
import app from "./index.ts";
import { executionBindings } from "./runtime-bindings.ts";
import { BackgroundTaskRunner as TaskRunner } from "./adapters/background-task-runner.ts";
import type { DurableObjectState } from "@cloudflare/workers-types";
import { SupabaseIdentity } from "./adapters/supabase-identity.ts";
import { postgresOptions } from "./database/postgres-config.ts";
import type { Bindings } from "./types.ts";
/** Workers use HTTPS RPC only; no SQL socket, Node compatibility or Hyperdrive. */
function supabaseBindings(env: Bindings): Bindings {
  const options = postgresOptions(env);
  if (options.transport !== "supabase_rpc") throw Error("Wrong entry");
  const rpc = new SupabaseIdentity({
    origin: env.SUPABASE_URL!,
    key: env.SUPABASE_SECRET_KEY!,
    functionName: env.SUPABASE_IDENTITY_FUNCTION,
    timeoutMs: options.connectTimeoutMs,
    retries: options.serializationRetries,
  });
  return executionBindings({
    ...env,
    DB: undefined,
    PG: undefined,
    PG_IDENTITY_RPC: rpc,
  });
}
export default {
  async fetch(
    request: Request,
    env: Bindings,
    context: Parameters<typeof app.fetch>[2],
  ) {
    let bindings: Bindings;
    try {
      bindings = supabaseBindings(env);
    } catch {
      return Response.json(
        {
          error: {
            code: "database_configuration_invalid",
            message: "数据库部署配置无效。",
            retryable: false,
            next_action: "检查部署配置。",
          },
          request_id: crypto.randomUUID(),
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const device = connectDevice(request, env);
    if (device) return device;
    return app.fetch(request, bindings, context);
  },
  scheduled(controller: Parameters<typeof app.scheduled>[0], env: Bindings) {
    return app.scheduled(controller, supabaseBindings(env));
  },
};
export class RefreshEgress extends Egress {
  constructor(state: DurableObjectState, env: Bindings) {
    super(state, supabaseBindings(env));
  }
}
export class BackgroundTaskRunner extends TaskRunner {
  constructor(state: DurableObjectState, env: Bindings) {
    super(state, supabaseBindings(env));
  }
}
export { DatabaseBudget } from "./adapters/database-budget.ts";
