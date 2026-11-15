import { z } from "zod";

export const subscriptionLinkIdSchema = z.union([
  z.literal("default"),
  z.uuid(),
]);
export const subscriptionLinkLabelSchema = z
  .object({ label: z.string().trim().min(1).max(80) })
  .strict();
export const subscriptionLinkStatusInputSchema = z
  .object({ status: z.enum(["active", "paused"]) })
  .strict();
export const subscriptionLinkMetadataSchema = z
  .object({
    id: subscriptionLinkIdSchema,
    label: z.string().max(80),
    is_default: z.boolean(),
    status: z.enum(["active", "paused"]),
    created_at: z.iso.datetime(),
    last_download_at: z.iso.datetime().nullable(),
  })
  .strict();
export const subscriptionLinksSchema = z
  .object({
    items: z.array(subscriptionLinkMetadataSchema).min(1).max(50),
    revision: z.number().int().positive(),
    subscription_status: z.enum(["active", "paused"]),
    limit: z.literal(50),
  })
  .strict();
export const subscriptionLinkCreatedSchema = z
  .object({
    link: subscriptionLinkMetadataSchema,
    revision: z.number().int().positive(),
  })
  .strict();
export type SubscriptionLinkMetadata = z.infer<
  typeof subscriptionLinkMetadataSchema
>;

export const subscriptionLinkOperations = [
  {
    id: "listSubscriptionLinks",
    method: "GET",
    path: "/api/v1/subscriptions/{id}/links",
    authentication: "session_or_key",
  },
  {
    id: "createSubscriptionLink",
    method: "POST",
    path: "/api/v1/subscriptions/{id}/links",
    authentication: "session_or_key",
  },
  {
    id: "renameSubscriptionLink",
    method: "PATCH",
    path: "/api/v1/subscriptions/{id}/links/{linkId}",
    authentication: "session_or_key",
  },
  {
    id: "setSubscriptionLinkStatus",
    method: "PUT",
    path: "/api/v1/subscriptions/{id}/links/{linkId}/status",
    authentication: "session_or_key",
  },
  {
    id: "resetSubscriptionNamedLink",
    method: "POST",
    path: "/api/v1/subscriptions/{id}/links/{linkId}/reset",
    authentication: "session_or_key",
  },
  {
    id: "getSubscriptionLinkSecret",
    method: "GET",
    path: "/api/v1/subscriptions/{id}/links/{linkId}/secret",
    authentication: "session_or_key",
  },
] as const;
export const subscriptionLinkRequests = {
  createSubscriptionLink: subscriptionLinkLabelSchema,
  renameSubscriptionLink: subscriptionLinkLabelSchema,
  setSubscriptionLinkStatus: subscriptionLinkStatusInputSchema,
  resetSubscriptionNamedLink: z.object({}).strict(),
};
export const subscriptionLinkResponses = {
  SubscriptionLinks: subscriptionLinksSchema,
  SubscriptionLinkCreated: subscriptionLinkCreatedSchema,
};
export const subscriptionLinkResponseNames = {
  listSubscriptionLinks: "SubscriptionLinks",
  createSubscriptionLink: "SubscriptionLinkCreated",
  renameSubscriptionLink: "Ok",
  setSubscriptionLinkStatus: "Ok",
  resetSubscriptionNamedLink: "Ok",
  getSubscriptionLinkSecret: "SubscriptionLink",
};
export const subscriptionLinkScopes = {
  listSubscriptionLinks: "subscriptions:read",
  createSubscriptionLink: "subscriptions:links",
  renameSubscriptionLink: "subscriptions:links",
  setSubscriptionLinkStatus: "subscriptions:links",
  resetSubscriptionNamedLink: "subscriptions:links",
  getSubscriptionLinkSecret: "subscriptions:links",
} as const;
