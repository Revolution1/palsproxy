import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import { AcmeClientError } from "../../adapters/acme-client.ts";

// Private executor journal. Public authorization is performed before dispatch.
export class PgNativeAcme {
  readonly env: Bindings;
  constructor(env: Bindings) { this.env = env; }
  async call<T>(action: "native_order_read" | "native_order_claim" | "native_order_record" | "native_action_read" | "native_action_claim" | "native_action_record" | "native_admission_read" | "native_admission_retain" | "native_admission_verify" | "native_admission_next", input: Record<string, unknown>): Promise<T> {
    let result: unknown;
    if (this.env.PG_IDENTITY_RPC) result = await this.env.PG_IDENTITY_RPC.call(action, input, z.unknown());
    else if (this.env.PG) result = await this.env.PG.transaction(async tx => (await tx.first<{ result: unknown }>("SELECT native_acme_v1($1,$2::jsonb) AS result", [action, JSON.stringify(input)]))?.result);
    else throw new AcmeClientError();
    if (!result || typeof result !== "object" || !("data" in result)) throw new AcmeClientError();
    return (result as { data: T }).data;
  }
}
