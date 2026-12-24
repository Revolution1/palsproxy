import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import type { Bindings } from "../types.ts";
import {
  type Policy,
  type SessionRow,
} from "../repositories/auth.ts";
import { AppError } from "./errors.ts";
import { describeInstance, systemStatus, digest, authorizeSetup } from "./setup.ts";
import { hashPassword, verifyPassword } from "../auth/password.ts";
import { githubReady } from "../auth/config.ts";
export const nowSeconds = () => Math.floor(Date.now() / 1000);
export const randomToken = () => bytesToHex(randomBytes(32));
export const publicSession = (s: SessionRow) => ({
  member: {
    id: s.id,
    display_name: s.display_name,
    avatar_url: s.avatar_url,
    bio: s.bio ?? "",
    email: s.normalized_email,
    email_verified: !!s.email_verified,
    role: s.role,
  },
  method: s.method,
  expires_at: s.expires_at,
  authenticated_at: s.created_at,
});
import { AuthRepository } from "../repositories/auth.ts";
import {authStore,instanceStore,type AuthStore} from "../repositories/identity.ts";
export class AuthService {
  repo: AuthStore;
  env: Bindings;
  policy: Policy;
  constructor(repo: AuthStore, env: Bindings, policy: Policy) {
    this.repo = repo;
    this.env = env;
    this.policy = policy;
  }
  static async create(env: Bindings, requestId?: string) {
    const repo = authStore(env, requestId);
    return new AuthService(repo, env, await repo.policy(env));
  }
  static async workspaceStartup(env: Bindings, token: string | undefined, requestId: string) {
    const repo = authStore(env, requestId);
    const hash = token && /^[a-f0-9]{64}$/.test(token) ? await digest(token) : null;
    const snapshot = repo instanceof AuthRepository
      ? await repo.startupSnapshot(hash, nowSeconds()) : undefined;
    const status = snapshot
      ? describeInstance(snapshot.site, env.SETUP_SECRET)
      : await systemStatus(instanceStore(env), env.SETUP_SECRET);
    if (!status.initialized) return { status, methods: null, session: null };
    const auth = new AuthService(repo, env, await repo.policy(env, snapshot?.policy));
    const [methods, session] = await Promise.all([
      auth.methods(snapshot?.owner), auth.validateSession(token, snapshot?.session),
    ]);
    return { status, methods, session: session && publicSession(session) };
  }
  async methods(owner?: boolean) {
    return {
      password: {
        enabled: !!this.policy.password_enabled,
        ready: !!this.policy.password_enabled,
      },
      github: {
        enabled: !!this.policy.github_enabled,
        ready: !!this.policy.github_enabled && githubReady(this.env),
      },
      owner_binding_required: owner ?? !!(await this.repo.owner()),
    };
  }
  async inspectInvitation(token: string) {
    const { site_name, invitation } = await this.repo.invitationPreview(await digest(token));
    const status = !invitation ? "unavailable" : invitation.revoked_at !== null ? "revoked" : invitation.consumed_at !== null ? "consumed" : invitation.expires_at <= nowSeconds() ? "expired" : "valid";
    return { site_name, status, expires_at: invitation?.expires_at ?? null };
  }
  requirePassword() {
    if (!this.policy.password_enabled)
      throw new AppError("login_method_disabled", 403, "邮箱密码登录已关闭。");
  }
  requireGithub() {
    if (!this.policy.github_enabled)
      throw new AppError("login_method_disabled", 403, "GitHub 登录已关闭。");
    if (!githubReady(this.env))
      throw new AppError("github_not_configured", 503, "GitHub 登录尚未配置。");
  }
  async rate(ip: string, identity?: string) {
    const now = nowSeconds();
    await this.repo.limit(await digest("auth:ip:" + ip), now, 60, 30);
    if (identity)
      await this.repo.limit(
        await digest("auth:identity:" + identity),
        now,
        900,
        10,
      );
    await this.repo.cleanup(now);
  }
  async session(token: string | undefined) {
    return this.validateSession(token);
  }
  private async validateSession(token: string | undefined, snapshot?: SessionRow | null) {
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    return this.sessionByHash(await digest(token), snapshot);
  }
  async sessionByHash(hash: string, s?: SessionRow | null) {
    if (s === undefined) s = await this.repo.session(hash, nowSeconds());
    if (!s) return null;
    const password = s.method === "password";
    if (
      s.status !== "active" ||
      (password
        ? !this.policy.password_enabled ||
          s.policy_epoch !== this.policy.password_epoch ||
          s.current_version !== s.credential_version
        : !this.policy.github_enabled ||
          s.policy_epoch !== this.policy.github_epoch)
    ) {
      await this.repo.revoke(hash, nowSeconds());
      return null;
    }
    if (this.repo instanceof AuthRepository && (s.last_active_at ?? s.created_at) <= nowSeconds() - 900) {
      await this.repo.touch(hash, nowSeconds());
    }
    return s;
  }
  async requireSession(token: string | undefined) {
    const s = await this.session(token);
    if (!s) throw new AppError("authentication_required", 401, "请登录。");
    return s;
  }
  async issue(id: string, method: "password" | "github", version: number, device: string | null = null) {
    const token = randomToken();
    await this.repo.issue(
      await digest(token),
      id,
      method,
      method === "password"
        ? this.policy.password_epoch
        : this.policy.github_epoch,
      version,
      nowSeconds(),
      this.policy.session_days,
      device,
    );
    return token;
  }
  async login(email: string, password: string, device?: string | null) {
    this.requirePassword();
    const row = await this.repo.password(email);
    const valid = await verifyPassword(password, row?.password_hash);
    if (!valid || !row || row.status !== "active")
      throw new AppError("invalid_credentials", 401, "邮箱或密码不正确。");
    return this.issue(row.id, "password", row.version, device);
  }
  async bootstrap(email: string, password: string, secret: string, device?: string | null) {
    this.requirePassword();
    await authorizeSetup(this.env.SETUP_SECRET, "Bearer " + secret);
    const owner = await this.repo.owner();
    if (!owner || owner.normalized_email !== email)
      throw new AppError(
        "owner_already_bound",
        409,
        "请检查初始化邮箱，或使用已有账号登录。",
      );
    await this.repo.bootstrap(
      owner,
      await hashPassword(password),
      this.policy.password_epoch,
      nowSeconds(),
    );
    return this.issue(owner.id, "password", 1, device);
  }
  async changePassword(
    token: string | undefined,
    password: string,
    current?: string,
  ) {
    this.requirePassword();
    const s = await this.requireSession(token);
    if (nowSeconds() - s.created_at > 600)
      throw new AppError(
        "reauthentication_required",
        401,
        "请重新登录后再修改密码。",
      );
    if (s.method === "password") {
      const row = await this.repo.password(s.normalized_email);
      if (!current || !(await verifyPassword(current, row?.password_hash)))
        throw new AppError("invalid_credentials", 401, "邮箱或密码不正确。");
    }
    await this.repo.setPassword(
      s.id,
      await hashPassword(password),
      this.policy.password_epoch,
      nowSeconds(),
    );
  }
  async logout(token: string | undefined) {
    if (token && /^[a-f0-9]{64}$/.test(token))
      await this.repo.revoke(await digest(token), nowSeconds());
  }
}
