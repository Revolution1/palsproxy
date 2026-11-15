import { memberStore } from "../repositories/members.ts";
import { groupCatalogStore } from "../repositories/group-catalog.ts";
import {CredentialService} from "./credentials.ts";
import {SiteService} from "./site.ts";
import {MemberService} from "./members.ts";
import {InvitationService} from "./invitations.ts";
import { GroupChangeService } from "./group-change.ts";
import { idempotent } from "./idempotency.ts";
import type { Bindings } from "../types.ts";
import { CircleRepository } from "../repositories/circle.ts";
import {
  requireManager,
  resource,
  type Principal,
} from "./principal.ts";
import { AppError } from "./errors.ts";
import {
  publicMemberSchema,
  z,
  type KeyInput,
  type ManagedMemberListFilters,
  type groupUpdateSchema,
  type groupDeleteSchema,
  type memberUpdateSchema,
  type siteInputSchema,
} from "@palsproxy/contracts";
const page = <T extends { id: string }>(rows: T[]) => ({
  items: rows.slice(0, 50),
  next_cursor: rows.length > 50 ? rows[49].id : null,
});
export class CircleService {
  private repository?: CircleRepository;
  get repo() { return this.repository ??= new CircleRepository(this.env.DB); }
  p: Principal;
  env: Bindings;
  constructor(env: Bindings, p: Principal) {
    this.p = p;
    this.env = env;
  }
  async members(
    cursor: string,
    managed = false,
    filters: ManagedMemberListFilters = {},
  ) {
    if (managed) return new MemberService(this.env,this.p).members(cursor,filters);
    if (filters.group_id) resource(this.p, "groups", filters.group_id);
    try{return page(await memberStore(this.env,this.p).directory(this.p, cursor, filters));}catch(error){if(String(error).includes("CHECK constraint failed"))throw new AppError("forbidden",403,"成员读取权限已改变。");throw error;}
  }
  managedMember(id:string){return new MemberService(this.env,this.p).managedMember(id);}
  async publicMember(id: string) {
    const [member] = await memberStore(this.env,this.p).directory(this.p, "", {}, id);
    if (!member) throw new AppError("not_found", 404, "成员不存在。");
    return publicMemberSchema.parse(member);
  }
  profile(name:string,bio?:string,avatar?:string|null){return new MemberService(this.env,this.p).profile(name,bio,avatar);}
  avatar(id:string,hash:string){return new MemberService(this.env,this.p).avatar(id,hash);}
  updateMember(id:string,revision:number,input:z.infer<typeof memberUpdateSchema>){return new MemberService(this.env,this.p).updateMember(id,revision,input);}
  site(){return new SiteService(this.env,this.p).site();}
  updateSite(revision:number,input:string|z.infer<typeof siteInputSchema>){return new SiteService(this.env,this.p).updateSite(revision,input);}
  async groups(cursor: string) {
    return page(await groupCatalogStore(this.env, this.p).groups(this.p, cursor));
  }
  async createGroup(name: string, requestKey?: string) {
    requireManager(this.p);
    if (this.p.kind === "key" && !this.p.policy!.groups.allow_create)
      throw new AppError("forbidden", 403, "密钥不能创建分组。");
    const repo = groupCatalogStore(this.env, this.p);
    return idempotent(
      this.env,
      repo,
      this.p,
      "POST /groups",
      requestKey,
      { name },
      async (prepare) => {
        const id = crypto.randomUUID(),
          result = {
            id,
            name,
            status: "active" as const,
            revision: 1,
            member_ids: [],
            member_preview: [],
          };
        await prepare(result, "group", id);
        await repo.createGroup(this.p, id, name);
        return result;
      },
    );
  }
  async updateGroup(
    id: string,
    revision: number,
    input: z.infer<typeof groupUpdateSchema>,
  ) {
    requireManager(this.p);
    resource(this.p, "groups", id);
    const checks = input.preview_token ? await new GroupChangeService(this.env, this.p).guard(id, revision, input) : undefined;
    return groupCatalogStore(this.env, this.p).changeGroup(this.p, id, revision, input, checks);
  }
  async deleteGroup(
    id: string,
    revision: number,
    input: z.infer<typeof groupDeleteSchema>,
  ) {
    requireManager(this.p);
    resource(this.p, "groups", id);
    let checks;
    try {
      checks = await new GroupChangeService(this.env, this.p).guard(
        id,
        revision,
        input,
      );
    } catch (error) {
      // Snapshot performs current authorization checks before reporting absence.
      // A repeated DELETE after a lost response remains successful.
      if (error instanceof AppError && error.code === "not_found") return;
      throw error;
    }
    await groupCatalogStore(this.env, this.p).removeGroup(this.p, id, revision, checks);
  }
  setGroupMembers(id: string, revision: number, memberIds: string[]) {
    requireManager(this.p);
    resource(this.p, "groups", id);
    return groupCatalogStore(this.env, this.p).replaceGroupMembers(this.p, id, revision, memberIds);
  }
  keys(cursor:string){return new CredentialService(this.env,this.p).keys(cursor);}
  createKey(input:KeyInput,requestKey?:string){return new CredentialService(this.env,this.p).createKey(input,requestKey);}
  invitations(cursor:string){return new InvitationService(this.env,this.p).invitations(cursor);}
  invitation(email:string|undefined,origin:string,key?:string){return new InvitationService(this.env,this.p).invitation(email,origin,key);}
  revealInvitation(id:string){return new InvitationService(this.env,this.p).revealInvitation(id);}
  revokeInvitation(id:string){return new InvitationService(this.env,this.p).revokeInvitation(id);}
  revokeKey(id:string){return new CredentialService(this.env,this.p).revokeKey(id);}
}
