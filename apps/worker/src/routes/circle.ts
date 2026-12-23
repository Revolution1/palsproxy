import {requireManager} from "../services/principal.ts";
import {egressLogSchema,egressCommandSchema,egressListSchema,egressResultSchema} from "@palsproxy/contracts";
import {call as egressCall} from "../egress/client.ts";
import {CredentialService} from "../services/credentials.ts";
import {SiteService} from "../services/site.ts";
import {MemberService} from "../services/members.ts";
import {InvitationService} from "../services/invitations.ts";
import { DatabaseBudgetService } from "../services/database-budget.ts";
import {StorageRetentionService} from "../services/storage-retention.ts";
import {storageRetentionInputSchema} from "@palsproxy/contracts";
import {OperationsService} from '../services/operations.ts';
import {operationActionSchema} from '@palsproxy/contracts';
import { SourceGovernanceService } from "../services/source-governance.ts";
import { sourceGovernanceInputSchema } from "@palsproxy/contracts";
import { UsagePolicyService } from "../services/usage-policy.ts";
import { usagePolicyInputSchema } from "@palsproxy/contracts";
import {NoticesService} from "../services/notices.ts";
import {noticeInputSchema} from "@palsproxy/contracts";
import {AccessPolicyService} from "../services/access-policy.ts";
import {accessPolicyInputSchema} from "@palsproxy/contracts";
import {AdminAuditService} from '../services/admin-audit.ts';
import { AdminOverviewService } from "../services/admin-overview.ts";
import { ActivityService } from "../services/activity.ts";
import { GroupChangeService } from "../services/group-change.ts";
import { body, revision, id, cursor } from "./input.ts";
import { businessPrincipal } from "./business.ts";
import { appOrigin } from "../auth/config.ts";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  z,
  profileUpdateSchema,
  memberListFiltersSchema,
  managedMemberListFiltersSchema,
  validationIssues,
  memberUpdateSchema,
  siteInputSchema,
  groupInputSchema,
  groupUpdateSchema,
  groupDeleteSchema,
  groupChangeProposalSchema,
  groupMembersInputSchema,
  keyCreateSchema,
  invitationCreateSchema,
  invitationFiltersSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { CircleService } from "../services/circle.ts";
import { AppError } from "../services/errors.ts";
export const circleRoutes = new Hono<AppEnv>();
type C = Context<AppEnv>;
const service = async (c: C, access?: "authenticated") =>
  new CircleService(c.env, await businessPrincipal(c, access));
const memberService=async(c:C,access?:"authenticated")=>new MemberService(c.env,await businessPrincipal(c,access));
// Scoped middleware must not intercept /auth or /setup routes mounted later.
for (const path of [
  "/invitations",
  "/invitations/*",
  "/activity",
  "/members",
  "/admin/*",
  "/groups",
  "/groups/*",
  "/api-keys",
  "/api-keys/*",
])
  circleRoutes.use(
    path,
    bodyLimit({
      maxSize: 16384,
      onError: () => {
        throw new AppError("request_too_large", 413, "请求超过 16 KB。");
      },
    }),
  );
circleRoutes.get("/members/:id", async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(await (await service(c, "authenticated")).publicMember(id(c)));
});
circleRoutes.get("/members", async (c) => {
  const s = await service(c, "authenticated");
  const { cursor: _cursor, ...filters } = c.req.query();
  const parsed = memberListFiltersSchema.safeParse(filters);
  if (!parsed.success)
    throw new AppError(
      "invalid_input",
      400,
      "成员筛选无效。",
      false,
      validationIssues(parsed.error.issues),
    );
  return c.json(await s.members(cursor(c), false, parsed.data));
});
circleRoutes.use("/me", bodyLimit({ maxSize: 4096, onError: () => { throw new AppError("request_too_large", 413, "资料请求过大。"); } }));
circleRoutes.patch("/me", async (c) => {
  const s = await memberService(c, "authenticated");
  const input = await body(c, profileUpdateSchema);
  await s.profile(input.display_name, input.bio);
  return c.json({ ok: true });
});
circleRoutes.get("/admin/overview", async c => {
  const p = await businessPrincipal(c, "authenticated");
  c.header("Cache-Control", "private, no-store");
  return c.json(await new AdminOverviewService(c.env, p).read());
});
circleRoutes.get("/admin/members", async (c) => {
  c.header("Cache-Control","private, no-store");
  const s = await memberService(c, "authenticated");
  const { cursor: _cursor, ...filters } = c.req.query();
  const parsed = managedMemberListFiltersSchema.safeParse(filters);
  if (!parsed.success) throw new AppError("invalid_input", 400, "成员筛选无效。", false, validationIssues(parsed.error.issues));
  return c.json(await s.members(cursor(c), parsed.data));
});
circleRoutes.get("/admin/members/:id",async c=>{const s=await memberService(c,"authenticated");c.header("Cache-Control","private, no-store");return c.json(await s.managedMember(id(c)));});
circleRoutes.patch("/admin/members/:id", async (c) => {
  const s = await memberService(c, "authenticated");
  await s.updateMember(id(c), revision(c), await body(c, memberUpdateSchema));
  return c.json({ ok: true });
});
circleRoutes.get("/admin/refresh-egresses", async c=>{
  requireManager(await businessPrincipal(c,"authenticated"));
  return c.json(egressListSchema.parse(c.env.REFRESH_EGRESS ? await egressCall(c.env,"list") : {items:[]}));
});
circleRoutes.get("/admin/refresh-egresses/:id/logs", async c=>{
  requireManager(await businessPrincipal(c,"authenticated"));
  const cursor = c.req.query("cursor");
  if (cursor !== undefined && !egressLogSchema.shape.next_cursor.safeParse(cursor).success)
    throw new AppError("invalid_input", 400, "游标无效。");
  c.header("Cache-Control","private, no-store");
  return c.json(egressLogSchema.parse(await egressCall(c.env,"logs",{id:id(c),cursor})));
});
circleRoutes.post("/admin/refresh-egresses", async c=>{
  const actor=await businessPrincipal(c,"authenticated");
  requireManager(actor);
  const input=await body(c,egressCommandSchema);
  c.header("Cache-Control","private, no-store");
  const result=await egressCall<{error?:string}>(c.env,"manage",{
    input, actor_id:actor.id, request_id:actor.request_id,
  });
  if(result.error)throw new AppError("egress_invalid_server",400,"服务器不存在、重名或已达到上限。");
  return c.json(egressResultSchema.parse(result));
});
circleRoutes.get("/admin/site", async (c) =>
  c.json(await new SiteService(c.env,await businessPrincipal(c,"authenticated")).site()),
);
circleRoutes.patch("/admin/site", async (c) => {
  const s = new SiteService(c.env,await businessPrincipal(c,"authenticated"));
  await s.updateSite(revision(c), await body(c, siteInputSchema));
  return c.json({ ok: true });
});
circleRoutes.get("/groups", async (c) =>
  c.json(await (await service(c, "authenticated")).groups(cursor(c))),
);
circleRoutes.post("/groups", async (c) => {
  const s = await service(c, "authenticated");
  return c.json(
    await s.createGroup(
      (await body(c, groupInputSchema)).name,
      c.req.header("Idempotency-Key"),
    ),
    201,
  );
});
circleRoutes.post("/groups/:id/preview", async (c) => {
  const p = await businessPrincipal(c, "authenticated");
  return c.json(await new GroupChangeService(c.env, p).preview(id(c), revision(c), await body(c, groupChangeProposalSchema), cursor(c)));
});
circleRoutes.patch("/groups/:id", async (c) => {
  const s = await service(c, "authenticated");
  await s.updateGroup(id(c), revision(c), await body(c, groupUpdateSchema));
  return c.json({ ok: true });
});
circleRoutes.delete("/groups/:id", async (c) => {
  const s = await service(c, "authenticated");
  await s.deleteGroup(id(c), revision(c), await body(c, groupDeleteSchema));
  return c.json({ ok: true });
});
circleRoutes.put("/groups/:id/members", async (c) => {
  const s = await service(c, "authenticated");
  await s.setGroupMembers(
    id(c),
    revision(c),
    (await body(c, groupMembersInputSchema)).member_ids,
  );
  return c.json({ ok: true });
});
circleRoutes.get("/api-keys", async (c) =>
  c.json(await new CredentialService(c.env,await businessPrincipal(c)).keys(cursor(c))),
);
circleRoutes.post("/api-keys", async (c) => {
  const s = new CredentialService(c.env,await businessPrincipal(c));
  return c.json(
    await s.createKey(
      await body(c, keyCreateSchema),
      c.req.header("Idempotency-Key"),
    ),
    201,
  );
});
circleRoutes.delete("/api-keys/:id", async (c) => {
  await new CredentialService(c.env, await businessPrincipal(c)).deleteKey(id(c));
  return c.json({ ok: true });
});
circleRoutes.post("/api-keys/:id/revoke", async (c) => {
  const s = new CredentialService(c.env,await businessPrincipal(c));
  await body(c, z.object({}).strict());
  await s.revokeKey(id(c));
  return c.json({ ok: true });
});

const invites=async(c:C,access?:"authenticated")=>new InvitationService(c.env,await businessPrincipal(c,access));
circleRoutes.get("/invitations", async (c) => {
  const { cursor: _cursor, ...filters } = c.req.query();
  const parsed = invitationFiltersSchema.safeParse(filters);
  if (!parsed.success) throw new AppError("invalid_input", 400, "邀请筛选无效。");
  return c.json(await (await invites(c, "authenticated")).invitations(cursor(c), parsed.data));
});
circleRoutes.post("/invitations", async (c) => {
  const s = await invites(c, "authenticated");
  return c.json(
    await s.invitation(
      (await body(c, invitationCreateSchema)).email,
      appOrigin(c.env, c.req.url),
      c.req.header("Idempotency-Key"),
    ),
    201,
  );
});
circleRoutes.post("/invitations/:id/reveal", async (c) => {
  const s = await invites(c, "authenticated");
  await body(c, z.object({}).strict());
  c.header("Cache-Control", "private, no-store");
  return c.json(await s.revealInvitation(id(c)));
});
circleRoutes.post("/invitations/:id/revoke", async (c) => {
  const s = await invites(c, "authenticated");
  await body(c, z.object({}).strict());
  await s.revokeInvitation(id(c));
  return c.json({ ok: true });
});
circleRoutes.get("/activity", async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(await new ActivityService(c.env, await businessPrincipal(c, "authenticated")).list(c.req.query()));
});

circleRoutes.get('/admin/audit',async c=>{const p=await businessPrincipal(c,"authenticated");c.header('Cache-Control','private, no-store');return c.json(await new AdminAuditService(c.env,p).list(c.req.query()));});

circleRoutes.get("/admin/access",async c=>{c.header("Cache-Control","private, no-store");return c.json(await new AccessPolicyService(c.env,await businessPrincipal(c,"authenticated")).read());});
circleRoutes.patch("/admin/access",async c=>{const service=new AccessPolicyService(c.env,await businessPrincipal(c,"authenticated"));return c.json(await service.update(revision(c),await body(c,accessPolicyInputSchema)));});

circleRoutes.get("/me/access",async c=>{c.header("Cache-Control","private, no-store");return c.json(await new InvitationService(c.env, await businessPrincipal(c, "authenticated")).personalAccess());});

circleRoutes.get('/notices',async c=>{c.header('Cache-Control','private, no-store');return c.json(await new NoticesService(c.env,await businessPrincipal(c,"authenticated")).list(cursor(c),false));});
circleRoutes.get('/admin/notices',async c=>{c.header('Cache-Control','private, no-store');return c.json(await new NoticesService(c.env,await businessPrincipal(c,"authenticated")).list(cursor(c),true));});
circleRoutes.post('/admin/notices',async c=>c.json(await new NoticesService(c.env,await businessPrincipal(c,"authenticated")).create(await body(c,noticeInputSchema),c.req.header('Idempotency-Key')),201));
circleRoutes.patch('/admin/notices/:id',async c=>c.json(await new NoticesService(c.env,await businessPrincipal(c,"authenticated")).edit(id(c),revision(c),await body(c,noticeInputSchema))));
for(const action of ['publish','withdraw'])circleRoutes.post('/admin/notices/:id/'+action,async c=>{const service=new NoticesService(c.env,await businessPrincipal(c,"authenticated"));await body(c,z.object({}).strict());return c.json(await service.transition(id(c),revision(c),action==='publish'));});

circleRoutes.get("/admin/limits",async c=>c.json(await new UsagePolicyService(c.env,await businessPrincipal(c,"authenticated")).read()));
circleRoutes.patch("/admin/limits",async c=>{const service=new UsagePolicyService(c.env,await businessPrincipal(c,"authenticated"));return c.json(await service.update(revision(c),await body(c,usagePolicyInputSchema)));});

circleRoutes.get("/admin/resources",async c=>c.json(await new SourceGovernanceService(c.env,await businessPrincipal(c,"authenticated")).list(c.req.query())));
circleRoutes.post("/admin/resources/:id/governance",async c=>{const service=new SourceGovernanceService(c.env,await businessPrincipal(c,"authenticated"));return c.json(await service.update(id(c),revision(c),await body(c,sourceGovernanceInputSchema)));});

circleRoutes.get('/admin/operations',async c=>{c.header('Cache-Control','private, no-store');return c.json(await new OperationsService(c.env,await businessPrincipal(c,"authenticated")).list(c.req.query()));});
circleRoutes.post('/admin/operations/:kind/:id',async c=>c.json(await new OperationsService(c.env,await businessPrincipal(c,"authenticated")).act(c.req.param('kind'),id(c),await body(c,operationActionSchema),c.req.header('Idempotency-Key'))));

circleRoutes.get('/admin/storage-retention',async c=>{c.header('Cache-Control','private, no-store');return c.json(await new StorageRetentionService(c.env,await businessPrincipal(c,"authenticated")).read())});
circleRoutes.patch('/admin/storage-retention',async c=>c.json(await new StorageRetentionService(c.env,await businessPrincipal(c,"authenticated")).update(revision(c),await body(c,storageRetentionInputSchema))));

circleRoutes.get("/admin/database-budget",async c=>c.json(await new DatabaseBudgetService(c.env).read(await businessPrincipal(c,"authenticated"))));
