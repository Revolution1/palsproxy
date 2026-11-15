import {
  z,
  sourceUsageBatchInputSchema,
  type SourceUsageBatchInput,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import {
  sourceUsageStore,
  type SourceUsageStore,
} from "../repositories/source-usage-store.ts";
import { AppError } from "./errors.ts";

export class SourceUsageService {
  readonly repo: SourceUsageStore;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.p = p;
    this.repo = sourceUsageStore(env);
  }
  async summaries(input: SourceUsageBatchInput) {
    if (this.p.kind === "key" && !this.p.scopes?.includes("sharing:usage:read"))
      throw new AppError("forbidden", 403, "密钥没有查看使用情况的权限。");
    return this.repo.summaries(
      this.p,
      sourceUsageBatchInputSchema.parse(input).sources,
    );
  }
  async list(sourceId: string, cursor = "") {
    if (this.p.kind === "key" && !this.p.scopes?.includes("sharing:usage:read"))
      throw new AppError("forbidden", 403, "密钥没有查看使用情况的权限。");
    if (
      !z.uuid().safeParse(sourceId).success ||
      (cursor && !z.uuid().safeParse(cursor).success)
    )
      throw new AppError("invalid_input", 400, "来源或游标无效。");
    return this.repo.listDistribution(this.p, sourceId, cursor);
  }
}
