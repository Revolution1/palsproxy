import type { DatabaseStatement } from "../database/port.ts";

import { SubscriptionRepository } from "./subscriptions.ts";
import type { Principal } from "../services/principal.ts";
import type { Receipt } from "../services/idempotency.ts";
import { AppError } from "../services/errors.ts";

export type SubscriptionLinkRow = {
  id: string;
  subscription_id: string;
  label: string;
  status: "active" | "paused";
  token_hash: string;
  sealed_token: string;
  created_at: string;
  updated_at: string;
  last_download_at: number | null;
};

export class SubscriptionLinksRepository extends SubscriptionRepository {
  getLink(subscriptionId: string, linkId: string) {
    return this.statement(
      "SELECT * FROM subscription_links WHERE subscription_id=? AND id=?",
      subscriptionId,
      linkId,
    ).first<SubscriptionLinkRow>();
  }
  async readLinks(p: Principal, subscriptionId: string, revision: number) {
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, "subscriptions:read", subscriptionId),
        ...this.subscriptionGuard(p.id, subscriptionId, revision),
        this.statement(
          "SELECT id,label,status,created_at,last_download_at FROM subscription_links WHERE subscription_id=? ORDER BY created_at,id LIMIT 49",
          subscriptionId,
        ),
      ]);
      return result.at(-1)!.results as Pick<
        SubscriptionLinkRow,
        "id" | "label" | "status" | "created_at" | "last_download_at"
      >[];
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("revision_conflict", 409, "权限或订阅已改变。");
      throw error;
    }
  }
  async verifySecret(p: Principal, subscriptionId: string, revision: number) {
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, "subscriptions:links", subscriptionId),
        ...this.subscriptionGuard(p.id, subscriptionId, revision),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("revision_conflict", 409, "权限或订阅已改变。");
      throw error;
    }
  }
  private bump(subscriptionId: string) {
    return this.statement(
      "UPDATE subscriptions SET revision=revision+1,updated_at=? WHERE id=?",
      new Date().toISOString(),
      subscriptionId,
    );
  }
  async createLink(p: Principal, revision: number, row: SubscriptionLinkRow) {
    const guard = crypto.randomUUID();
    await this.write(p, "subscription.link_created", row.id, [
      ...this.keyGuard(p, "subscriptions:links", row.subscription_id),
      ...this.subscriptionGuard(p.id, row.subscription_id, revision),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN (SELECT COUNT(*) FROM subscription_links WHERE subscription_id=?)<49 THEN 1 ELSE 0 END",
        guard,
        row.subscription_id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement(
        "INSERT INTO subscription_links(id,subscription_id,label,status,token_hash,sealed_token,created_at,updated_at) VALUES(?,?,?,'active',?,?,?,?)",
        row.id,
        row.subscription_id,
        row.label,
        row.token_hash,
        row.sealed_token,
        row.created_at,
        row.updated_at,
      ),
      this.bump(row.subscription_id),
    ]);
  }
  private change(
    p: Principal,
    subscriptionId: string,
    linkId: string,
    revision: number,
    action: string,
    statement: DatabaseStatement,
  ) {
    return this.write(
      p,
      action,
      linkId === "default" ? subscriptionId : linkId,
      [
        ...this.keyGuard(p, "subscriptions:links", subscriptionId),
        ...this.subscriptionGuard(p.id, subscriptionId, revision),
        statement,
        ...this.guard(),
        this.bump(subscriptionId),
      ],
    );
  }
  renameLink(
    p: Principal,
    subscriptionId: string,
    linkId: string,
    revision: number,
    label: string,
  ) {
    return this.change(
      p,
      subscriptionId,
      linkId,
      revision,
      "subscription.link_renamed",
      linkId === "default"
        ? this.statement(
            "UPDATE subscriptions SET default_link_label=? WHERE id=?",
            label,
            subscriptionId,
          )
        : this.statement(
            "UPDATE subscription_links SET label=?,updated_at=? WHERE subscription_id=? AND id=?",
            label,
            new Date().toISOString(),
            subscriptionId,
            linkId,
          ),
    );
  }
  setLinkStatus(
    p: Principal,
    subscriptionId: string,
    linkId: string,
    revision: number,
    status: "active" | "paused",
  ) {
    return this.change(
      p,
      subscriptionId,
      linkId,
      revision,
      "subscription.link_status_changed",
      linkId === "default"
        ? this.statement(
            "UPDATE subscriptions SET default_link_status=? WHERE id=?",
            status,
            subscriptionId,
          )
        : this.statement(
            "UPDATE subscription_links SET status=?,updated_at=? WHERE subscription_id=? AND id=?",
            status,
            new Date().toISOString(),
            subscriptionId,
            linkId,
          ),
    );
  }
  rotateLink(
    p: Principal,
    subscriptionId: string,
    linkId: string,
    revision: number,
    token: { hash: string; sealed: string },
  ) {
    return this.change(
      p,
      subscriptionId,
      linkId,
      revision,
      "subscription.link_rotated",
      linkId === "default"
        ? this.statement(
            "UPDATE subscriptions SET token_hash=?,sealed_token=? WHERE id=?",
            token.hash,
            token.sealed,
            subscriptionId,
          )
        : this.statement(
            "UPDATE subscription_links SET token_hash=?,sealed_token=?,updated_at=? WHERE subscription_id=? AND id=?",
            token.hash,
            token.sealed,
            new Date().toISOString(),
            subscriptionId,
            linkId,
          ),
    );
  }
  override async readReceipt(p: Principal, id: string) {
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `SELECT r.*,CASE WHEN r.resource_kind='subscription_link' AND EXISTS(SELECT 1 FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id WHERE l.id=r.resource_id AND s.owner_id=? ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='subscriptions:links') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.subscriptions.existing_ids') WHERE value=s.id))" : ""}) THEN 1 ELSE 0 END AS available FROM operation_receipts r WHERE r.id=?`,
          p.id,
          ...(p.kind === "key" ? [p.hash] : []),
          id,
        ),
      ]);
      return result.at(-1)!.results[0] as
        (Receipt & { available: number }) | null;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("revision_conflict", 409, "权限已改变。");
      throw error;
    }
  }
}
