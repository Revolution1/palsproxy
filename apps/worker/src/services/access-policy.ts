import {
  accessPolicySchema,
  type AccessPolicyInput,
} from "@palsproxy/contracts";
import { accessStore, type AccessStore } from "../repositories/security.ts";
import { authConfig, githubReady } from "../auth/config.ts";
import { requireFresh, requireManager, type Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import type { Bindings } from "../types.ts";
export class AccessPolicyService {
  private env: Bindings;
  private p: Principal;
  private repo: AccessStore;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = accessStore(env);
  }
  async read() {
    requireManager(this.p);
    const row = await this.repo.read(this.p);
    if (!row)
      throw new AppError("storage_unavailable", 503, "访问策略尚未迁移。");
    const { id, ...data } = row;
    const c = authConfig(this.env);
    return accessPolicySchema.parse({
      ...data,
      invitations_enabled: !!row.invitations_enabled,
      member_invitations: !!row.member_invitations,
      password_allowed: !!row.password_allowed,
      github_allowed: !!row.github_allowed,
      environment: {
        password: c.password,
        github: c.github,
        github_ready: githubReady(this.env),
      },
    });
  }
  async update(revision: number, input: AccessPolicyInput) {
    if (this.p.role !== "owner")
      throw new AppError("forbidden", 403, "只有所有者可以修改访问策略。");
    if (this.p.kind === "session") requireFresh(this.p);
    await this.repo.update(
      this.p,
      revision,
      input,
      githubReady(this.env),
      authConfig(this.env).revision,
    );
    return { ok: true as const };
  }
}
