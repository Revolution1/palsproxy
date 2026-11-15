import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { requireManager, resource } from "./principal.ts";
import { memberStore, type MemberStore } from "../repositories/members.ts";
import { prepareMemberAvatar } from "./member-avatar.ts";
import { AppError } from "./errors.ts";
import {
  managedMemberDetailSchema,
  type ManagedMemberListFilters,
  type z,
  type memberUpdateSchema,
} from "@palsproxy/contracts";
export class MemberService {
  readonly repo: MemberStore;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.repo = memberStore(env, p);
    this.p = p;
  }
  async members(cursor: string, filters: ManagedMemberListFilters = {}) {
    requireManager(this.p);
    if (filters.group_id) resource(this.p, "groups", filters.group_id);
    try {
      const rows = await this.repo.members(this.p, cursor, true, filters);
      return {
        items: rows.slice(0, 50),
        next_cursor: rows.length > 50 ? rows[49].id : null,
      };
    } catch (e) {
      if (String(e).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "成员读取权限已改变。");
      throw e;
    }
  }
  async managedMember(id: string) {
    requireManager(this.p);
    resource(this.p, "members", id);
    try {
      const row = await this.repo.managedMember(this.p, id);
      if (!row) throw new AppError("not_found", 404, "成员不存在。");
      return managedMemberDetailSchema.parse(row);
    } catch (e) {
      if (String(e).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "用户管理权限已改变。");
      throw e;
    }
  }
  async updateMember(
    id: string,
    revision: number,
    input: z.infer<typeof memberUpdateSchema>,
  ) {
    requireManager(this.p);
    resource(this.p, "members", id);
    const target = await this.repo.memberAccess(id);
    if (!target) throw new AppError("not_found", 404, "成员不存在。");
    if (target.status === "pending_verification")
      throw new AppError(
        "invalid_input",
        400,
        "尚未绑定的所有者不能通过管理接口激活。",
      );
    if (
      this.p.role !== "owner" &&
      (target.role !== "member" || input.role !== "member")
    )
      throw new AppError("forbidden", 403, "只有所有者可调整管理角色。");
    await this.repo.updateMember(this.p, id, revision, input);
  }
  async profile(name: string, bio?: string, avatarPng?: string | null) {
    const avatar =
      typeof avatarPng === "string"
        ? await prepareMemberAvatar(avatarPng)
        : avatarPng;
    return this.repo.profile(this.p, name, bio, avatar);
  }
  async avatar(id: string, hash: string) {
    const avatar = await this.repo.avatar(this.p, id, hash);
    if (!avatar) throw new AppError("not_found", 404, "头像不存在。");
    return Uint8Array.from(atob(avatar.png), (c) => c.charCodeAt(0));
  }
}
