import { z } from "zod";
export const accessPolicyInputSchema = z
  .object({
    invitations_enabled: z.boolean(),
    invitation_days: z.number().int().min(1).max(30),
    member_limit: z.number().int().min(1).max(1000),
    session_days: z.number().int().min(1).max(90),
    key_days: z.number().int().min(1).max(365),
    member_invitations: z.boolean(),
    password_allowed: z.boolean(),
    github_allowed: z.boolean(),
  })
  .strict();
export type AccessPolicyInput = z.infer<typeof accessPolicyInputSchema>;
export const accessPolicySchema = accessPolicyInputSchema
  .extend({
    member_limit: z.number().int().positive(),
    revision: z.number().int().positive(),
    member_count: z.number().int().nonnegative(),
    environment: z
      .object({
        password: z.boolean(),
        github: z.boolean(),
        github_ready: z.boolean(),
      })
      .strict(),
  })
  .strict();
export const personalAccessSchema = z
  .object({
    key_days: z.number().int().positive(),
    invitation_days: z.number().int().positive(),
    can_invite: z.boolean(),
  })
  .strict();
