import { z, type SetupInput } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import { authConfig } from "../../auth/config.ts";
import { AppError } from "../../services/errors.ts";
import { SupabaseIdentity } from "../../adapters/supabase-identity.ts";
import type { AuthStore, InstanceStore } from "../identity.ts";
import type { Member, OAuthRow } from "../auth.ts";
const integer = z.number().int().safe(),
  bit = z.union([z.literal(0), z.literal(1)]);
const member = z.object({
  id: z.string(),
  normalized_email: z.string(),
  display_name: z.string(),
  bio: z.string(),
  role: z.enum(["owner", "admin", "member"]),
  status: z.enum(["pending_verification", "active", "suspended"]),
  email_verified: bit,
});
const policy = z.object({
  revision: integer,
  session_days: integer,
  environment_password: bit,
  environment_github: bit,
  password_enabled: bit,
  github_enabled: bit,
  password_epoch: integer,
  github_epoch: integer,
});
const oauth = z.object({
  state_hash: z.string(),
  verifier_hash: z.string(),
  invitation_hash: z.string().nullable(),
  bootstrap_member_id: z.string().nullable(),
  policy_epoch: integer,
  expires_at: integer,
});
const stamp = () => ({
  audit_id: crypto.randomUUID(),
  created_at: new Date().toISOString(),
});
export class SupabaseAuthRepository implements AuthStore {
  readonly rpc: SupabaseIdentity;
  readonly requestId?: string;
  constructor(rpc: SupabaseIdentity, requestId?: string) {
    this.rpc = rpc;
    this.requestId = requestId;
  }
  policy(env: Bindings) {
    const c = authConfig(env);
    return this.rpc.call(
      "policy",
      { revision: c.revision, password: +c.password, github: +c.github },
      policy,
      this.requestId,
    );
  }
  invitationPreview(hash: string) {
    return this.rpc.call(
      "invitation_preview",
      { hash },
      z.object({
        site_name: z.string(),
        invitation: z
          .object({
            expires_at: integer,
            consumed_at: integer.nullable(),
            revoked_at: integer.nullable(),
          })
          .nullable(),
      }),
      this.requestId,
    );
  }
  owner() {
    return this.rpc.call("owner", {}, member.nullable(), this.requestId);
  }
  password(email: string) {
    return this.rpc.call(
      "password",
      { email },
      member.extend({ password_hash: z.string(), version: integer }).nullable(),
      this.requestId,
    );
  }
  async limit(hash: string, now: number, window: number, max: number) {
    const attempts = await this.rpc.call(
      "limit",
      { hash, now, window },
      integer,
      this.requestId,
    );
    if (attempts > max)
      throw new AppError(
        "rate_limited",
        429,
        "请求过于频繁，请稍后再试。",
        true,
      );
  }
  async cleanup(now: number) {
    await this.rpc.call("cleanup", { now }, z.null(), this.requestId);
  }
  session(hash: string, now: number) {
    return this.rpc.call(
      "session",
      { hash, now },
      member
        .extend({
          avatar_url: z.string().nullable(),
          method: z.enum(["password", "github"]),
          policy_epoch: integer,
          credential_version: integer,
          current_version: integer.nullable(),
          created_at: integer,
          expires_at: integer,
        })
        .nullable(),
      this.requestId,
    );
  }
  async revoke(hash: string, now: number) {
    await this.rpc.call("revoke", { hash, now }, z.null(), this.requestId);
  }
  async issue(
    hash: string,
    id: string,
    method: "password" | "github",
    epoch: number,
    version: number,
    now: number,
    days = 7,
    device: string | null = null,
  ) {
    await this.rpc.call(
      "issue",
      { hash, id, method, epoch, version, now, days, device },
      z.null(),
      this.requestId,
    );
  }
  async bootstrap(owner: Member, hash: string, epoch: number, now: number) {
    await this.rpc.call(
      "bootstrap",
      { id: owner.id, hash, epoch, now, ...stamp() },
      z.null(),
      this.requestId,
    );
  }
  async setPassword(id: string, hash: string, epoch: number, now: number) {
    await this.rpc.call(
      "set_password",
      { id, hash, epoch, now, ...stamp() },
      z.null(),
      this.requestId,
    );
  }
  async putOAuth(row: OAuthRow) {
    await this.rpc.call("put_oauth", row, z.null(), this.requestId);
  }
  consumeOAuth(hash: string, verifier: string, now: number) {
    return this.rpc.call(
      "consume_oauth",
      { hash, verifier, now },
      oauth.nullable(),
      this.requestId,
    );
  }
  githubMember(id: string) {
    return this.rpc.call(
      "github_member",
      { id },
      member.nullable(),
      this.requestId,
    );
  }
  bindGithub(
    transaction: OAuthRow,
    github_id: string,
    email: string,
    name: string,
    now: number,
  ) {
    return this.rpc.call(
      "bind_github",
      {
        id: transaction.bootstrap_member_id ?? crypto.randomUUID(),
        ...transaction,
        github_id,
        email,
        name,
        now,
        epoch: transaction.policy_epoch,
        ...stamp(),
      },
      z.string(),
      this.requestId,
    );
  }
}
export class SupabaseInstanceRepository implements InstanceStore {
  readonly rpc: SupabaseIdentity;
  readonly requestId?: string;
  constructor(rpc: SupabaseIdentity, requestId?: string) {
    this.rpc = rpc;
    this.requestId = requestId;
  }
  read() {
    return this.rpc.call(
      "instance_read",
      {},
      z
        .object({
          site_name: z.string(),
          setup_key: z.string(),
          setup_request_hash: z.string(),
          description: z.string(),
          help_url: z.string(),
          default_language: z.enum(["zh-CN", "en"]),
          timezone: z.string(),
        })
        .nullable(),
      this.requestId,
    );
  }
  async initialize(input: SetupInput, key: string, hash: string) {
    await this.rpc.call(
      "instance_initialize",
      { ...input, key, hash, id: crypto.randomUUID(), ...stamp() },
      z.null(),
      this.requestId,
    );
  }
}
