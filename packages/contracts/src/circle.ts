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
  avatarHashSchema,
  avatarPngSchema,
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
    avatar_hash: avatarHashSchema,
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
  .omit({ groups: true, visible_share_count: true, avatar_hash: true })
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
    avatar_png: avatarPngSchema,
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
          avatar_hash: true,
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
export const siteSchema = z.object({site_name: name, revision, ...sitePreferences}).strict();
export const siteInputSchema = z.object({site_name: name, description: sitePreferences.description.optional(), help_url: sitePreferences.help_url.optional(), default_language: sitePreferences.default_language.optional(), timezone: sitePreferences.timezone.optional()}).strict();
export const keyScopeSchema = z.enum([
 "notices:read",
  "recipes:read",
  "recipes:write",
  "members:read",
  "groups:read",
  "groups:manage",
  "members:manage",
  "site:manage",
  "invitations:manage",
  "invitations:read",
  "invitations:write",
  "activity:read",
  "profile:write",
  "sources:read",
  "sources:write",
  "sources:share",
  "sources:policy",
  "sharing:usage:read",
  "subscriptions:read",
  "subscriptions:write",
  "subscriptions:links",
  "machines:read",
  "machines:write",
  "machines:enroll",
  "dns:read",
  "dns:write",
]);
const resourceSelection = z
  .object({ existing_ids: z.array(id).max(100), allow_create: z.boolean() })
  .strict();
export const keyPolicySchema = z
  .object({
    dns_connections: resourceSelection.optional(),
    recipes: resourceSelection.optional(),
    groups: resourceSelection,
    machines: z
      .object({
        existing_ids: z.array(id).max(100),
        allow_create: z.boolean().optional(),
      })
      .strict()
      .optional(),
    subscriptions: resourceSelection.default({
      existing_ids: [],
      allow_create: false,
    }),
    sources: resourceSelection.default({
      existing_ids: [],
      allow_create: false,
    }),
    members: z.object({ existing_ids: z.array(id).max(100) }).strict(),
  })
  .strict();
export const keyCreateSchema = z
  .object({
    name,
    scopes: z
      .array(keyScopeSchema)
      .min(1)
      .max(keyScopeSchema.options.length)
      .refine((a) => new Set(a).size === a.length),
    resource_policy: keyPolicySchema,
    expires_in_days: z.number().int().min(1).max(365),
  })
  .strict();
export const keySchema = z
  .object({
    last_used_at: z.number().nullable().default(null),
    id,
    name,
    scopes: z.array(keyScopeSchema),
    resource_policy: keyPolicySchema,
    created_at: z.number(),
    expires_at: z.number(),
    revoked_at: z.number().nullable(),
  })
  .strict();
export const keysResponseSchema = z
  .object({ items: z.array(keySchema), next_cursor: z.string().nullable() })
  .strict();
export const keyCreatedSchema = z
  .object({ key: keySchema, token: z.string() })
  .strict();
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
    id: "getMemberAvatar",
    method: "GET",
    path: "/api/v1/members/{id}/avatar/{hash}",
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
  updateSiteSettings: "Ok",
  listGroups: "Groups",
  createGroup: "Group",
  previewGroupChange: "GroupChangePreview",
  updateGroup: "Ok",
  deleteGroup: "Ok",
  setGroupMembers: "Ok",
  listApiKeys: "ApiKeys",
  createApiKey: "ApiKeyCreated",
  revokeApiKey: "Ok",
};
export type KeyScope = z.infer<typeof keyScopeSchema>;
export type KeyPolicy = z.infer<typeof keyPolicySchema>;
export type KeyInput = z.infer<typeof keyCreateSchema>;
export const circleOperationScopes: Record<string, KeyScope> = {
  createInvitation: "invitations:write",
  listInvitations: "invitations:read",
  revokeInvitation: "invitations:write",
  listActivity: "activity:read",
  updateMyProfile: "profile:write",
  listMembers: "members:read",
  listAdminAudit: "site:manage",
  listNotices:"notices:read",listManagedNotices:"site:manage",createNotice:"site:manage",updateNotice:"site:manage",publishNotice:"site:manage",withdrawNotice:"site:manage",
  listOperations:"site:manage",controlOperation:"site:manage",
  getManagedSources:"site:manage",
  updateSourceGovernance:"site:manage",
  getUsagePolicy:"site:manage",
  getDatabaseBudget:"site:manage",
  getStorageRetention:"site:manage",
  updateStorageRetention:"site:manage",
  updateUsagePolicy:"site:manage",
  getAccessPolicy:"site:manage",
 updateAccessPolicy:"site:manage",
 getPersonalAccess:"members:read",
 getAdminOverview: "site:manage",
  getPublicMember: "members:read",
  getMemberAvatar: "members:read",
  listManagedMembers: "members:manage",
  getManagedMember:"members:manage",
  updateMember: "members:manage",
  getSiteSettings: "site:manage",
  updateSiteSettings: "site:manage",
  listGroups: "groups:read",
  createGroup: "groups:manage",
  previewGroupChange: "groups:manage",
  updateGroup: "groups:manage",
  deleteGroup: "groups:manage",
  setGroupMembers: "groups:manage",
};
