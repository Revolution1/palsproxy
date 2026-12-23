import {databaseBudgetSchema} from "./database-budget.ts";
import {storageRetentionInputSchema,storageRetentionSchema} from "./storage-retention.ts";
import {operationsSchema,operationActionSchema} from './operations.ts';
import {sourceGovernanceInputSchema,managedSourceListSchema} from "./source-governance.ts";
import {usagePolicyInputSchema,usagePolicySchema} from "./usage-policy.ts";
import {noticeInputSchema,noticeSchema,noticeListSchema,publishedNoticeListSchema} from "./notices.ts";
import {accessPolicyInputSchema,accessPolicySchema,personalAccessSchema} from "./access-policy.ts";
import {adminAuditSchema} from './admin-audit.ts';
import {adminOverviewSchema} from "./admin-overview.ts";
import { invitationResponseSchema } from "./auth.ts";
import { activityIdSchema, activityResultSchema, activityTargetSchema } from "./activity.ts";
import { groupChangePreviewSchema } from "./group-change.ts";
import { z } from "zod";
import {
  memberBioSchema,
  avatarUrlSchema,
} from "./public-profile.ts";
const id = z.uuid();
const name = z.string().trim().min(1).max(80);
const revision = z.number().int().positive();
export const roleSchema = z.enum(["owner", "admin", "member"]);
export const memberStatusSchema = z.enum([
  "active",
  "suspended",
  "pending_verification",
]);
export const memberListFiltersSchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    group_id: id.optional(),
  })
  .strict();
export const managedMemberListFiltersSchema = memberListFiltersSchema.extend({role: roleSchema.optional(), status: memberStatusSchema.optional()});
export type ManagedMemberListFilters = z.infer<typeof managedMemberListFiltersSchema>;
export type MemberListFilters = z.infer<typeof memberListFiltersSchema>;
export const publicMemberSchema = z
  .object({
    id,
    display_name: name,
    bio: memberBioSchema.default(""),
    avatar_url: avatarUrlSchema,
    role: roleSchema,
    visible_share_count: z
      .number()
      .int()
      .nonnegative()
      .nullable()
      .default(null),
    groups: z.array(z.object({ id, name }).strict()).default([]),
  })
  .strict();
export const membersResponseSchema = z
  .object({
    items: z.array(publicMemberSchema),
    next_cursor: z.string().nullable(),
  })
  .strict();
export const managedMemberSchema = publicMemberSchema
  .omit({ groups: true, visible_share_count: true, avatar_url: true })
  .extend({
    email: z.string(),
    created_at: z.string(),
    status: memberStatusSchema,
    revision,
  });
export const managedMemberDetailSchema = managedMemberSchema.extend({active_sessions:z.number().int().nonnegative(),active_keys:z.number().int().nonnegative(),last_active_owner:z.boolean()});
export const managedMembersResponseSchema = z
  .object({
    items: z.array(managedMemberSchema),
    next_cursor: z.string().nullable(),
  })
  .strict();
export const memberUpdateSchema = z
  .object({ role: roleSchema, status: z.enum(["active", "suspended"]) })
  .strict();
export const profileUpdateSchema = z
  .object({
    display_name: name,
    bio: memberBioSchema.optional(),
  })
  .strict();
export const groupInputSchema = z.object({ name }).strict();
export const groupMembersInputSchema = z
  .object({
    member_ids: z
      .array(id)
      .max(100)
      .refine((a) => new Set(a).size === a.length),
  })
  .strict();
export const groupUpdateSchema = groupInputSchema
  .extend({
    status: z.enum(["active", "archived"]),
    member_ids: groupMembersInputSchema.shape.member_ids.optional(),
    preview_token: z.string().min(32).max(128).optional(),
  })
  .strict()
  .refine(
    (input) => input.member_ids === undefined || input.status === "active",
    {
      path: ["member_ids"],
      message: "Archived groups cannot change membership",
    },
  );
export const groupDeleteSchema = z
  .object({
    action: z.literal("delete"),
    preview_token: z.string().min(32).max(128),
  })
  .strict();
export const groupChangeProposalSchema = z.union([
  groupUpdateSchema,
  groupDeleteSchema.extend({
    preview_token: groupDeleteSchema.shape.preview_token.optional(),
  }),
]);
export const groupSchema = z
  .object({
    id,
    name,
    status: z.enum(["active", "archived"]),
    revision,
    member_ids: z.array(id),
    member_preview: z
      .array(
        publicMemberSchema.pick({
          id: true,
          display_name: true,
          avatar_url: true,
        }),
      )
      .max(3)
      .default([]),
  })
  .strict();
export const groupsResponseSchema = z
  .object({ items: z.array(groupSchema), next_cursor: z.string().nullable() })
  .strict();
const sitePreferences = {
  description: z.string().trim().max(500),
  help_url: z.union([z.literal(""), z.url().max(2048).refine(value => new URL(value).protocol === "https:")]),
  default_language: z.enum(["zh-CN", "en"]),
  timezone: z.string().max(100).refine(value => {try {new Intl.DateTimeFormat("en", {timeZone: value});return true;} catch {return false;}}),
};
export const maxRefreshEgresses = 16;
export const egressCommandSchema = z.discriminatedUnion("action", [
  z.object({action:z.literal("add"),name:z.string().trim().min(1).max(64)}).strict(),
  z.object({action:z.enum(["rotate","disable","enable","remove","promote"]),id:z.uuid()}).strict(),
]);
export const egressListSchema = z.object({items:z.array(z.object({
  id:z.uuid(),name:z.string(),enabled:z.boolean(),online:z.boolean(),paired:z.boolean(),
  connected_at:z.number().int().nullable(),
  last_success_at:z.number().nullable(),
  last_attempt:z.object({
    at:z.number().int(), elapsed_ms:z.number().int().nonnegative(), error:z.string().nullable()
  }).strict().nullable()
}).strict())}).strict();
export const egressLogSchema = z.object({
  items: z.array(z.object({
    seq: z.number().int().positive(),
    at: z.number().int(),
    event: z.enum(["paired", "connected", "disconnected", "failover", "fetch"]),
    previous: z.string().max(64).nullable(),
    elapsed_ms: z.number().int().nonnegative().nullable(),
    error: z.string().nullable(),
  }).strict()).max(50),
  next_cursor: z.string().regex(/^[1-9][0-9]{0,14}$/).nullable(),
}).strict();
export const egressResultSchema = z.object({
  ok:z.literal(true),pairing:z.object({id:z.uuid(),code:z.string().regex(/^px_[A-Za-z0-9_-]{64}$/),expires_at:z.number()}).strict().optional()
}).strict();
export const siteSchema = z.object({site_name: name, revision, ...sitePreferences}).strict();
export const siteInputSchema = z.object({site_name: name, description: sitePreferences.description.optional(), help_url: sitePreferences.help_url.optional(), default_language: sitePreferences.default_language.optional(), timezone: sitePreferences.timezone.optional()}).strict();



export const keyCreateSchema = z
  .object({
    name,
    expires_in_days: z.number().int().min(1).max(365).nullable(),
  })
  .strict();
export const keySchema = z
  .object({
    last_used_at: z.number().nullable().default(null),
    id,
    name,
    created_at: z.number(),
    expires_at: z.number().nullable(),
    revoked_at: z.number().nullable(),
  })
  .strict();
export const keysResponseSchema = z
  .object({ items: z.array(keySchema), next_cursor: z.string().nullable() })
  .strict();
export const keyCreatedSchema = z
  .object({ key: keySchema, token: z.string() })
  .strict();
export const invitationFiltersSchema = z.object({
  q: z.string().trim().max(254).optional(),
  status: z.enum(["active", "expired", "consumed", "revoked"]).optional(),
}).strict();
export type InvitationFilters = z.infer<typeof invitationFiltersSchema>;
export const invitationListSchema = z
  .object({
    items: z.array(
      z
        .object({
          id,
          email: z.string().nullable(),
          created_by: id,
          creator_name: z.string(),
          created_at: z.number(),
          expires_at: z.number(),
          consumed_at: z.number().nullable(),
          revoked_at: z.number().nullable(),
        })
        .strict(),
    ),
    next_cursor: z.string().nullable(),
  })
  .strict();
export const activitySchema = z
  .object({
    items: z.array(
      z
        .object({
          id: activityIdSchema,
          result: activityResultSchema.default("recorded"),
          error_code: z.string().nullable().default(null),
          target: activityTargetSchema.nullable().default(null),
          action: z.string(),
          resource_id: z.string(),
          created_at: z.iso.datetime(),
        })
        .strict(),
    ),
    next_cursor: z.string().nullable(),
  })
  .strict();
export const circleOperations = [
 {id:'listNotices',method:'GET',path:'/api/v1/notices',authentication:'session_or_key'},
 {id:'listManagedNotices',method:'GET',path:'/api/v1/admin/notices',authentication:'session_or_key'},
 {id:'createNotice',method:'POST',path:'/api/v1/admin/notices',authentication:'session_or_key'},
 {id:'updateNotice',method:'PATCH',path:'/api/v1/admin/notices/{id}',authentication:'session_or_key'},
 {id:'publishNotice',method:'POST',path:'/api/v1/admin/notices/{id}/publish',authentication:'session_or_key'},
 {id:'withdrawNotice',method:'POST',path:'/api/v1/admin/notices/{id}/withdraw',authentication:'session_or_key'},

 {id:"listOperations",method:"GET",path:"/api/v1/admin/operations",authentication:"session_or_key"},
 {id:"controlOperation",method:"POST",path:"/api/v1/admin/operations/{kind}/{id}",authentication:"session_or_key"},
 {id:"getManagedMember",method:"GET",path:"/api/v1/admin/members/{id}",authentication:"session_or_key"},
 {id:"getManagedSources",method:"GET",path:"/api/v1/admin/resources",authentication:"session_or_key"},
 {id:"updateSourceGovernance",method:"POST",path:"/api/v1/admin/resources/{id}/governance",authentication:"session_or_key"},
 {id:"getDatabaseBudget",method:"GET",path:"/api/v1/admin/database-budget",authentication:"session_or_key"},
 {id:"getStorageRetention",method:"GET",path:"/api/v1/admin/storage-retention",authentication:"session_or_key"},
 {id:"updateStorageRetention",method:"PATCH",path:"/api/v1/admin/storage-retention",authentication:"session_or_key"},
 {id:"getUsagePolicy",method:"GET",path:"/api/v1/admin/limits",authentication:"session_or_key"},
 {id:"updateUsagePolicy",method:"PATCH",path:"/api/v1/admin/limits",authentication:"session_or_key"},
 {id:"getAccessPolicy",method:"GET",path:"/api/v1/admin/access",authentication:"session_or_key"},
 {id:"updateAccessPolicy",method:"PATCH",path:"/api/v1/admin/access",authentication:"session_or_key"},
 {id:"getPersonalAccess",method:"GET",path:"/api/v1/me/access",authentication:"session_or_key"},
 {id:"listAdminAudit",method:"GET",path:"/api/v1/admin/audit",authentication:"session_or_key"},
 {id:"getAdminOverview",method:"GET",path:"/api/v1/admin/overview",authentication:"session_or_key"},
  {id:"revealInvitation",method:"POST",path:"/api/v1/invitations/{id}/reveal",authentication:"session"},
  { id: "getPublicMember", method: "GET", path: "/api/v1/members/{id}", authentication: "session_or_key" },
  {
    id: "listInvitations",
    method: "GET",
    path: "/api/v1/invitations",
    authentication: "session_or_key",
  },
  {
    id: "revokeInvitation",
    method: "POST",
    path: "/api/v1/invitations/{id}/revoke",
    authentication: "session_or_key",
  },
  {
    id: "listActivity",
    method: "GET",
    path: "/api/v1/activity",
    authentication: "session_or_key",
  },
  {
    id: "listMembers",
    method: "GET",
    path: "/api/v1/members",
    authentication: "session_or_key",
  },
  {
    id: "updateMyProfile",
    method: "PATCH",
    path: "/api/v1/me",
    authentication: "session_or_key",
  },
  {
    id: "listManagedMembers",
    method: "GET",
    path: "/api/v1/admin/members",
    authentication: "session_or_key",
  },
  {
    id: "updateMember",
    method: "PATCH",
    path: "/api/v1/admin/members/{id}",
    authentication: "session_or_key",
  },
  {
    id:"listRefreshEgresses", method:"GET",path:"/api/v1/admin/refresh-egresses",authentication:"session_or_key",
  },
  {
    id:"listRefreshEgressLogs", method:"GET",path:"/api/v1/admin/refresh-egresses/{id}/logs",authentication:"session_or_key",
  },
  {
    id:"manageRefreshEgresses", method:"POST",path:"/api/v1/admin/refresh-egresses",authentication:"session_or_key",
  },
  {
    id: "getSiteSettings",
    method: "GET",
    path: "/api/v1/admin/site",
    authentication: "session_or_key",
  },
  {
    id: "updateSiteSettings",
    method: "PATCH",
    path: "/api/v1/admin/site",
    authentication: "session_or_key",
  },
  {
    id: "listGroups",
    method: "GET",
    path: "/api/v1/groups",
    authentication: "session_or_key",
  },
  {
    id: "createGroup",
    method: "POST",
    path: "/api/v1/groups",
    authentication: "session_or_key",
  },
  {
    id: "previewGroupChange",
    method: "POST",
    path: "/api/v1/groups/{id}/preview",
    authentication: "session_or_key",
  },
  {
    id: "updateGroup",
    method: "PATCH",
    path: "/api/v1/groups/{id}",
    authentication: "session_or_key",
  },
  {
    id: "deleteGroup",
    method: "DELETE",
    path: "/api/v1/groups/{id}",
    authentication: "session_or_key",
  },
  {
    id: "setGroupMembers",
    method: "PUT",
    path: "/api/v1/groups/{id}/members",
    authentication: "session_or_key",
  },
  {
    id: "listApiKeys",
    method: "GET",
    path: "/api/v1/api-keys",
    authentication: "session",
  },
  {
    id: "createApiKey",
    method: "POST",
    path: "/api/v1/api-keys",
    authentication: "session",
  },
  {
    id: "deleteApiKey",
    method: "DELETE",
    path: "/api/v1/api-keys/{id}",
    authentication: "session",
  },
  {
    id: "revokeApiKey",
    method: "POST",
    path: "/api/v1/api-keys/{id}/revoke",
    authentication: "session",
  },
] as const;
export const circleRequestSchemas = {
 createNotice:noticeInputSchema,updateNotice:noticeInputSchema,publishNotice:z.object({}).strict(),withdrawNotice:z.object({}).strict(),
 controlOperation:operationActionSchema,
 updateSourceGovernance:sourceGovernanceInputSchema,
 updateUsagePolicy:usagePolicyInputSchema,
 updateStorageRetention:storageRetentionInputSchema,
 updateAccessPolicy:accessPolicyInputSchema,
  updateMyProfile: profileUpdateSchema,
  updateMember: memberUpdateSchema,
  manageRefreshEgresses: egressCommandSchema,
  updateSiteSettings: siteInputSchema,
  createGroup: groupInputSchema,
  previewGroupChange: groupChangeProposalSchema,
  deleteGroup: groupDeleteSchema,
  updateGroup: groupUpdateSchema,
  setGroupMembers: groupMembersInputSchema,
  createApiKey: keyCreateSchema,
};
export const circleResponseSchemas = {
 Notice:noticeSchema,Notices:noticeListSchema,PublishedNotices:publishedNoticeListSchema,
 Operations:operationsSchema,
 ManagedSources:managedSourceListSchema,
 UsagePolicy:usagePolicySchema,
 DatabaseBudget:databaseBudgetSchema,
 StorageRetention:storageRetentionSchema,
 AccessPolicy:accessPolicySchema,
 PersonalAccess:personalAccessSchema,
  Invitations: invitationListSchema,
  AdminAudit: adminAuditSchema,
  AdminOverview: adminOverviewSchema,
  RecoveredInvitation: invitationResponseSchema,
  Activity: activitySchema,
  Members: membersResponseSchema,
  PublicMember: publicMemberSchema,
  ManagedMembers: managedMembersResponseSchema,
  ManagedMemberDetail:managedMemberDetailSchema,
  GroupChangePreview: groupChangePreviewSchema,
  Groups: groupsResponseSchema,
  Group: groupSchema,
  RefreshEgresses: egressListSchema,
  RefreshEgressLogs: egressLogSchema,
  RefreshEgressResult: egressResultSchema,
  Site: siteSchema,
  ApiKeys: keysResponseSchema,
  ApiKeyCreated: keyCreatedSchema,
};
export const circleResponseNames: Record<string, string> = {
 listNotices:"PublishedNotices",listManagedNotices:"Notices",createNotice:"Notice",updateNotice:"Ok",publishNotice:"Ok",withdrawNotice:"Ok",
  listInvitations: "Invitations",
  listAdminAudit: "AdminAudit",
  listOperations:"Operations",controlOperation:"Ok",
  getManagedSources:"ManagedSources",
  updateSourceGovernance:"Ok",
  getUsagePolicy:"UsagePolicy",
  getDatabaseBudget:"DatabaseBudget",
  getStorageRetention:"StorageRetention",
  updateStorageRetention:"Ok",
  updateUsagePolicy:"Ok",
  getAccessPolicy:"AccessPolicy",
 getPersonalAccess:"PersonalAccess",
 updateAccessPolicy:"Ok",
 getAdminOverview: "AdminOverview",
  revealInvitation: "RecoveredInvitation",
  revokeInvitation: "Ok",
  listActivity: "Activity",
  listMembers: "Members",
  getPublicMember: "PublicMember",
  updateMyProfile: "Ok",
  listManagedMembers: "ManagedMembers",
  getManagedMember:"ManagedMemberDetail",
  updateMember: "Ok",
  getSiteSettings: "Site",
  listRefreshEgressLogs:"RefreshEgressLogs",
  listRefreshEgresses:"RefreshEgresses",manageRefreshEgresses:"RefreshEgressResult",
  updateSiteSettings: "Ok",
  listGroups: "Groups",
  createGroup: "Group",
  previewGroupChange: "GroupChangePreview",
  updateGroup: "Ok",
  deleteGroup: "Ok",
  setGroupMembers: "Ok",
  listApiKeys: "ApiKeys",
  createApiKey: "ApiKeyCreated",
  deleteApiKey: "Ok",
  revokeApiKey: "Ok",
};


export type KeyInput = z.infer<typeof keyCreateSchema>;
