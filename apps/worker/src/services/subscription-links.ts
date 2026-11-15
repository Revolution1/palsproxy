import {
  subscriptionLinkLabelSchema,
  type SubscriptionLinkMetadata,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { SubscriptionService } from "./subscriptions.ts";
import { type SubscriptionLinkRow } from "../repositories/subscription-links.ts";
import {
  subscriptionLinksStore,
  type SubscriptionLinksStore,
} from "../repositories/subscription-links-store.ts";
import {
  createSubscriptionToken,
  readSubscriptionToken,
} from "./subscription-credentials.ts";
import { idempotent } from "./idempotency.ts";
import { AppError } from "./errors.ts";

const metadata = (
  row: Pick<
    SubscriptionLinkRow,
    "id" | "label" | "status" | "created_at" | "last_download_at"
  >,
): SubscriptionLinkMetadata => ({
  id: row.id,
  label: row.label,
  is_default: row.id === "default",
  status: row.status,
  created_at: row.created_at,
  last_download_at:
    row.last_download_at == null
      ? null
      : new Date(row.last_download_at * 1000).toISOString(),
});

export class SubscriptionLinksService {
  readonly repo: SubscriptionLinksStore;
  readonly subscriptions: SubscriptionService;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = subscriptionLinksStore(env, p);
    this.subscriptions = new SubscriptionService(env, p);
  }
  async list(id: string) {
    this.subscriptions.scope("subscriptions:read");
    const parent = await this.subscriptions.owned(id);
    const rows = await this.repo.readLinks(this.p, id, parent.revision);
    return {
      items: [
        metadata({
          id: "default",
          label: parent.default_link_label ?? "",
          status: parent.default_link_status ?? "active",
          created_at: parent.created_at,
          last_download_at: parent.default_link_last_download_at ?? null,
        }),
        ...rows.map(metadata),
      ],
      revision: parent.revision,
      subscription_status: parent.status,
      limit: 50 as const,
    };
  }
  async create(
    id: string,
    revision: number,
    raw: { label: string },
    key?: string,
  ) {
    this.subscriptions.scope("subscriptions:links");
    await this.subscriptions.owned(id);
    const input = subscriptionLinkLabelSchema.parse(raw);
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /subscriptions/" + id + "/links",
      key,
      { revision, ...input },
      async (prepare) => {
        const linkId = crypto.randomUUID(),
          now = new Date().toISOString(),
          token = await createSubscriptionToken(this.env, id, linkId);
        const row: SubscriptionLinkRow = {
          id: linkId,
          subscription_id: id,
          label: input.label,
          status: "active",
          token_hash: token.hash,
          sealed_token: token.sealed,
          created_at: now,
          updated_at: now,
          last_download_at: null,
        };
        const result = { link: metadata(row), revision: revision + 1 };
        await prepare(result, "subscription_link", linkId);
        await this.repo.createLink(this.p, revision, row);
        return result;
      },
    );
  }
  private async ownedLink(id: string, linkId: string) {
    this.subscriptions.scope("subscriptions:links");
    const parent = await this.subscriptions.owned(id);
    const row =
      linkId === "default"
        ? { ...parent, status: parent.default_link_status ?? "active" }
        : await this.repo.getLink(id, linkId);
    if (!row) throw new AppError("not_found", 404, "订阅链接不存在。");
    return { parent, row };
  }
  async rename(
    id: string,
    linkId: string,
    revision: number,
    input: { label: string },
  ) {
    await this.ownedLink(id, linkId);
    await this.repo.renameLink(
      this.p,
      id,
      linkId,
      revision,
      subscriptionLinkLabelSchema.parse(input).label,
    );
  }
  async status(
    id: string,
    linkId: string,
    revision: number,
    status: "active" | "paused",
  ) {
    await this.ownedLink(id, linkId);
    await this.repo.setLinkStatus(this.p, id, linkId, revision, status);
  }
  async rotate(id: string, linkId: string, revision: number) {
    await this.ownedLink(id, linkId);
    await this.repo.rotateLink(
      this.p,
      id,
      linkId,
      revision,
      await createSubscriptionToken(this.env, id, linkId),
    );
  }
  async secret(id: string, linkId: string) {
    const { parent, row } = await this.ownedLink(id, linkId);
    const token = await readSubscriptionToken(this.env, id, linkId, row);
    await this.repo.verifySecret(this.p, id, parent.revision);
    return {
      token,
      revision: parent.revision,
      status:
        parent.status === "paused" || row.status === "paused"
          ? ("paused" as const)
          : ("active" as const),
    };
  }
}
