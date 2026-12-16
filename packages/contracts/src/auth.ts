import { z } from "zod";
import { memberBioSchema, avatarUrlSchema } from "./public-profile.ts";
export const emailSchema = z
  .string()
  .trim()
  .pipe(z.email().max(254))
  .transform((s) => s.toLowerCase());
export const passwordSchema = z.string().min(12).max(128);
export const passwordLoginSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(128) })
  .strict();
export const passwordSetSchema = z
  .object({
    password: passwordSchema,
    current_password: z.string().max(128).optional(),
  })
  .strict();
export const bootstrapPasswordSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    setup_secret: z.string().min(32).max(256),
  })
  .strict();
export const githubStartSchema = z
  .object({
    reauthenticate: z.enum(["api_key","account"]).optional(),
    invitation: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    setup_secret: z.string().min(32).max(256).optional(),
  })
  .strict();
export const invitationCreateSchema = z
  .object({ email: emailSchema.optional() })
  .strict();
export const invitationInspectSchema = z.object({ invitation: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const invitationPreviewSchema = z.object({
  site_name: z.string(),
  status: z.enum(["valid", "expired", "consumed", "revoked", "unavailable"]),
  expires_at: z.number().int().nullable(),
}).strict();
export const authMethodsSchema = z
  .object({
    password: z.object({ enabled: z.boolean(), ready: z.boolean() }),
    github: z.object({ enabled: z.boolean(), ready: z.boolean() }),
    owner_binding_required: z.boolean(),
  })
  .strict();
export const currentMemberSchema = z
  .object({
    id: z.string(),
    display_name: z.string(),
    bio: memberBioSchema.default(""),
    avatar_url: avatarUrlSchema,
    email: z.string(),
    email_verified: z.boolean(),
    role: z.enum(["owner", "admin", "member"]),
  })
  .strict();
export const sessionSchema = z
  .object({
    member: currentMemberSchema,
    method: z.enum(["password", "github"]),
    expires_at: z.number(),
    authenticated_at: z.number(),
  })
  .strict();
export const sessionResponseSchema = z
  .object({ session: sessionSchema.nullable() })
  .strict();
export const okSchema = z.object({ ok: z.literal(true) }).strict();
export const authorizationSchema = z
  .object({ authorization_url: z.url() })
  .strict();
export const invitationResponseSchema = z
  .object({ id: z.string(), url: z.url(), expires_at: z.number() })
  .strict();
export const sessionCursorSchema = z.string().regex(/^[0-9]{1,12}\.[a-f0-9]{32}$/);
export const sessionListSchema = z.object({
  items: z.array(z.object({
    id: z.string().regex(/^[a-f0-9]{32}$/), method: z.enum(["password", "github"]),
    created_at: z.number().int().nonnegative(), expires_at: z.number().int().nonnegative(), current: z.boolean(),
    device: z.string().max(64).nullable(), last_active_at: z.number().int().nonnegative().nullable(),
  }).strict()).max(50),
  total: z.number().int().nonnegative(), other_sessions: z.number().int().nonnegative(),
  observed_at: z.number().int().nonnegative(), next_cursor: sessionCursorSchema.nullable(),
}).strict();
export const revokeOtherSessionsInputSchema = z.object({}).strict();
export const revokeOtherSessionsSchema = z.object({ revoked_count: z.number().int().nonnegative() }).strict();
export const authOperations = [
  { id: "revokeOtherSessions", method: "POST", path: "/api/v1/auth/sessions/revoke-others", authentication: "session" },
  { id: "listMySessions", method: "GET", path: "/api/v1/auth/sessions", authentication: "session" },
  { id: "inspectInvitation", method: "POST", path: "/api/v1/auth/invitations/inspect", authentication: "none" },
  {
    id: "getAuthMethods",
    method: "GET",
    path: "/api/v1/auth/methods",
    authentication: "none",
  },
  {
    id: "getSession",
    method: "GET",
    path: "/api/v1/auth/session",
    authentication: "optional_session",
  },
  {
    id: "passwordLogin",
    method: "POST",
    path: "/api/v1/auth/password/login",
    authentication: "none",
  },
  {
    id: "bootstrapPassword",
    method: "POST",
    path: "/api/v1/auth/password/bootstrap",
    authentication: "deployment_setup_secret_body",
  },
  {
    id: "setPassword",
    method: "POST",
    path: "/api/v1/auth/password",
    authentication: "session",
  },
  {
    id: "logout",
    method: "POST",
    path: "/api/v1/auth/logout",
    authentication: "optional_session",
  },
  {
    id: "startGithubLogin",
    method: "POST",
    path: "/api/v1/auth/github/start",
    authentication: "none",
  },
  {
    id: "githubCallback",
    method: "GET",
    path: "/api/v1/auth/github/callback",
    authentication: "oauth_transaction",
  },
  {
    id: "createInvitation",
    method: "POST",
    path: "/api/v1/invitations",
    authentication: "session_or_key",
  },
] as const;
export const authRequestSchemas = {
  revokeOtherSessions: revokeOtherSessionsInputSchema,
  inspectInvitation: invitationInspectSchema,
  passwordLogin: passwordLoginSchema,
  bootstrapPassword: bootstrapPasswordSchema,
  setPassword: passwordSetSchema,
  startGithubLogin: githubStartSchema,
  createInvitation: invitationCreateSchema,
};
export const authResponseSchemas = {
  InvitationPreview: invitationPreviewSchema,
  AuthMethods: authMethodsSchema,
  Session: sessionResponseSchema,
  Sessions: sessionListSchema,
  SessionRevocation: revokeOtherSessionsSchema,
  Ok: okSchema,
  Authorization: authorizationSchema,
  Invitation: invitationResponseSchema,
};
