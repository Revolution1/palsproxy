import type { AccessPolicyInput } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export type AccessPolicyRow = {
  id: number;
  revision: number;
  member_count: number;
  invitations_enabled: number;
  invitation_days: number;
  member_limit: number;
  session_days: number;
  key_days: number;
  member_invitations: number;
  password_allowed: number;
  github_allowed: number;
};
export class AccessPolicyRepository extends CircleRepository {
  async read(p?: Principal) {
    const scopeGuard = crypto.randomUUID();
    const result = await this.db
      .batch([
        ...(p ? this.principalGuard(p) : []),
        ...(p?.kind === "key"
          ? [
              this.statement(
                "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) s WHERE k.token_hash=? AND s.value='site:manage') THEN 1 ELSE 0 END",
                scopeGuard,
                p.hash,
              ),
              this.statement(
                "DELETE FROM auth_transaction_guards WHERE id=?",
                scopeGuard,
              ),
            ]
          : []),
        this.statement(
          "SELECT a.*,(SELECT COUNT(*) FROM members) AS member_count FROM access_policy a WHERE id=1",
        ),
      ])
      .catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("forbidden", 403, "访问策略权限已改变。");
        throw error;
      });
    return (result.at(-1)!.results[0] as AccessPolicyRow | undefined) ?? null;
  }
  async update(
    p: Principal,
    revision: number,
    input: AccessPolicyInput,
    githubReady: boolean,
    environmentRevision: number,
  ) {
    if (p.role !== "owner")
      throw new AppError("forbidden", 403, "只有所有者可以修改访问策略。");
    const guard = crypto.randomUUID();
    const freshAfter = Math.floor(Date.now() / 1000) - 600;
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...(p.kind === "key"
          ? [
              this.statement(
                "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) s WHERE k.token_hash=? AND s.value='site:manage') THEN 1 ELSE 0 END",
                guard,
                p.hash,
              ),
              this.statement(
                "DELETE FROM auth_transaction_guards WHERE id=?",
                guard,
              ),
            ]
          : []),
        this.statement(
          `UPDATE access_policy SET invitations_enabled=?,invitation_days=?,member_limit=?,session_days=?,key_days=?,member_invitations=?,password_allowed=?,github_allowed=?,revision=revision+1 WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM auth_policy a WHERE a.id=1 AND a.revision=? AND ((a.environment_password=1 AND ?=1 AND EXISTS(SELECT 1 FROM members m JOIN password_credentials c ON c.member_id=m.id WHERE m.role='owner' AND m.status='active')) OR (a.environment_github=1 AND ?=1 AND ?=1 AND EXISTS(SELECT 1 FROM members m JOIN member_identities i ON i.member_id=m.id WHERE m.role='owner' AND m.status='active' AND i.provider='github')))) AND (?='key' OR EXISTS(SELECT 1 FROM sessions s WHERE s.token_hash=? AND s.created_at>=? AND ((s.method='password' AND ?=1) OR (s.method='github' AND ?=1))))`,
          +input.invitations_enabled,
          input.invitation_days,
          input.member_limit,
          input.session_days,
          input.key_days,
          +input.member_invitations,
          +input.password_allowed,
          +input.github_allowed,
          revision,
          environmentRevision,
          +input.password_allowed,
          +input.github_allowed,
          +githubReady,
          p.kind,
          p.hash,
          freshAfter,
          +input.password_allowed,
          +input.github_allowed,
        ),
        ...this.guard(),
        this.statement(
          `UPDATE auth_policy SET password_epoch=password_epoch+(password_enabled!=(environment_password*(SELECT password_allowed FROM access_policy WHERE id=1))),github_epoch=github_epoch+(github_enabled!=(environment_github*(SELECT github_allowed FROM access_policy WHERE id=1))),password_enabled=environment_password*(SELECT password_allowed FROM access_policy WHERE id=1),github_enabled=environment_github*(SELECT github_allowed FROM access_policy WHERE id=1) WHERE id=1`,
        ),
        this.auditPrincipal(p, "site.access_updated", "instance"),
      ]);
    } catch (error) {
      if (
        String(error).includes("CHECK constraint failed") &&
        p.kind === "session"
      ) {
        const current = await this.statement(
          "SELECT created_at FROM sessions WHERE token_hash=?",
          p.hash,
        ).first<{ created_at: number }>();
        if (!current || current.created_at < freshAfter)
          throw new AppError("reauthentication_required", 401, "请重新登录。");
      }
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "策略已改变或会关闭最后一个可用登录方式，请重新检查。",
        );
      throw error;
    }
  }
}
