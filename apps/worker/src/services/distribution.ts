import type { Bindings } from "../types.ts";
import type { DistributionPolicy } from "@palsproxy/contracts";
import {
  distributionStore,
  type DistributionStore,
} from "../repositories/distribution-store.ts";
import { resource, type Principal } from "./principal.ts";
import { SourceService } from "./sources.ts";
import { AppError } from "./errors.ts";
export class DistributionService {
  readonly repo: DistributionStore;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = distributionStore(env, p);
  }
  async owned(sourceId: string) {
    await new SourceService(this.env, this.p).owned(sourceId);
    const group = await this.repo.group(sourceId);
    if (!group || group.owner_id !== this.p.id)
      throw new AppError("storage_unavailable", 503, "来源限制配置不可用。");
    const status = await this.repo.status(group);
    // A policy affects every bound source, so narrow keys must cover the entire group.
    for (const source of status.sources) resource(this.p, "sources", source.id);
    return { group, status };
  }
  async get(id: string) {
    const { group, status } = await this.owned(id);
    await this.repo.assertPolicyAccess(this.p, group);
    return status;
  }
  async set(id: string, revision: number, input: DistributionPolicy) {
    const { group } = await this.owned(id);
    if (group.revision !== revision)
      throw new AppError("revision_conflict", 409, "限制设置已改变，请刷新。");
    await this.repo.set(this.p, group, input);
  }
  async merge(
    id: string,
    revision: number,
    targetId: string,
    targetRevision: number,
  ) {
    const from = await this.owned(id),
      to = await this.owned(targetId);
    if (
      from.group.revision !== revision ||
      to.group.revision !== targetRevision
    )
      throw new AppError("revision_conflict", 409, "限制设置已改变，请刷新。");
    if (from.group.id === to.group.id) return;
    await this.repo.merge(this.p, from.group, to.group);
  }
}
