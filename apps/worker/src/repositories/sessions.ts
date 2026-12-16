import { AppError } from "../services/errors.ts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { nowSeconds } from "../services/auth.ts";

const active = `s.member_id=? AND s.revoked_at IS NULL AND s.expires_at>? AND m.status='active' AND
 ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=p.version)
 OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch))`;
const from =
  "FROM sessions s JOIN members m ON m.id=s.member_id JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials p ON p.member_id=m.id";

export class SessionRepository extends CircleRepository {
  async revokeOthers(p: Principal, id: string) {
    const now = nowSeconds();
    const guardId = crypto.randomUUID();
    const results = await this.db
      .batch([
        ...this.principalGuard(p),
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND created_at>=?) THEN 1 ELSE 0 END",
          guardId,
          p.hash,
          now - 600,
        ),
        this.statement(
          "DELETE FROM auth_transaction_guards WHERE id=?",
          guardId,
        ),
        this.statement(
          `INSERT OR IGNORE INTO session_revocations(id,session_hash,revoked_count,created_at) SELECT ?,?,COUNT(*),? ${from} WHERE ${active} AND s.token_hash<>?`,
          id,
          p.hash,
          now,
          p.id,
          now,
          p.hash,
        ),
        // Keep this immediately after INSERT. A receipt replay must not revoke
        // sessions created after the original operation completed.
        this.statement(
          "UPDATE sessions SET revoked_at=? WHERE member_id=? AND token_hash<>? AND revoked_at IS NULL AND changes()=1",
          now,
          p.id,
          p.hash,
        ),
        this.statement(
          "INSERT OR IGNORE INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(?,?,'sessions.revoke_others',?,?,?)",
          id,
          p.id,
          p.id,
          new Date(now * 1000).toISOString(),
          p.request_id ?? null,
        ),
        this.statement(
          "SELECT revoked_count FROM session_revocations WHERE id=? AND session_hash=?",
          id,
          p.hash,
        ),
      ])
      .catch((error: unknown) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("reauthentication_required", 401, "请重新登录。");
        throw error;
      });
    return results.at(-1)!.results[0] as { revoked_count: number };
  }
  async list(p: Principal, cursor?: { time: number; id: string }) {
    const now = nowSeconds();
    const results = await this.db
      .batch([
        ...this.principalGuard(p),
        this.statement(
          `SELECT COUNT(*) AS total,COALESCE(SUM(s.token_hash<>?),0) AS others ${from} WHERE ${active}`,
          p.hash,
          p.id,
          now,
        ),
        this.statement(
          `SELECT s.public_id AS id,s.device,s.last_active_at,s.method,s.created_at,s.expires_at,s.token_hash=? AS current ${from} WHERE ${active} ${cursor ? "AND (s.created_at,s.public_id)<(?,?)" : ""} ORDER BY s.created_at DESC,s.public_id DESC LIMIT 51`,
          p.hash,
          p.id,
          now,
          ...(cursor ? [cursor.time, cursor.id] : []),
        ),
      ])
      .catch((error: unknown) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("authentication_required", 401, "请重新登录。");
        throw error;
      });
    return {
      totals: results.at(-2)!.results[0] as { total: number; others: number },
      rows: results.at(-1)!.results as {
        id: string;
        method: "password" | "github";
        created_at: number;
        expires_at: number;
        current: number;
        device: string | null;
        last_active_at: number | null;
      }[],
      observed_at: now,
    };
  }
}
