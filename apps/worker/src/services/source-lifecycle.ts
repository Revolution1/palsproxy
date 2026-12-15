import {
  sourceLifecycleStore,
  type SourceLifecycleStore,
} from "../repositories/source-lifecycle-store.ts";
import { SourceService } from "./sources.ts";
import { type SourceImpactSnapshot } from "../repositories/source-lifecycle.ts";
import {
  sourceImpactSchema,
  type SourceLifecycleAction,
} from "@palsproxy/contracts";
import type { Principal } from "./principal.ts";
import type { Bindings } from "../types.ts";
import { secretDigest } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";

export class SourceLifecycleService {
  readonly repo: SourceLifecycleStore;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = sourceLifecycleStore(env);
  }
  token(id: string, snapshot: SourceImpactSnapshot) {
    return secretDigest(
      this.env.DATA_ENCRYPTION_KEY,
      JSON.stringify(["source-impact", id, snapshot]),
    );
  }
  async inspect(id: string, writing = false, nodeId?: string) {
    await new SourceService(this.env, this.p).owned(id);
    const data = await this.repo
      .impact(this.p, id, writing, nodeId)
      .catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError(
            "revision_conflict",
            409,
            "来源或授权已改变，请重新读取。",
          );
        throw error;
      });
    if (!data.snapshot) throw new AppError("not_found", 404, "来源不存在。");
    return data as typeof data & { snapshot: SourceImpactSnapshot };
  }
  async impact(id: string) {
    const { snapshot, own } = await this.inspect(id);
    return this.summary(id, snapshot, own, await this.token(id, snapshot));
  }
  summary(
    id: string,
    snapshot: SourceImpactSnapshot,
    own: { id: string; name: string; status: "active" | "paused" }[],
    token: string,
  ) {
    const refs = JSON.parse(snapshot.dependencies) as {
      owner_id: string;
      member_name: string;
      status: string;
    }[];
    const affected = new Map(refs.map((ref) => [ref.owner_id, ref.member_name]));
    return sourceImpactSchema.parse({
      source_id: id,
      revision: snapshot.revision,
      active_subscriptions: refs.filter((r) => r.status === "active").length,
      paused_subscriptions: refs.filter((r) => r.status === "paused").length,
      members: affected.size,
      affected_members: Array.from(affected, ([id, display_name]) => ({ id, display_name })).slice(0, 50),
      other_subscriptions: refs.filter((r) => r.owner_id !== this.p.id).length,
      own_subscriptions: own,
      own_subscriptions_total: refs.filter((r) => r.owner_id === this.p.id)
        .length,
      active_sync_jobs: JSON.parse(snapshot.jobs).length,
      managed_nodes: snapshot.managed_nodes,
      impact_token: token,
    });
  }
  async confirmImpact(id: string, revision: number, token: string) {
    const { snapshot } = await this.inspect(id, true);
    if (
      snapshot.revision !== revision ||
      token !== (await this.token(id, snapshot))
    )
      throw new AppError(
        "source_impact_changed",
        409,
        "引用或来源已改变，请重新查看影响。",
      );
    return snapshot;
  }
  async update(
    id: string,
    revision: number,
    action: SourceLifecycleAction,
    token: string,
  ) {
    const source = await new SourceService(this.env, this.p).owned(id);
    if (
      source.kind !== "subscription_url" &&
      (action === "pause_refresh" || action === "resume_refresh")
    )
      throw new AppError(
        "source_kind_mismatch",
        400,
        "只有 URL 来源支持暂停刷新。",
      );
    if (source.kind === "managed" && action === "delete")
      throw new AppError(
        "source_managed_lifecycle",
        409,
        "自建来源由服务器节点管理，请在服务器内归档节点。",
      );
    const snapshot = await this.confirmImpact(id, revision, token);
    const changed =
      action === "archive"
        ? source.status === "active"
        : action === "restore"
          ? source.status === "archived"
          : action === "pause_refresh"
            ? !source.refresh_paused
            : action === "resume_refresh"
              ? source.refresh_paused
              : action === "pause_distribution"
                ? !source.distribution_paused
                : action === "resume_distribution"
                  ? source.distribution_paused
                  : true;
    if (!changed)
      throw new AppError(
        "source_state_changed",
        409,
        "来源状态已改变，请重新读取。",
      );
    await this.repo.lifecycle(this.p, id, revision, action, snapshot);
  }
}
