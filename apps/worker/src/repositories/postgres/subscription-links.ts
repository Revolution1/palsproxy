import { z } from "@palsproxy/contracts";
import { PgSubscriptions, receiptSchema } from "./subscriptions.ts";
import type { SubscriptionLinksStore } from "../subscription-links-store.ts";
import { databaseLimitsSchema } from "../../database/config.ts";
const metadata = z.object({
  id: z.string(),
  label: z.string(),
  status: z.enum(["active", "paused"]),
  created_at: z.string(),
  last_download_at: z.number().int().nullable(),
});
const row = metadata.extend({
  subscription_id: z.string(),
  token_hash: z.string(),
  sealed_token: z.string(),
  updated_at: z.string(),
});
export class PgSubscriptionLinks extends PgSubscriptions {
  getLink: SubscriptionLinksStore["getLink"] = (id, link_id) =>
    this.call("subscription_links_get", { id, link_id }, row.nullable());
  readLinks: SubscriptionLinksStore["readLinks"] = (p, id, revision) =>
    this.call(
      "subscription_links_list",
      { id, revision },
      z.array(metadata),
      p,
    );
  verifySecret: SubscriptionLinksStore["verifySecret"] = async (
    p,
    id,
    revision,
  ) => {
    await this.call("subscription_links_verify", { id, revision }, z.null(), p);
  };
  createLink: SubscriptionLinksStore["createLink"] = async (
    p,
    revision,
    row,
  ) => {
    await this.call(
      "subscription_links_create",
      {
        id: row.subscription_id,
        link_id: row.id,
        revision,
        label: row.label,
        hash: row.token_hash,
        sealed: row.sealed_token,
        updated_at: row.created_at,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
      p,
    );
  };
  renameLink: SubscriptionLinksStore["renameLink"] = async (
    p,
    id,
    link_id,
    revision,
    label,
  ) => {
    await this.call(
      "subscription_links_rename",
      {
        id,
        link_id,
        revision,
        label,
        updated_at: new Date().toISOString(),
        audit_id: crypto.randomUUID(),
      },
      z.null(),
      p,
    );
  };
  setLinkStatus: SubscriptionLinksStore["setLinkStatus"] = async (
    p,
    id,
    link_id,
    revision,
    status,
  ) => {
    await this.call(
      "subscription_links_status",
      {
        id,
        link_id,
        revision,
        status,
        updated_at: new Date().toISOString(),
        audit_id: crypto.randomUUID(),
      },
      z.null(),
      p,
    );
  };
  rotateLink: SubscriptionLinksStore["rotateLink"] = async (
    p,
    id,
    link_id,
    revision,
    token,
  ) => {
    await this.call(
      "subscription_links_rotate",
      {
        id,
        link_id,
        revision,
        ...token,
        updated_at: new Date().toISOString(),
        audit_id: crypto.randomUUID(),
      },
      z.null(),
      p,
    );
  };
  override readReceipt: SubscriptionLinksStore["readReceipt"] = (
    p,
    receipt_id,
  ) =>
    this.call(
      "subscription_links_receipt",
      { receipt_id },
      receiptSchema.nullable(),
      p,
    );
  override cleanReceipts: SubscriptionLinksStore["cleanReceipts"] =
    async () => {
      await this.call(
        "subscription_links_clean",
        {
          limit: databaseLimitsSchema.parse(
            JSON.parse(this.env.DATABASE_LIMITS_JSON ?? "{}"),
          ).retention_batch_rows,
        },
        z.null(),
      );
    };
}
