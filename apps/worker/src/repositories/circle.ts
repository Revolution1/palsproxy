import type { InvitationFilters } from "@palsproxy/contracts";
import { groupSchema } from "@palsproxy/contracts";
import type { z, siteInputSchema, siteSchema } from "@palsproxy/contracts";

import { sourceReadAccess, sharedSourceFilter } from "./source-access.ts";
import type { Receipt } from "../services/idempotency.ts";
import type { KeyInput, ManagedMemberListFilters } from "@palsproxy/contracts";
export type MemberRow = {
  id: string;
  display_name: string;
  bio: string;
  role: "owner" | "admin" | "member";
  email: string;
  status: string;
  revision: number;
};
type GroupRow = {
  id: string;
  name: string;
  status: "active" | "archived";
  revision: number;
};
// api_keys.expires_at is NOT NULL. Reserve the largest exact integer for
// unbounded keys so all SQL authorization and delegation checks stay identical.
// Keep in sync with Postgres 0100. The API always exposes null for this value.
export const UNBOUNDED_KEY_EXPIRY = Number.MAX_SAFE_INTEGER;
export type KeyRow = {
  last_used_at: number | null;
  id: string;
  name: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
};
import type { DatabaseStatement } from "../database/port.ts";

import { AuthRepository } from "./auth.ts";
import type { Principal, ReadPrincipal } from "../services/principal.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError, usageConstraintError, governanceConstraintError } from "../services/errors.ts";
export class CircleRepository extends AuthRepository {
  receipt?: Receipt;
  memberCredentialSQL(p: Principal) {
    const credential =
      p.kind === "key"
        ? "EXISTS(SELECT 1 FROM api_keys k WHERE k.member_id=m.id AND k.token_hash=? AND k.revoked_at IS NULL AND k.expires_at>?)"
        : "EXISTS(SELECT 1 FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials pc ON pc.member_id=s.member_id WHERE s.member_id=m.id AND s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=pc.version) OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch)))";
    return `EXISTS(SELECT 1 FROM members m WHERE m.id=? AND m.role=? AND m.status='active' AND ${credential})`;
  }
  memberReadCheck(p: Principal) {
    return this.statement(`SELECT ${this.memberCredentialSQL(p)} AS allowed`, p.id, p.role, p.hash, nowSeconds());
  }
  // Recheck the authorizing credential and role inside each mutation transaction.
  principalGuard(p: ReadPrincipal) {
    const id = crypto.randomUUID(),
      now = nowSeconds();
    if (p.kind === "subscription_generation") {
      return [this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM subscriptions s JOIN members m ON m.id=s.owner_id JOIN subscription_generation_state g ON g.subscription_id=s.id WHERE s.id=? AND s.owner_id=? AND s.revision=? AND s.status='active' AND m.status='active' AND m.role=? AND g.lease_token=? AND g.lease_revision=s.revision AND g.lease_until>?) THEN 1 ELSE 0 END",
        id,p.subscription_id,p.id,p.subscription_revision,p.role,p.lease_token,now,
      ),this.statement("DELETE FROM auth_transaction_guards WHERE id=?",id)];
    }
    if (p.kind === "subscription") {
      const named =
        p.subscription_link_id && p.subscription_link_id !== "default";
      return [
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.id=? AND s.owner_id=? AND s.revision=? AND ${named ? "EXISTS(SELECT 1 FROM subscription_links l WHERE l.subscription_id=s.id AND l.id=? AND l.token_hash=? AND l.status='active')" : "s.token_hash=? AND s.default_link_status='active'"} AND s.status='active' AND m.status='active' AND m.role=?) THEN 1 ELSE 0 END`,
          id,
          p.subscription_id,
          p.id,
          p.subscription_revision,
          ...(named ? [p.subscription_link_id!] : []),
          p.hash,
          p.role,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
      ];
    }
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN ${this.memberCredentialSQL(p)} THEN 1 ELSE 0 END`,
        id,
        p.id,
        p.role,
        p.hash,
        now,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
  auditPrincipal(p: Principal, action: string, id: string, eventId: string = crypto.randomUUID(), correlation: {task_id?:string;resource_revision?:number} = {}) {
    return this.statement(
      "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id,resource_revision) VALUES(?,?,?,?,?,?,?,?)",
      eventId,
      p.id,
      action,
      id,
      new Date().toISOString(),
      p.request_id ?? null,
      correlation.task_id ?? null,
      correlation.resource_revision ?? null,
    );
  }
  async write(
    p: Principal,
    action: string,
    id: string,
    statements: DatabaseStatement[],
    eventId?: string,
    correlation: {task_id?:string;resource_revision?:number} = {},
  ) {
    // Runtime defense as well as the Principal type boundary: download and task identities never authorize user writes.
    if (p.kind !== "session" && p.kind !== "key")
      throw new AppError("forbidden", 403, "此身份不能修改资源。");
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...statements,
        this.auditPrincipal(p, action, id, eventId, correlation),
        ...(this.receipt
          ? [
              this.statement(
                "INSERT INTO operation_receipts(id,request_hash,resource_kind,resource_id,response_json,response_sealed,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)",
                this.receipt.id,
                this.receipt.request_hash,
                this.receipt.resource_kind,
                this.receipt.resource_id,
                this.receipt.response_json,
                this.receipt.response_sealed,
                this.receipt.created_at,
                this.receipt.expires_at,
              ),
            ]
          : []),
      ]);
    } catch (e) {
      const budgetError = governanceConstraintError(e) ?? usageConstraintError(e);
      if (budgetError) throw budgetError;
      if (
        String(e).includes("CHECK constraint failed") ||
        String(e).includes("UNIQUE constraint failed")
      )
        throw new AppError(
          "revision_conflict",
          409,
          "数据或权限已改变，请刷新后重试。",
        );
      throw e;
    }
  }
  async members(
    p: Principal,
    cursor: string,
    managed: boolean,
    filters: ManagedMemberListFilters = {},
    memberId?: string,
  ) {
    let fields = managed
      ? "id,display_name,bio,role,normalized_email AS email,status,revision,created_at"
      : "id,display_name,bio,role,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=members.id AND i.provider='github' AND i.provider_user_id GLOB '[1-9]*' AND i.provider_user_id NOT GLOB '*[^0-9]*' AND length(i.provider_user_id)<=16) AS avatar_url";
    const args: string[] = [cursor];
    const projectionArgs: string[] = [];
    if (!managed) {
      fields += ", (SELECT json_group_array(json_object('id',id,'name',name)) FROM (SELECT g.id,g.name FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=members.id AND g.created_by=? AND g.status='active' ORDER BY g.name,g.id)) AS groups";
      const access = sourceReadAccess(p);
      fields += `, (SELECT COUNT(*) FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_snapshots n ON n.id=s.snapshot_id AND n.source_id=s.id WHERE (s.kind='managed' OR n.id IS NOT NULL) AND ${access.sql} AND ${sharedSourceFilter} AND s.owner_id=members.id) AS visible_share_count`;
      projectionArgs.push(p.id, ...access.args);
    }
    let filter = managed ? "" : " AND status='active'";
    if (memberId) {
      filter += " AND id=?";
      args.push(memberId);
    }
    if (filters.q) {
      filter += " AND instr(lower(display_name),lower(?))>0";
      args.push(filters.q);
    }
    if (managed && filters.role) {filter += " AND role=?"; args.push(filters.role);}
    if (managed && filters.status) {filter += " AND status=?"; args.push(filters.status);}
    if (filters.group_id) {
      filter += ` AND EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=members.id AND g.id=? AND g.created_by=?)`;
      args.push(filters.group_id,p.id);
    }

    const query=this.statement(`SELECT ${fields} FROM members WHERE id>? ${filter} ORDER BY id LIMIT 51`,...projectionArgs,...args);
    const result = await this.db.batch([
      ...this.principalGuard(p),
      query,
    ]);
    const rows = result.at(-1)!.results as (MemberRow & {groups?:string;visible_share_count?:number|null})[];
    if (managed) return rows as MemberRow[];
    return rows.map(({ groups, ...member }) => ({
      ...member,
      groups: JSON.parse(groups!) as { id: string; name: string }[],
    }));
  }
  async managedMember(p:Principal,id:string){
    const result=await this.db.batch([...this.principalGuard(p),this.statement(`SELECT m.id,m.display_name,m.bio,m.role,m.normalized_email AS email,m.status,m.revision,m.created_at,
      (SELECT count(*) FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials pc ON pc.member_id=s.member_id WHERE s.member_id=m.id AND m.status='active' AND s.revoked_at IS NULL AND s.expires_at>unixepoch() AND ((s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch) OR (s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=pc.version))) AS active_sessions,
      (SELECT count(*) FROM api_keys k WHERE k.member_id=m.id AND m.status='active' AND k.revoked_at IS NULL AND k.expires_at>unixepoch()) AS active_keys,
      CASE WHEN m.role='owner' AND m.status='active' AND (SELECT count(*) FROM members WHERE role='owner' AND status='active')=1 THEN 1 ELSE 0 END AS last_active_owner
      FROM members m WHERE m.id=?`,id)]);
    const row=result.at(-1)!.results[0] as Record<string,unknown>|undefined;return row?{...row,last_active_owner:!!row.last_active_owner}:null;
  }
  memberAccess(id: string) {
    return this.statement(
      "SELECT role,status FROM members WHERE id=?",
      id,
    ).first<{ role: string; status: string }>();
  }
  profile(
    p: Principal,
    name: string,
    bio?: string,
  ) {
    return this.write(p, "member.profile_updated", p.id, [
      this.statement(
        "UPDATE members SET display_name=?,bio=COALESCE(?,bio),revision=revision+1 WHERE id=?",
        name,
        bio ?? null,
        p.id,
      ),
      ...this.guard(),
    ]);
  }
  async updateMember(
    p: Principal,
    id: string,
    revision: number,
    input: { role: string; status: string },
  ) {
    const statements = [
      this.statement(
        `UPDATE members SET role=?,status=?,revision=revision+1 WHERE id=? AND revision=? AND status!='pending_verification' AND (?='owner' OR role='member') AND (role!='owner' OR status!='active' OR (?='owner' AND ?='active') OR (SELECT COUNT(*) FROM members WHERE role='owner' AND status='active')>1)`,
        input.role,
        input.status,
        id,
        revision,
        p.role,
        input.role,
        input.status,
      ),
      ...this.guard(),
    ];
    if (input.status === "suspended")
      statements.push(
        this.statement(
          "UPDATE sessions SET revoked_at=? WHERE member_id=? AND revoked_at IS NULL",
          nowSeconds(),
          id,
        ),
        this.statement(
          "UPDATE api_keys SET revoked_at=? WHERE member_id=? AND revoked_at IS NULL",
          nowSeconds(),
          id,
        ),
        // Drop issued download credentials. The restored account can explicitly reset links.
        this.statement(
          "UPDATE subscription_links SET token_hash=lower(hex(randomblob(32))),sealed_token='' WHERE sealed_token<>'' AND subscription_id IN(SELECT id FROM subscriptions WHERE owner_id=?)",
          id,
        ),
        this.statement(
          "UPDATE subscriptions SET token_hash=lower(hex(randomblob(32))),sealed_token='',revision=revision+1,updated_at=? WHERE owner_id=? AND sealed_token<>''",
          new Date().toISOString(),
          id,
        ),
      );
    await this.write(p, "member.access_updated", id, statements);
  }
  siteStatement() {
    return this.statement(
      "SELECT site_name,revision,description,help_url,default_language,timezone FROM instance_state WHERE id=1",
    );
  }
  site(){return this.siteStatement().first<z.infer<typeof siteSchema>>();}
  async managedSite(p:Principal){try{const result=await this.db.batch([...this.principalGuard(p),this.siteStatement()]);return result.at(-1)!.results[0] as z.infer<typeof siteSchema>|undefined;}catch(error){if(String(error).includes("CHECK constraint failed"))throw new AppError("forbidden",403,"站点管理权限已改变。");throw error;}}
  updateSite(p: Principal, revision: number, input: z.infer<typeof siteInputSchema>) {
    return this.write(p, "site.updated", "instance", [
      this.statement(
        "UPDATE instance_state SET site_name=?,description=COALESCE(?,description),help_url=COALESCE(?,help_url),default_language=COALESCE(?,default_language),timezone=COALESCE(?,timezone),revision=revision+1 WHERE id=1 AND revision=?",
        input.site_name, input.description ?? null, input.help_url ?? null, input.default_language ?? null, input.timezone ?? null,
        revision,
      ),
      ...this.guard(),
    ]);
  }
  async groups(p: Principal, cursor: string) {
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(`SELECT g.id,g.name,g.status,g.revision,
          (SELECT json_group_array(id) FROM (SELECT m.id FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id ORDER BY m.id)) AS member_ids,
          (SELECT json_group_array(json_object('id',id,'display_name',display_name,'avatar_url',avatar_url)) FROM (SELECT m.id,m.display_name,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=m.id AND i.provider='github' AND i.provider_user_id GLOB '[1-9]*' AND i.provider_user_id NOT GLOB '*[^0-9]*' AND length(i.provider_user_id)<=16) AS avatar_url FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id ORDER BY m.display_name,m.id LIMIT 3)) AS member_preview
          FROM member_groups g WHERE g.id>? AND g.created_by=? ORDER BY g.id LIMIT 51`,
          cursor,p.id),
      ]);
      return results.at(-1)!.results.map(raw => {
        const row=raw as Record<string,unknown>;
        return groupSchema.parse({...row,member_ids:JSON.parse(String(row.member_ids)),member_preview:JSON.parse(String(row.member_preview))});
      });
    } catch(error) {
      if(String(error).includes("CHECK constraint failed")) throw new AppError("forbidden",403,"分组读取权限已改变。");
      throw error;
    }
  }

  async createGroup(p: Principal, id: string, name: string) {
    const statements = [
      this.statement(
        "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,?,?,?)",
        id,
        name,
        p.id,
        new Date().toISOString(),
      ),
    ];
    await this.write(p, "group.created", id, statements);
  }
  // Check the final union of active groups, never the temporary empty roster
  // between DELETE and INSERT. Other groups can still authorize the member.
  private revokeRemovedGroupAccess(id: string) {
    return this.statement(
      `UPDATE subscription_node_access SET generation=generation+1 WHERE retired=0 AND source_id IN (
       SELECT s.id FROM sources s JOIN member_groups changed ON changed.created_by=s.owner_id AND changed.id=?
       WHERE s.kind='managed' AND s.visibility='groups' AND EXISTS (
         SELECT 1 FROM json_each(s.sharing,'$.groups') sg WHERE json_extract(sg.value,'$.id')=changed.id)
      ) AND NOT EXISTS (
       SELECT 1 FROM sources s WHERE s.id=subscription_node_access.source_id AND (
         s.owner_id=subscription_node_access.member_id OR EXISTS (
           SELECT 1 FROM json_each(s.sharing,'$.groups') sg JOIN member_groups g ON g.id=json_extract(sg.value,'$.id') AND g.created_by=s.owner_id
           JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=subscription_node_access.member_id AND g.status='active'
         )))`,
      id,
    );
  }
  updateGroup(
    p: Principal,
    id: string,
    revision: number,
    input: { name: string; status: string; member_ids?: string[] },
    checks: DatabaseStatement[] = [],
  ) {
    return this.write(p, "group.updated", id, [
      ...checks,
      this.statement(
        "UPDATE member_groups SET name=?,status=?,revision=revision+1 WHERE id=? AND created_by=? AND revision=? AND (?=0 OR status='active')",
        input.name,
        input.status,
        id,
        p.id,
        revision,
        Number(input.member_ids !== undefined),
      ),
      ...this.guard(),
      ...(input.member_ids === undefined
        ? []
        : this.groupMemberStatements(id, input.member_ids)),
      this.revokeRemovedGroupAccess(id),
    ]);
  }
  deleteGroup(p: Principal, id: string, revision: number, checks: DatabaseStatement[]) {
    return this.write(p, "group.deleted", id, [
      ...checks,
      this.statement("UPDATE member_groups SET revision=revision+1 WHERE id=? AND created_by=? AND revision=?", id, p.id, revision),
      ...this.guard(),
      this.statement("UPDATE sources SET visibility=CASE WHEN json_array_length(sharing,'$.groups')=1 THEN 'private' ELSE visibility END,sharing=json_set(sharing,'$.visibility',CASE WHEN json_array_length(sharing,'$.groups')=1 THEN 'private' ELSE visibility END,'$.groups',json((SELECT json_group_array(json(value)) FROM json_each(sources.sharing,'$.groups') WHERE json_extract(value,'$.id')<>?))),revision=revision+1 WHERE owner_id=? AND EXISTS(SELECT 1 FROM json_each(sources.sharing,'$.groups') WHERE json_extract(value,'$.id')=?)", id, p.id, id),
      this.statement("DELETE FROM member_group_members WHERE group_id=?", id),
      this.statement("DELETE FROM member_groups WHERE id=?", id),
      ...this.guard(),
    ]);
  }
  setGroupMembers(
    p: Principal,
    id: string,
    revision: number,
    memberIds: string[],
    checks: DatabaseStatement[] = [],
  ) {
    return this.write(p, "group.members_updated", id, [
      ...checks,
      this.statement(
        "UPDATE member_groups SET revision=revision+1 WHERE id=? AND created_by=? AND revision=? AND status='active'",
        id,
        p.id,
        revision,
      ),
      ...this.guard(),
      ...this.groupMemberStatements(id, memberIds),
      this.revokeRemovedGroupAccess(id),
    ]);
  }
  private groupMemberStatements(id: string, memberIds: string[]) {
    const guardId = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN (SELECT COUNT(*) FROM members WHERE status='active' AND id IN (SELECT value FROM json_each(?)))=? THEN 1 ELSE 0 END",
        guardId,
        JSON.stringify(memberIds),
        memberIds.length,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guardId),
      this.statement("DELETE FROM member_group_members WHERE group_id=?", id),
      this.statement(
        "INSERT INTO member_group_members(group_id,member_id) SELECT ?,value FROM json_each(?)",
        id,
        JSON.stringify(memberIds),
      ),
    ];
  }
  async recordKeyUse(hash: string, now: number) {
    await this.statement(
      "UPDATE api_keys SET last_used_at=? WHERE token_hash=? AND revoked_at IS NULL AND expires_at>? AND (last_used_at IS NULL OR last_used_at<?) AND EXISTS(SELECT 1 FROM members WHERE members.id=api_keys.member_id AND members.status='active')",
      now, hash, now, now,
    ).run();
  }
  async keys(memberId: string, cursor: string) {
    return (
      await this.statement(
        "SELECT id,name,created_at,expires_at,revoked_at,last_used_at FROM api_keys WHERE member_id=? AND deleted_at IS NULL AND id>? ORDER BY id LIMIT 51",
        memberId,
        cursor,
      ).all<KeyRow>()
    ).results;
  }
  createKey(
    p: Principal,
    id: string,
    hash: string,
    input: KeyInput,
    now: number,
  ) {
    return this.write(p, "api_key.created", id, [
      this.statement(
        "INSERT INTO api_keys(id,member_id,name,token_hash,created_at,expires_at) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM api_keys WHERE member_id=? AND revoked_at IS NULL AND expires_at>?)<20 AND EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND (? IS NULL OR ? BETWEEN 1 AND key_days)) AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND member_id=? AND created_at>=?)",
        id,
        p.id,
        input.name,
        hash,
        now,
        input.expires_in_days === null ? UNBOUNDED_KEY_EXPIRY : now + input.expires_in_days * 86400,
        p.id,
        now,
        input.expires_in_days,
        input.expires_in_days,
        p.hash,p.id,now-600,
      ),
      ...this.guard(),
    ]);
  }
  deleteKey(p: Principal, id: string) {
    const now = nowSeconds();
    return this.write(p, "api_key.deleted", id, [
      this.statement(
        "UPDATE api_keys SET deleted_at=? WHERE id=? AND member_id=? AND deleted_at IS NULL AND (revoked_at IS NOT NULL OR expires_at<=?)",
        now, id, p.id, now,
      ),
      ...this.guard(),
      this.statement(
        "UPDATE operation_receipts SET response_sealed=NULL WHERE resource_kind='api_key' AND resource_id=?",
        id,
      ),
    ]);
  }
  revokeKey(p: Principal, id: string) {
    return this.write(p, "api_key.revoked", id, [
      this.statement(
        "UPDATE api_keys SET revoked_at=COALESCE(revoked_at,?) WHERE id=? AND member_id=? AND deleted_at IS NULL",
        nowSeconds(),
        id,
        p.id,
      ),
      ...this.guard(),
    ]);
  }
  findKey(hash: string, now: number) {
    return this.statement(
      "SELECT k.id,k.member_id,k.created_at,m.role FROM api_keys k JOIN members m ON m.id=k.member_id WHERE k.token_hash=? AND k.revoked_at IS NULL AND k.expires_at>? AND m.status='active'",
      hash,
      now,
    ).first<{
      id: string;
      member_id: string;
      created_at: number;
      role: Principal["role"];
    }>();
  }

  async invitationReceipt(p: Principal, invitationId: string) {
    const row = await this.statement("SELECT r.id FROM operation_receipts r JOIN invitations i ON i.id=r.resource_id WHERE r.resource_kind='invitation' AND i.id=? AND i.created_by=? ORDER BY r.created_at DESC LIMIT 1", invitationId, p.id).first<{id: string}>();
    return row ? this.readReceipt(p, row.id) : null;
  }
  async readReceipt(p: Principal, id: string) {
    let results;
    try {
      results = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `SELECT r.*,CASE resource_kind WHEN 'notice' THEN EXISTS(SELECT 1 FROM notices n JOIN members m ON m.id=n.created_by WHERE n.id=r.resource_id AND n.created_by=? AND n.revision=1 AND n.status='draft' AND m.status='active' AND m.role IN ('owner','admin')) WHEN 'subscription_generation' THEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=r.resource_id AND s.owner_id=?) WHEN 'subscription_restore' THEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=r.resource_id AND s.owner_id=?) WHEN 'machine_enrollment' THEN EXISTS(SELECT 1 FROM machine_enrollments e JOIN machines m ON m.id=e.machine_id WHERE e.id=r.resource_id AND m.owner_id=? AND m.enrollment_state='pending' AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>?) WHEN 'machine' THEN EXISTS(SELECT 1 FROM machines m WHERE m.id=r.resource_id AND m.owner_id=? AND m.revision=1 AND m.enrollment_state='pending') WHEN 'group' THEN EXISTS(SELECT 1 FROM member_groups g WHERE g.id=r.resource_id AND g.created_by=? AND g.status='active') WHEN 'subscription' THEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=r.resource_id AND s.owner_id=? AND ((s.revision=1 AND s.status='active') OR r.response_json='{"ok":true}')) WHEN 'source' THEN EXISTS(SELECT 1 FROM sources s WHERE s.id=r.resource_id AND s.owner_id=? AND s.status='active' AND s.deleted_at IS NULL) WHEN 'api_key' THEN EXISTS(SELECT 1 FROM api_keys k WHERE k.id=r.resource_id AND k.member_id=? AND k.revoked_at IS NULL AND k.expires_at>?) WHEN 'invitation' THEN EXISTS(SELECT 1 FROM invitations i WHERE i.id=r.resource_id AND i.created_by=? AND i.revoked_at IS NULL AND i.consumed_at IS NULL AND i.expires_at>? AND EXISTS(SELECT 1 FROM access_policy a JOIN members m ON m.id=i.created_by WHERE a.id=1 AND a.invitations_enabled=1 AND m.status='active' AND (m.role IN ('owner','admin') OR a.member_invitations=1))) ELSE 0 END AS available FROM operation_receipts r WHERE r.id=?`,
          p.id,
          p.id,
          p.id,
          p.id,
          nowSeconds(),
          p.id,
          p.id,
          p.id,
          p.id,
          p.id,
          nowSeconds(),
          p.id,
          nowSeconds(),
          id,
        ),
      ]);
    } catch (e) {
      if (String(e).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "权限已改变，请重新登录。",
        );
      throw e;
    }
    return (
      (results[results.length - 1].results[0] as
        (Receipt & { available: number }) | undefined) ?? null
    );
  }
  async cleanReceipts(now: number) {
    await this.db.batch([
      this.statement(
        "UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE expires_at<=? AND (response_sealed IS NOT NULL OR response_json IS NOT NULL)",
        now,
      ),
      this.statement(
        "DELETE FROM operation_receipts WHERE created_at<?",
        now - 604800,
      ),
    ]);
  }
  async invitations(p:Principal,cursor:string, filters: InvitationFilters = {}){
 const results=await this.db.batch([...this.principalGuard(p),this.statement("SELECT id,email,created_by,(SELECT display_name FROM members WHERE members.id=invitations.created_by) AS creator_name,created_at,expires_at,consumed_at,revoked_at FROM invitations WHERE id>? AND (?='owner' OR created_by=?) AND (?='' OR instr(lower(email),lower(?))>0) AND (?='' OR CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN consumed_at IS NOT NULL THEN 'consumed' WHEN expires_at<=? THEN 'expired' ELSE 'active' END=?) ORDER BY id LIMIT 51",cursor,p.role,p.id,filters.q??'',filters.q??'',filters.status??'',nowSeconds(),filters.status??'')]).catch(error=>{if(String(error).includes('CHECK constraint failed'))throw new AppError('forbidden',403,'邀请读取权限已改变。');throw error;});
 return results.at(-1)!.results as {id:string;email:string|null;created_by:string;creator_name:string;created_at:number;expires_at:number;consumed_at:number|null;revoked_at:number|null}[];
 }
  addInvitation(
    p: Principal,
    id: string,
    hash: string,
    email: string | null,
    now: number,
    expiresAt: number,
    policyRevision: number,
  ) {
    return this.write(p, "invitation.created", id, [
      this.statement(
        "INSERT INTO invitations(id,token_hash,email,created_by,created_at,expires_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND revision=? AND invitations_enabled=1 AND (? IN ('owner','admin') OR member_invitations=1))",
        id,
        hash,
        email,
        p.id,
        now,
        expiresAt,
        policyRevision,
        p.role,
      ),
      ...this.guard(),
    ]);
  }
  revokeInvitation(p: Principal, id: string) {
    return this.write(p, "invitation.revoked", id, [
      this.statement(
        "UPDATE invitations SET revoked_at=COALESCE(revoked_at,?) WHERE id=? AND (?='owner' OR created_by=?)",
        nowSeconds(),
        id,
        p.role,
        p.id,
      ),
      ...this.guard(),
    ]);
  }
}
