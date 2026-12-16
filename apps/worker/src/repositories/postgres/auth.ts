import type { Bindings } from "../../types.ts";
import type {
  PostgresDatabase,
  PgTransaction,
} from "../../database/postgres.ts";
import { authConfig } from "../../auth/config.ts";
import { AppError } from "../../services/errors.ts";
import type { AuthStore } from "../identity.ts";
import type {
  Member,
  Policy,
  PasswordRow,
  SessionRow,
  OAuthRow,
} from "../auth.ts";
export class PostgresAuthRepository implements AuthStore {
  readonly db: PostgresDatabase;
  readonly requestId?: string;
  constructor(db: PostgresDatabase, requestId?: string) {
    this.db = db;
    this.requestId = requestId;
  }
  async policy(env: Bindings): Promise<Policy> {
    const c = authConfig(env);
    return this.db.transaction(async (tx) => {
      // Serialize policy revision changes and member admission using the singleton.
      await tx.query("SELECT id FROM access_policy WHERE id=1 FOR UPDATE");
      await tx.query(
        "INSERT INTO auth_policy(id,revision,password_enabled,github_enabled,environment_password,environment_github) SELECT 1,$1,$2*password_allowed,$3*github_allowed,$2,$3 FROM access_policy WHERE id=1 ON CONFLICT(id) DO NOTHING",
        [c.revision, +c.password, +c.github],
      );
      await tx.query(
        "UPDATE auth_policy SET password_epoch=password_epoch+CASE WHEN revision<$1 THEN 1 ELSE 0 END,github_epoch=github_epoch+CASE WHEN environment_github<>$2 THEN 1 ELSE 0 END,password_enabled=$3*(SELECT password_allowed FROM access_policy WHERE id=1),github_enabled=$2*(SELECT github_allowed FROM access_policy WHERE id=1),environment_password=$3,environment_github=$2,revision=$1 WHERE id=1 AND revision<$1",
        [c.revision, +c.github, +c.password],
      );
      const row = await tx.first<Policy>(
        "SELECT a.*,(SELECT session_days FROM access_policy WHERE id=1) AS session_days FROM auth_policy a WHERE id=1",
      );
      if (
        !row ||
        row.revision !== c.revision ||
        row.environment_password !== +c.password ||
        row.environment_github !== +c.github
      )
        throw new AppError(
          "auth_config_stale",
          503,
          "登录配置已改变，请增加配置版本。",
        );
      return row;
    });
  }
  invitationPreview(hash: string) {
    return this.db.read(async (tx) => {
      const site = await tx.first<{ site_name: string }>(
        "SELECT site_name FROM instance_state WHERE id=1",
      );
      const invitation = await tx.first<{
        expires_at: number;
        consumed_at: number | null;
        revoked_at: number | null;
      }>(
        "SELECT i.expires_at::float8 AS expires_at,i.consumed_at::float8 AS consumed_at,i.revoked_at::float8 AS revoked_at FROM invitations i JOIN members m ON m.id=i.created_by WHERE i.token_hash=$1 AND m.status='active' AND (m.role IN('owner','admin') OR (SELECT member_invitations FROM access_policy WHERE id=1)=1) AND (SELECT invitations_enabled FROM access_policy WHERE id=1)=1",
        [hash],
      );
      return { site_name: site?.site_name ?? "PalsProxy", invitation };
    });
  }
  owner() {
    return this.db.read((tx) =>
      tx.first<Member>(
        "SELECT * FROM members WHERE role='owner' AND status='pending_verification' LIMIT 1",
      ),
    );
  }
  password(email: string) {
    return this.db.read((tx) =>
      tx.first<PasswordRow>(
        "SELECT m.*,p.password_hash,p.version FROM members m JOIN password_credentials p ON p.member_id=m.id WHERE normalized_email=$1",
        [email],
      ),
    );
  }
  async limit(key: string, now: number, window: number, max: number) {
    const row = await this.db.transaction((tx) =>
      tx.first<{ attempts: number }>(
        "INSERT INTO auth_rate_limits(key_hash,window_start,attempts) VALUES($1,$2,1) ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN auth_rate_limits.window_start<=$3 THEN 1 ELSE auth_rate_limits.attempts+1 END,window_start=CASE WHEN auth_rate_limits.window_start<=$3 THEN EXCLUDED.window_start ELSE auth_rate_limits.window_start END RETURNING attempts",
        [key, now, now - window],
      ),
    );
    if (!row || row.attempts > max)
      throw new AppError(
        "rate_limited",
        429,
        "请求过于频繁，请稍后再试。",
        true,
      );
  }
  async cleanup(now: number) {
    await this.db.transaction(async (tx) => {
      // Bounded cleanup never scans/deletes an unbounded backlog in one login.
      await tx.query(
        "DELETE FROM auth_rate_limits WHERE key_hash IN(SELECT key_hash FROM auth_rate_limits WHERE window_start<$1 ORDER BY window_start LIMIT 64)",
        [now - 86400],
      );
      await tx.query(
        "DELETE FROM oauth_transactions WHERE state_hash IN(SELECT state_hash FROM oauth_transactions WHERE expires_at<$1 ORDER BY expires_at LIMIT 64)",
        [now],
      );
      await tx.query(
        "DELETE FROM sessions WHERE token_hash IN(SELECT token_hash FROM sessions WHERE expires_at<$1 ORDER BY expires_at LIMIT 64)",
        [now],
      );
    });
  }
  session(hash: string, now: number) {
    return this.db.transaction(async (tx) => {
      const row = await tx.first<SessionRow>(
        "SELECT m.*,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=m.id AND i.provider='github' AND i.provider_user_id ~ '^[1-9][0-9]{0,15}$') AS avatar_url,s.last_active_at::float8 AS last_active_at,s.method,s.policy_epoch,s.credential_version,s.created_at::float8 AS created_at,s.expires_at::float8 AS expires_at,p.version AS current_version FROM sessions s JOIN members m ON m.id=s.member_id LEFT JOIN password_credentials p ON p.member_id=m.id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>$2",
        [hash, now],
      );
      if (row && (row.last_active_at ?? row.created_at) <= now-900) {
        await tx.query("UPDATE sessions SET last_active_at=$1 WHERE token_hash=$2 AND revoked_at IS NULL AND COALESCE(last_active_at,created_at)<=$1-900", [now,hash]);
      }
      return row;
    });
  }
  async revoke(hash: string, now: number) {
    await this.db.transaction((tx) =>
      tx.query(
        "UPDATE sessions SET revoked_at=$1 WHERE token_hash=$2 AND revoked_at IS NULL",
        [now, hash],
      ),
    );
  }
  async issue(
    hash: string,
    memberId: string,
    method: "password" | "github",
    epoch: number,
    version: number,
    now: number,
    sessionDays = 7,
    device: string | null = null,
  ) {
    await this.db.transaction(async (tx) => {
      const password = method === "password";
      const result = await tx.query(
        `INSERT INTO sessions(token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at,device,last_active_at) SELECT $1,id,$2,$3,$4,$5,$6,$9,$5 FROM members WHERE id=$7 AND status='active' AND EXISTS(SELECT 1 FROM auth_policy WHERE ${password ? "password_enabled" : "github_enabled"}=1 AND ${password ? "password_epoch" : "github_epoch"}=$3) AND EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND session_days=$8) ${password ? "AND EXISTS(SELECT 1 FROM password_credentials WHERE member_id=members.id AND version=$4)" : ""}`,
        [
          hash,
          method,
          epoch,
          version,
          now,
          now + sessionDays * 86400,
          memberId,
          sessionDays,
          device,
        ],
      );
      if (result.rowCount !== 1)
        throw new AppError("authentication_required", 401, "请重新登录。");
    });
  }
  private audit(
    tx: PgTransaction,
    actor: string,
    action: string,
    resource: string,
  ) {
    return tx.query(
      "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES($1,$2,$3,$4,$5,$6)",
      [
        crypto.randomUUID(),
        actor,
        action,
        resource,
        new Date().toISOString(),
        this.requestId ?? null,
      ],
    );
  }
  async bootstrap(owner: Member, hash: string, epoch: number, now: number) {
    try {
      await this.db.transaction(async (tx) => {
        await tx.requireOne(
          "UPDATE members SET status='active',revision=revision+1 WHERE id=$1 AND status='pending_verification' AND role='owner' AND EXISTS(SELECT 1 FROM auth_policy WHERE password_enabled=1 AND password_epoch=$2)",
          [owner.id, epoch],
        );
        await tx.query(
          "INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES($1,$2,$3)",
          [owner.id, hash, now],
        );
        await this.audit(tx, owner.id, "auth.owner_bound", "instance");
      });
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === "database_transition_conflict" ||
          ("sqlstate" in error && error.sqlstate === "23505"))
      )
        throw new AppError(
          "owner_already_bound",
          409,
          "所有者已绑定，请登录。",
        );
      throw error;
    }
  }
  async setPassword(
    memberId: string,
    hash: string,
    epoch: number,
    now: number,
  ) {
    await this.db.transaction(async (tx) => {
      await tx.requireOne(
        "UPDATE members SET revision=revision+1 WHERE id=$1 AND status='active' AND EXISTS(SELECT 1 FROM auth_policy WHERE password_enabled=1 AND password_epoch=$2)",
        [memberId, epoch],
      );
      await tx.query(
        "INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES($1,$2,$3) ON CONFLICT(member_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,version=password_credentials.version+1,changed_at=EXCLUDED.changed_at",
        [memberId, hash, now],
      );
      await tx.query(
        "UPDATE sessions SET revoked_at=$1 WHERE member_id=$2 AND method='password'",
        [now, memberId],
      );
      await this.audit(tx, memberId, "auth.password_changed", memberId);
    });
  }
  async putOAuth(row: OAuthRow) {
    await this.db.transaction((tx) =>
      tx.query(
        "INSERT INTO oauth_transactions(state_hash,verifier_hash,invitation_hash,bootstrap_member_id,policy_epoch,expires_at) VALUES($1,$2,$3,$4,$5,$6)",
        [
          row.state_hash,
          row.verifier_hash,
          row.invitation_hash,
          row.bootstrap_member_id,
          row.policy_epoch,
          row.expires_at,
        ],
      ),
    );
  }
  consumeOAuth(hash: string, verifier: string, now: number) {
    return this.db.transaction((tx) =>
      tx.first<OAuthRow>(
        "DELETE FROM oauth_transactions WHERE state_hash=$1 AND verifier_hash=$2 AND expires_at>$3 RETURNING state_hash,verifier_hash,invitation_hash,bootstrap_member_id,policy_epoch,expires_at::float8 AS expires_at",
        [hash, verifier, now],
      ),
    );
  }
  githubMember(id: string) {
    return this.db.read((tx) =>
      tx.first<Member>(
        "SELECT m.* FROM members m JOIN member_identities i ON m.id=i.member_id WHERE i.provider='github' AND i.provider_user_id=$1",
        [id],
      ),
    );
  }
  async bindGithub(
    transaction: OAuthRow,
    githubId: string,
    email: string,
    name: string,
    now: number,
  ) {
    const known = await this.githubMember(githubId);
    if (known) {
      if (known.status !== "active")
        throw new AppError("authentication_required", 401, "无法完成登录。");
      return known.id;
    }
    const id = transaction.bootstrap_member_id ?? crypto.randomUUID();
    if (!transaction.bootstrap_member_id && !transaction.invitation_hash)
      throw new AppError("invitation_required", 403, "首次加入需要邀请。");
    try {
      await this.db.transaction(async (tx) => {
        await tx.query("SELECT id FROM access_policy WHERE id=1 FOR UPDATE");
        if (transaction.bootstrap_member_id) {
          await tx.requireOne(
            "UPDATE members SET status='active',email_verified=1,revision=revision+1 WHERE id=$1 AND role='owner' AND status='pending_verification' AND normalized_email=$2",
            [id, email],
          );
        } else {
          await tx.requireOne(
            "UPDATE invitations SET consumed_at=$1 WHERE token_hash=$2 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>$1 AND (email IS NULL OR email=$3) AND EXISTS(SELECT 1 FROM members WHERE id=invitations.created_by AND status='active' AND (role IN('owner','admin') OR (SELECT member_invitations FROM access_policy WHERE id=1)=1)) AND EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND invitations_enabled=1 AND (SELECT COUNT(*) FROM members)<member_limit)",
            [now, transaction.invitation_hash, email],
          );
          await tx.query(
            "INSERT INTO members(id,normalized_email,display_name,role,status,email_verified,created_at) VALUES($1,$2,$3,'member','active',1,$4)",
            [id, email, name, new Date(now * 1000).toISOString()],
          );
        }
        await tx.requireOne(
          "INSERT INTO member_identities(provider,provider_user_id,member_id) SELECT 'github',$1,$2 WHERE EXISTS(SELECT 1 FROM auth_policy WHERE github_enabled=1 AND github_epoch=$3)",
          [githubId, id, transaction.policy_epoch],
        );
        await this.audit(tx, id, "auth.github_bound", id);
      });
    } catch (error) {
      if (!(
        error instanceof AppError &&
        (error.code === "database_transition_conflict" ||
          ("sqlstate" in error && error.sqlstate === "23505"))
      ))
        throw error;
      throw new AppError(
        "identity_binding_failed",
        409,
        "无法绑定身份，请检查邀请或已有账号。",
      );
    }
    return id;
  }
}
