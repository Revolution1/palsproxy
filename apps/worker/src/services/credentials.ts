import { keySchema, type KeyInput } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import {
  credentialStore,
  credentialPolicy,
} from "../repositories/governance.ts";
import { requireFresh, requireManager, type Principal } from "./principal.ts";
import { idempotent } from "./idempotency.ts";
import { digest } from "./setup.ts";
import { nowSeconds, randomToken } from "./auth.ts";
import { AppError } from "./errors.ts";
export class CredentialService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  private session() {
    if (this.p.kind !== "session")
      throw new AppError("forbidden", 403, "此操作需要浏览器会话。");
  }
  async keys(cursor: string) {
    this.session();
    const rows = await credentialStore(this.env, this.p).keys(
      this.p.id,
      cursor,
    );
    return {
      items: rows.slice(0, 50).map((r) =>
        keySchema.parse({
          ...r,
          scopes: JSON.parse(r.scopes),
          resource_policy: JSON.parse(r.resource_policy),
        }),
      ),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    };
  }
  async createKey(input: KeyInput, requestKey?: string) {
    this.session();
    requireFresh(this.p);
    if (input.scopes.some((s) => s.endsWith(":manage"))) requireManager(this.p);
    // One repository per command keeps concurrent receipt preparation independent.
    const repo = credentialStore(this.env, this.p);
    return idempotent(
      this.env,
      repo,
      this.p,
      "POST /api-keys",
      requestKey,
      input,
      async (prepare) => {
        const a = await credentialPolicy(this.env, this.p);
        if (!a || input.expires_in_days > a.key_days)
          throw new AppError(
            "invalid_input",
            400,
            "密钥有效期超过当前站点上限。",
          );
        const now = nowSeconds(),
          id = crypto.randomUUID(),
          token = "pp_" + randomToken(),
          result = {
            token,
            key: {
              id,
              name: input.name,
              scopes: input.scopes,
              resource_policy: input.resource_policy,
              created_at: now,
              expires_at: now + input.expires_in_days * 86400,
              revoked_at: null,
              last_used_at: null,
            },
          };
        await prepare(result, "api_key", id);
        await repo.createKey(this.p, id, await digest(token), input, now);
        return result;
      },
    );
  }
  revokeKey(id: string) {
    this.session();
    return credentialStore(this.env, this.p).revokeKey(this.p, id);
  }
}
