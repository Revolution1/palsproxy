import { groupSchema } from "@palsproxy/contracts";
import type { z, siteInputSchema, siteSchema } from "@palsproxy/contracts";
type StoredAvatar = { hash: string; png: string };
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
export type KeyRow = {
  last_used_at: number | null;
  id: string;
  name: string;
  scopes: string;
  resource_policy: string;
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
  credentialScopeGuard(p: Principal, scope: string) {
    if (p.kind !== "key") return [];
    const id = crypto.randomUUID();
    return [this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) s WHERE k.token_hash=? AND s.value=?) THEN 1 ELSE 0 END",id,p.hash,scope),this.statement("DELETE FROM auth_transaction_guards WHERE id=?",id)];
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
    const credential =
      p.kind === "key"
        ? "EXISTS(SELECT 1 FROM api_keys k WHERE k.member_id=m.id AND k.token_hash=? AND k.revoked_at IS NULL AND k.expires_at>?)"
        : "EXISTS(SELECT 1 FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials pc ON pc.member_id=s.member_id WHERE s.member_id=m.id AND s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=pc.version) OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch)))";
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM members m WHERE m.id=? AND m.role=? AND m.status='active' AND ${credential}) THEN 1 ELSE 0 END`,
        id,
        p.id,
        p.role,
        p.hash,
        now,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
  invitationScopeGuard(p:Principal,write=false){
    if(p.kind!=="key") return [];
    const id=crypto.randomUUID();
    return [this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) s WHERE k.token_hash=? AND s.value IN (?,'invitations:manage')) THEN 1 ELSE 0 END",id,p.hash,write?"invitations:write":"invitations:read"),this.statement("DELETE FROM auth_transaction_guards WHERE id=?",id)];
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
        ...(action.startsWith("invitation.") ? this.invitationScopeGuard(p,true) : []),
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
      : "id,display_name,bio,role,avatar_hash";
    const args: string[] = [cursor];
    const projectionArgs: string[] = [];
    if (!managed) {
      const groupFilter = p.kind === "key"
        ? " AND EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) sc,json_each(k.resource_policy,'$.groups.existing_ids') selected WHERE k.token_hash=? AND sc.value='groups:read' AND selected.value=g.id)" : "";
      if(p.kind === "key") projectionArgs.push(p.hash);
      fields += ", (SELECT json_group_array(json_object('id',id,'name',name)) FROM (SELECT g.id,g.name FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=members.id AND g.status='active'" + groupFilter + " ORDER BY g.name,g.id)) AS groups";
      const access = sourceReadAccess(p);
      fields += ", " + (p.kind === "key" ? "CASE WHEN NOT EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) sc WHERE k.token_hash=? AND sc.value='sources:read') THEN NULL ELSE " : "") +
        "(SELECT COUNT(*) FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_snapshots n ON n.id=s.snapshot_id AND n.source_id=s.id WHERE (s.kind='managed' OR n.id IS NOT NULL) AND " + access.sql + " AND " + sharedSourceFilter + " AND s.owner_id=members.id)" + (p.kind === "key" ? " END" : "") + " AS visible_share_count";
      projectionArgs.push(...(p.kind === "key" ? [p.hash] : []),...access.args);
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
      filter += ` AND EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=members.id AND g.id=? ${p.role === "member" ? "AND g.status='active'" : ""})`;
      args.push(filters.group_id);
    }
    if (managed && p.kind === "key") {
      filter += " AND id IN (SELECT value FROM json_each((SELECT resource_policy FROM api_keys WHERE token_hash=?),'$.members.existing_ids'))";
      args.push(p.hash);
    }
    const query=this.statement(`SELECT ${fields} FROM members WHERE id>? ${filter} ORDER BY id LIMIT 51`,...projectionArgs,...args);
    const rows=(await this.db.batch([...this.principalGuard(p),...this.credentialScopeGuard(p,managed?"members:manage":"members:read"),...(filters.group_id?this.selectedGroupGuard(p,filters.group_id):[]),query])).at(-1)!.results as (MemberRow & {groups?:string;visible_share_count?:number|null})[];
    if (managed) return rows as MemberRow[];
    return rows.map(({ groups, ...member }) => ({
      ...member,
      groups: JSON.parse(groups!) as { id: string; name: string }[],
    }));
  }
  selectedGroupGuard(p:Principal,groupId:string){
    if(p.kind!=="key")return [];
    const id=crypto.randomUUID();return [this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.groups.existing_ids') r WHERE k.token_hash=? AND r.value=?) THEN 1 ELSE 0 END",id,p.hash,groupId),this.statement("DELETE FROM auth_transaction_guards WHERE id=?",id)];
  }
  memberManagementGuard(p:Principal,id:string){
    if(p.kind!=="key")return [];
    const guard=crypto.randomUUID();return [...this.credentialScopeGuard(p,"members:manage"),this.statement("INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.members.existing_ids') r WHERE k.token_hash=? AND r.value=?) THEN 1 ELSE 0 END",guard,p.hash,id),this.statement("DELETE FROM auth_transaction_guards WHERE id=?",guard)];
  }
  async managedMember(p:Principal,id:string){
    const result=await this.db.batch([...this.principalGuard(p),...this.memberManagementGuard(p,id),this.statement(`SELECT m.id,m.display_name,m.bio,m.role,m.normalized_email AS email,m.status,m.revision,m.created_at,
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
    avatar?: StoredAvatar | null,
  ) {
    return this.write(p, "member.profile_updated", p.id, [
      this.statement(
        "UPDATE members SET display_name=?,bio=COALESCE(?,bio),revision=revision+1 WHERE id=?",
        name,
        bio ?? null,
        p.id,
      ),
      ...this.guard(),
      ...(avatar === undefined
        ? []
        : [
            this.statement(
              "UPDATE members SET avatar_hash=? WHERE id=?",
              avatar?.hash ?? null,
              p.id,
            ),
            this.statement(
              "DELETE FROM member_avatars WHERE member_id=?",
              p.id,
            ),
            ...(avatar
              ? [
                  this.statement(
                    "INSERT INTO member_avatars(member_id,hash,png) VALUES(?,?,?)",
                    p.id,
                    avatar.hash,
                    avatar.png,
                  ),
                ]
              : []),
          ]),
    ]);
  }
  async avatar(p: Principal, memberId: string, hash: string) {
    const results = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        "SELECT a.png FROM member_avatars a JOIN members m ON m.id=a.member_id WHERE m.id=? AND m.status='active' AND m.avatar_hash=a.hash AND a.hash=?",
        memberId,
        hash,
      ),
    ]);
    return results.at(-1)!.results[0] as { png: string } | undefined;
  }
  async updateMember(
    p: Principal,
    id: string,
    revision: number,
    input: { role: string; status: string },
  ) {
    const statements = [
      ...this.memberManagementGuard(p,id),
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
      );
    await this.write(p, "member.access_updated", id, statements);
  }
  siteStatement() {
    return this.statement(
      "SELECT site_name,revision,description,help_url,default_language,timezone FROM instance_state WHERE id=1",
    );
  }
  site(){return this.siteStatement().first<z.infer<typeof siteSchema>>();}
  async managedSite(p:Principal){try{const result=await this.db.batch([...this.principalGuard(p),...this.credentialScopeGuard(p,"site:manage"),this.siteStatement()]);return result.at(-1)!.results[0] as z.infer<typeof siteSchema>|undefined;}catch(error){if(String(error).includes("CHECK constraint failed"))throw new AppError("forbidden",403,"站点管理权限已改变。");throw error;}}
  updateSite(p: Principal, revision: number, input: z.infer<typeof siteInputSchema>) {
    return this.write(p, "site.updated", "instance", [
      ...this.credentialScopeGuard(p,"site:manage"),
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
        ...this.credentialScopeGuard(p, "groups:read"),
        this.statement(`SELECT g.id,g.name,g.status,g.revision,
          (SELECT json_group_array(id) FROM (SELECT m.id FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id ORDER BY m.id)) AS member_ids,
          CASE WHEN ?='key' AND NOT EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) sc WHERE k.id=? AND sc.value='members:read') THEN '[]' ELSE
          (SELECT json_group_array(json_object('id',id,'display_name',display_name,'avatar_hash',avatar_hash)) FROM (SELECT m.id,m.display_name,m.avatar_hash FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id ORDER BY m.display_name,m.id LIMIT 3)) END AS member_preview
          FROM member_groups g WHERE g.id>? AND (?<>'member' OR g.status='active') AND (?='session' OR EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.groups.existing_ids') selected WHERE k.id=? AND selected.value=g.id)) ORDER BY g.id LIMIT 51`,
          p.kind,p.key_id??null,cursor,p.role,p.kind,p.key_id??null),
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
      ...this.credentialScopeGuard(p, "groups:manage"),
      this.statement(
        "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,?,?,?)",
        id,
        name,
        p.id,
        new Date().toISOString(),
      ),
    ];
    if (p.kind === "key")
      statements.push(
        this.statement(
          "UPDATE api_keys SET resource_policy=json_insert(resource_policy,'$.groups.existing_ids[#]',?) WHERE id=? AND json_array_length(resource_policy,'$.groups.existing_ids')<100 AND json_extract(resource_policy,'$.groups.allow_create')=1",
          id,
          p.key_id!,
        ),
        ...this.guard(),
      );
    await this.write(p, "group.created", id, statements);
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
        "UPDATE member_groups SET name=?,status=?,revision=revision+1 WHERE id=? AND revision=? AND (?=0 OR status='active')",
        input.name,
        input.status,
        id,
        revision,
        Number(input.member_ids !== undefined),
      ),
      ...this.guard(),
      ...(input.member_ids === undefined
        ? []
        : this.groupMemberStatements(id, input.member_ids)),
    ]);
  }
  deleteGroup(p: Principal, id: string, revision: number, checks: DatabaseStatement[]) {
    return this.write(p, "group.deleted", id, [
      ...checks,
      this.statement("UPDATE member_groups SET revision=revision+1 WHERE id=? AND revision=?", id, revision),
      ...this.guard(),
      this.statement("UPDATE sources SET visibility=CASE WHEN json_array_length(sharing,'$.groups')=1 THEN 'private' ELSE visibility END,sharing=json_set(sharing,'$.visibility',CASE WHEN json_array_length(sharing,'$.groups')=1 THEN 'private' ELSE visibility END,'$.groups',json((SELECT json_group_array(json(value)) FROM json_each(sources.sharing,'$.groups') WHERE json_extract(value,'$.id')<>?))),revision=revision+1 WHERE EXISTS(SELECT 1 FROM json_each(sources.sharing,'$.groups') WHERE json_extract(value,'$.id')=?)", id, id),
      this.statement("DELETE FROM source_group_grants WHERE group_id=?", id),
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
        "UPDATE member_groups SET revision=revision+1 WHERE id=? AND revision=? AND status='active'",
        id,
        revision,
      ),
      ...this.guard(),
      ...this.groupMemberStatements(id, memberIds),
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
        "SELECT id,name,scopes,resource_policy,created_at,expires_at,revoked_at,last_used_at FROM api_keys WHERE member_id=? AND id>? ORDER BY id LIMIT 51",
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
        "INSERT INTO api_keys(id,member_id,name,token_hash,scopes,resource_policy,created_at,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM api_keys WHERE member_id=? AND revoked_at IS NULL AND expires_at>?)<20 AND ?<=(SELECT key_days FROM access_policy WHERE id=1) AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND member_id=? AND created_at>=?)",
        id,
        p.id,
        input.name,
        hash,
        JSON.stringify(input.scopes),
        JSON.stringify(input.resource_policy),
        now,
        now + input.expires_in_days * 86400,
        p.id,
        now,
        input.expires_in_days,
        p.hash,p.id,now-600,
      ),
      ...this.guard(),
    ]);
  }
  revokeKey(p: Principal, id: string) {
    return this.write(p, "api_key.revoked", id, [
      this.statement(
        "UPDATE api_keys SET revoked_at=COALESCE(revoked_at,?) WHERE id=? AND member_id=?",
        nowSeconds(),
        id,
        p.id,
      ),
      ...this.guard(),
    ]);
  }
  findKey(hash: string, now: number) {
    return this.statement(
      "SELECT k.id,k.member_id,k.scopes,k.resource_policy,k.created_at,m.role FROM api_keys k JOIN members m ON m.id=k.member_id WHERE k.token_hash=? AND k.revoked_at IS NULL AND k.expires_at>? AND m.status='active'",
      hash,
      now,
    ).first<{
      id: string;
      member_id: string;
      scopes: string;
      resource_policy: string;
      created_at: number;
      role: Principal["role"];
    }>();
  }

  async invitationReceipt(p: Principal, invitationId: string) {
    const row = await this.statement("SELECT r.id FROM operation_receipts r JOIN invitations i ON i.id=r.resource_id WHERE r.resource_kind='invitation' AND i.id=? AND i.created_by=? ORDER BY r.created_at DESC LIMIT 1", invitationId, p.id).first<{id: string}>();
    return row ? this.readReceipt(p, row.id) : null;
  }
  async readReceipt(p: Principal, id: string) {
    const resourceKeyAccess =
      p.kind === "key"
        ? `AND (
            (r.resource_kind='invitation' AND EXISTS(SELECT 1 FROM api_keys ik,json_each(ik.scopes) isc WHERE ik.member_id=? AND ik.token_hash=? AND isc.value IN ('invitations:write','invitations:manage'))) OR r.resource_kind NOT IN ('invitation','source','subscription','subscription_restore','subscription_generation','group','machine','machine_enrollment')
            OR EXISTS(
              SELECT 1 FROM api_keys k
              WHERE k.member_id=? AND k.token_hash=?
                AND EXISTS(
                  SELECT 1 FROM json_each(k.scopes)
                  WHERE value=CASE r.resource_kind
                    WHEN 'source' THEN 'sources:write'
                    WHEN 'subscription' THEN 'subscriptions:write'
                    WHEN 'subscription_restore' THEN 'subscriptions:write'
                    WHEN 'subscription_generation' THEN 'subscriptions:write'
                    WHEN 'group' THEN 'groups:manage'
                    WHEN 'machine' THEN 'machines:write'
                    WHEN 'machine_enrollment' THEN 'machines:enroll'
                  END
                )
                AND EXISTS(
                  SELECT 1 FROM json_each(k.resource_policy,CASE r.resource_kind
                    WHEN 'source' THEN '$.sources.existing_ids'
                    WHEN 'subscription' THEN '$.subscriptions.existing_ids'
                    WHEN 'subscription_restore' THEN '$.subscriptions.existing_ids'
                    WHEN 'subscription_generation' THEN '$.subscriptions.existing_ids'
                    WHEN 'group' THEN '$.groups.existing_ids'
                    ELSE '$.machines.existing_ids'
                  END)
                  WHERE value=CASE WHEN r.resource_kind='machine_enrollment'
                    THEN (SELECT machine_id FROM machine_enrollments WHERE id=r.resource_id)
                    ELSE r.resource_id
                  END
                )
            )
          )`
        : "";
    let results;
    try {
      results = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `SELECT r.*,CASE resource_kind WHEN 'notice' THEN EXISTS(SELECT 1 FROM notices n JOIN members m ON m.id=n.created_by WHERE n.id=r.resource_id AND n.created_by=? AND n.revision=1 AND n.status='draft' AND m.status='active' AND m.role IN ('owner','admin') AND (?='session' OR EXISTS(SELECT 1 FROM api_keys nk,json_each(nk.scopes) ns WHERE nk.token_hash=? AND ns.value='site:manage'))) WHEN 'subscription_generation' THEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=r.resource_id AND s.owner_id=?) WHEN 'subscription_restore' THEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=r.resource_id AND s.owner_id=?) WHEN 'machine_enrollment' THEN EXISTS(SELECT 1 FROM machine_enrollments e JOIN machines m ON m.id=e.machine_id WHERE e.id=r.resource_id AND m.owner_id=? AND m.enrollment_state='pending' AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>?) WHEN 'machine' THEN EXISTS(SELECT 1 FROM machines m WHERE m.id=r.resource_id AND m.owner_id=? AND m.revision=1 AND m.enrollment_state='pending') WHEN 'group' THEN EXISTS(SELECT 1 FROM member_groups g WHERE g.id=r.resource_id AND g.status='active') WHEN 'subscription' THEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=r.resource_id AND s.owner_id=? AND s.revision=1 AND s.status='active') WHEN 'source' THEN EXISTS(SELECT 1 FROM sources s WHERE s.id=r.resource_id AND s.owner_id=? AND s.status='active' AND s.deleted_at IS NULL) WHEN 'api_key' THEN EXISTS(SELECT 1 FROM api_keys k WHERE k.id=r.resource_id AND k.member_id=? AND k.revoked_at IS NULL AND k.expires_at>?) WHEN 'invitation' THEN EXISTS(SELECT 1 FROM invitations i WHERE i.id=r.resource_id AND i.created_by=? AND i.revoked_at IS NULL AND i.consumed_at IS NULL AND i.expires_at>? AND EXISTS(SELECT 1 FROM access_policy a JOIN members m ON m.id=i.created_by WHERE a.id=1 AND a.invitations_enabled=1 AND m.status='active' AND (m.role IN ('owner','admin') OR a.member_invitations=1))) ELSE 0 END ${resourceKeyAccess} AS available FROM operation_receipts r WHERE r.id=?`,
          p.id,
          p.kind,
          p.hash,
          p.id,
          p.id,
          p.id,
          nowSeconds(),
          p.id,
          p.id,
          p.id,
          p.id,
          nowSeconds(),
          p.id,
          nowSeconds(),
          ...(p.kind === "key" ? [p.id, p.hash, p.id, p.hash] : []),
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
  async invitations(p:Principal,cursor:string){
 const results=await this.db.batch([...this.principalGuard(p),...this.invitationScopeGuard(p),this.statement("SELECT id,email,created_by,(SELECT display_name FROM members WHERE members.id=invitations.created_by) AS creator_name,created_at,expires_at,consumed_at,revoked_at FROM invitations WHERE id>? AND (?='owner' OR created_by=?) ORDER BY id LIMIT 51",cursor,p.role,p.id)]).catch(error=>{if(String(error).includes('CHECK constraint failed'))throw new AppError('forbidden',403,'邀请读取权限已改变。');throw error;});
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
