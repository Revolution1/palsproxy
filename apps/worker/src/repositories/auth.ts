import type { Database, DatabaseStatement } from "../database/port.ts";

import type { Bindings } from "../types.ts";
import { authConfig } from "../auth/config.ts";
import { AppError } from "../services/errors.ts";
export type Policy = {
  revision: number;
  session_days:number;
  environment_password:number;
  environment_github:number;
  password_enabled: number;
  github_enabled: number;
  password_epoch: number;
  github_epoch: number;
};
export type Member = {
  id: string;
  normalized_email: string;
  display_name: string;
  bio: string;

  role: "owner" | "admin" | "member";
  status: string;
  email_verified: number;
};
export type PasswordRow = Member & { password_hash: string; version: number };
export type SessionRow = Member & {
  avatar_url: string | null;
  last_active_at?: number | null;
  method: "password" | "github";
  policy_epoch: number;
  credential_version: number;
  current_version: number | null;
  created_at: number;
  expires_at: number;
};
export type OAuthRow = {
  state_hash: string;
  verifier_hash: string;
  invitation_hash: string | null;
  bootstrap_member_id: string | null;
  policy_epoch: number;
  expires_at: number;
};
const policySQL = "SELECT a.*,(SELECT session_days FROM access_policy WHERE id=1) AS session_days FROM auth_policy a WHERE id=1";
const sessionSQL = "SELECT m.*,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=m.id AND i.provider='github' AND i.provider_user_id GLOB '[1-9]*' AND i.provider_user_id NOT GLOB '*[^0-9]*' AND length(i.provider_user_id)<=16) AS avatar_url,s.last_active_at,s.method,s.policy_epoch,s.credential_version,s.created_at,s.expires_at,p.version AS current_version FROM sessions s JOIN members m ON m.id=s.member_id LEFT JOIN password_credentials p ON p.member_id=m.id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?";
export class AuthRepository {
  db: Database;
  readonly requestId?: string;
  constructor(db: Database | undefined, requestId?: string) {
    this.requestId = requestId;
    if (!db)
      throw new AppError("storage_unavailable", 503, "实例存储尚未准备好。");
    this.db = db;
  }
  statement(sql: string, ...args: (string | number | null)[]) {
    return this.db.prepare(sql).bind(...args);
  }
  async invitationPreview(hash: string) {
    const site = await this.statement("SELECT site_name FROM instance_state WHERE id=1").first<{ site_name: string }>();
    const invitation = await this.statement(
      "SELECT i.expires_at,i.consumed_at,i.revoked_at FROM invitations i JOIN members m ON m.id=i.created_by WHERE i.token_hash=? AND m.status='active' AND (m.role IN ('owner','admin') OR (SELECT member_invitations FROM access_policy WHERE id=1)=1) AND (SELECT invitations_enabled FROM access_policy WHERE id=1)=1",
      hash,
    ).first<{ expires_at: number; consumed_at: number | null; revoked_at: number | null }>();
    return { site_name: site?.site_name ?? "PalsProxy", invitation };
  }
  guard(): DatabaseStatement[] {
    const id = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) VALUES(?,changes())",
        id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
  // One budgeted D1 batch for the initial snapshot. Keep policy reconciliation
  // and session validation identical to subsequent authenticated requests.
  async startupSnapshot(hash: string | null, now: number) {
    const [schema, site, policy, owner, session] = await this.db.batch([
      this.db.prepare("SELECT version FROM schema_meta WHERE version=1"),
      this.db.prepare("SELECT site_name,description,help_url,default_language,timezone FROM instance_state WHERE id=1"),
      this.db.prepare(policySQL),
      this.db.prepare("SELECT 1 FROM members WHERE role='owner' AND status='pending_verification' LIMIT 1"),
      ...(hash ? [this.statement(sessionSQL, hash, now)] : []),
    ]).catch(error => {
      if (error instanceof AppError) throw error;
      throw new AppError("storage_unavailable", 503, "实例存储尚未准备好。");
    });
    if (!schema.results.length) throw new AppError("storage_unavailable",503,"实例存储尚未准备好。");
    return {
      site: (site.results[0] as Omit<import("./instance.ts").InstanceRow, "setup_key" | "setup_request_hash"> | undefined) ?? null,
      policy: policy.results[0] as Policy | undefined,
      owner: !!owner.results.length,
      session: (session?.results[0] as SessionRow | undefined) ?? null,
    };
  }
  async policy(env: Bindings, snapshot?: Policy): Promise<Policy> {
    const c = authConfig(env);
    try {
      const read = () =>
        this.db.prepare(policySQL).first<Policy>();
      let row = snapshot ?? await read();
      if (!row) {
        await this.statement(
          "INSERT OR IGNORE INTO auth_policy(id,revision,password_enabled,github_enabled,environment_password,environment_github) SELECT 1,?,?*password_allowed,?*github_allowed,?,? FROM access_policy WHERE id=1",
          c.revision,
          +c.password,
          +c.github,
          +c.password,
          +c.github,
        ).run();
        row = await read();
      }
      if (row && row.revision < c.revision) {
        await this.statement(
          "UPDATE auth_policy SET password_epoch=password_epoch+(revision<?),github_epoch=github_epoch+(environment_github!=?),password_enabled=?*(SELECT password_allowed FROM access_policy WHERE id=1),github_enabled=?*(SELECT github_allowed FROM access_policy WHERE id=1),environment_password=?,environment_github=?,revision=? WHERE id=1 AND revision<?",
          c.revision,
          +c.github,
          +c.password,
          +c.github,
          +c.password,
          +c.github,
          c.revision,
          c.revision,
        ).run();
        row = await read();
      }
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
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError("storage_unavailable", 503, "登录存储尚未迁移。");
    }
  }
  async owner() {
    return this.db
      .prepare(
        "SELECT * FROM members WHERE role='owner' AND status='pending_verification' LIMIT 1",
      )
      .first<Member>();
  }
  async password(email: string) {
    return this.statement(
      "SELECT m.*,p.password_hash,p.version FROM members m JOIN password_credentials p ON p.member_id=m.id WHERE normalized_email=?",
      email,
    ).first<PasswordRow>();
  }
  async limit(key: string, now: number, window: number, max: number, frequentRead = false) {
    // Avoid rewriting the indexed window_start for each foreground refresh.
    // The upsert still resolves concurrent window rollover atomically.
    const current = frequentRead ? await this.statement(
      "UPDATE auth_rate_limits SET attempts=attempts+1 WHERE key_hash=? AND window_start>? RETURNING attempts",
      key, now - window,
    ).first<{ attempts: number }>() : null;
    const row = current ?? await this.statement(
      `INSERT INTO auth_rate_limits(key_hash,window_start,attempts) VALUES(?,?,1) ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END RETURNING attempts`,
      key,
      now,
      now - window,
      now - window,
    ).first<{ attempts: number }>();
    if (!row || row.attempts > max)
      throw new AppError(
        "rate_limited",
        429,
        "请求过于频繁，请稍后再试。",
        true,
      );
  }
  async cleanup(now: number) {
    await this.db.batch([
      this.statement(
        "DELETE FROM auth_rate_limits WHERE window_start<?",
        now - 86400,
      ),
      this.statement("DELETE FROM oauth_transactions WHERE expires_at<?", now),
      this.statement("DELETE FROM sessions WHERE expires_at<?", now),
    ]);
  }
  async session(hash: string, now: number) {
    return this.statement(
      sessionSQL,
      hash,
      now,
    ).first<SessionRow>();
  }
  async revoke(hash: string, now: number) {
    await this.statement(
      "UPDATE sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL",
      now,
      hash,
    ).run();
  }
  async touch(hash: string, now: number) {
    await this.statement("UPDATE sessions SET last_active_at=? WHERE token_hash=? AND revoked_at IS NULL AND COALESCE(last_active_at,created_at)<=?", now, hash, now-900).run();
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
    const epochColumn =
      method === "password" ? "password_epoch" : "github_epoch";
    const enabledColumn =
      method === "password" ? "password_enabled" : "github_enabled";
    const result = await this.statement(
      `INSERT INTO sessions(token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at,device,last_active_at) SELECT ?,id,?,?,?,?,?,?,? FROM members WHERE id=? AND status='active' AND EXISTS(SELECT 1 FROM auth_policy WHERE ${enabledColumn}=1 AND ${epochColumn}=?) AND EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND session_days=?) ${method === "password" ? "AND EXISTS(SELECT 1 FROM password_credentials WHERE member_id=members.id AND version=?)" : ""}`,
      hash,
      method,
      epoch,
      version,
      now,
      now + sessionDays * 86400,
      device, now,
      memberId,
      epoch,
      sessionDays,
      ...(method === "password" ? [version] : []),
    ).run();
    if (result.meta.changes !== 1)
      throw new AppError("authentication_required", 401, "请重新登录。");
  }
  async bootstrap(owner: Member, hash: string, epoch: number, now: number) {
    try {
      await this.db.batch([
        this.statement(
          "UPDATE members SET status='active',revision=revision+1 WHERE id=? AND status='pending_verification' AND role='owner' AND EXISTS(SELECT 1 FROM auth_policy WHERE password_enabled=1 AND password_epoch=?)",
          owner.id,
          epoch,
        ),
        ...this.guard(),
        this.statement(
          "INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES(?,?,?)",
          owner.id,
          hash,
          now,
        ),
        this.audit(owner.id, "auth.owner_bound", "instance"),
      ]);
    } catch {
      throw new AppError("owner_already_bound", 409, "所有者已绑定，请登录。");
    }
  }
  async setPassword(
    memberId: string,
    hash: string,
    epoch: number,
    now: number,
  ) {
    await this.db.batch([
      this.statement(
        "UPDATE members SET revision=revision+1 WHERE id=? AND status='active' AND EXISTS(SELECT 1 FROM auth_policy WHERE password_enabled=1 AND password_epoch=?)",
        memberId,
        epoch,
      ),
      ...this.guard(),
      this.statement(
        "INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES(?,?,?) ON CONFLICT(member_id) DO UPDATE SET password_hash=excluded.password_hash,version=version+1,changed_at=excluded.changed_at",
        memberId,
        hash,
        now,
      ),
      this.statement(
        "UPDATE sessions SET revoked_at=? WHERE member_id=? AND method='password'",
        now,
        memberId,
      ),
      this.audit(memberId, "auth.password_changed", memberId),
    ]);
  }
  audit(actor: string, action: string, resource: string) {
    return this.statement(
      "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(?,?,?,?,?,?)",
      crypto.randomUUID(),
      actor,
      action,
      resource,
      new Date().toISOString(),
      this.requestId ?? null,
    );
  }
  async putOAuth(row: OAuthRow) {
    await this.statement(
      "INSERT INTO oauth_transactions(state_hash,verifier_hash,invitation_hash,bootstrap_member_id,policy_epoch,expires_at) VALUES(?,?,?,?,?,?)",
      row.state_hash,
      row.verifier_hash,
      row.invitation_hash,
      row.bootstrap_member_id,
      row.policy_epoch,
      row.expires_at,
    ).run();
  }
  async consumeOAuth(hash: string, verifierHash: string, now: number) {
    return this.statement(
      "DELETE FROM oauth_transactions WHERE state_hash=? AND verifier_hash=? AND expires_at>? RETURNING *",
      hash,
      verifierHash,
      now,
    ).first<OAuthRow>();
  }
  async githubMember(id: string) {
    return this.statement(
      "SELECT m.* FROM members m JOIN member_identities i ON m.id=i.member_id WHERE i.provider='github' AND i.provider_user_id=?",
      id,
    ).first<Member>();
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
    const memberId = transaction.bootstrap_member_id ?? crypto.randomUUID();
    let statements: DatabaseStatement[] = [];
    if (transaction.bootstrap_member_id) {
      statements.push(
        this.statement(
          "UPDATE members SET status='active',email_verified=1,revision=revision+1 WHERE id=? AND role='owner' AND status='pending_verification' AND normalized_email=?",
          memberId,
          email,
        ),
        ...this.guard(),
      );
    } else {
      if (!transaction.invitation_hash)
        throw new AppError("invitation_required", 403, "首次加入需要邀请。");
      statements.push(
        this.statement(
          "UPDATE invitations SET consumed_at=? WHERE token_hash=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>? AND (email IS NULL OR email=?) AND EXISTS(SELECT 1 FROM members WHERE id=invitations.created_by AND status='active' AND (role IN ('owner','admin') OR (SELECT member_invitations FROM access_policy WHERE id=1)=1)) AND EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND invitations_enabled=1 AND (SELECT COUNT(*) FROM members)<member_limit)",
          now,
          transaction.invitation_hash,
          now,
          email,
        ),
        ...this.guard(),
        this.statement(
          "INSERT INTO members(id,normalized_email,display_name,role,status,email_verified,created_at) VALUES(?,?,?,'member','active',1,?)",
          memberId,
          email,
          name,
          new Date(now * 1000).toISOString(),
        ),
      );
    }
    statements.push(
      this.statement(
        "INSERT INTO member_identities(provider,provider_user_id,member_id) SELECT 'github',?,? WHERE EXISTS(SELECT 1 FROM auth_policy WHERE github_enabled=1 AND github_epoch=?)",
        githubId,
        memberId,
        transaction.policy_epoch,
      ),
      ...this.guard(),
      this.audit(memberId, "auth.github_bound", memberId),
    );
    try {
      await this.db.batch(statements);
    } catch {
      throw new AppError(
        "identity_binding_failed",
        409,
        "无法绑定身份，请检查邀请或已有账号。",
      );
    }
    return memberId;
  }
}
