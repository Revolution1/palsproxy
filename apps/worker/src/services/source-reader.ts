import { PgSourceReader } from "../repositories/postgres/source-reader.ts";
import {
  z,
  sourceListFiltersSchema,
  validationIssues,
  type SourceListFilters,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { SourceRepository } from "../repositories/sources.ts";
import { resource } from "./principal.ts";
import { AppError } from "./errors.ts";
import type { SourceReadActor } from "./source-actor.ts";
export type SourceReadStore = Pick<SourceRepository, "list" | "snapshot">;

export class SourceReader {
  repo: SourceReadStore;
  readonly env: Bindings;
  readonly p: SourceReadActor;
  constructor(env: Bindings, p: SourceReadActor, store?: SourceReadStore) {
    this.env = env;
    this.p = p;
    this.repo =
      store ??
      (env.DATABASE_PROVIDER === "postgres"
        ? new PgSourceReader(env, p)
        : new SourceRepository(env.DB));
  }
  async list(
    cursor: string,
    ownerId?: string,
    filters: SourceListFilters = { view: "all" },
  ) {
    if (ownerId !== undefined && !z.uuid().safeParse(ownerId).success)
      throw new AppError("invalid_input", 400, "成员 ID 无效。");
    const parsed = sourceListFiltersSchema.safeParse(filters);
    if (!parsed.success)
      throw new AppError(
        "invalid_input",
        400,
        "来源筛选无效。",
        false,
        validationIssues(parsed.error.issues),
      );
    const rows = await this.repo.list(
      this.p,
      cursor,
      undefined,
      ownerId ?? parsed.data.owner_id,
      parsed.data,
    );
    return {
      items: rows.slice(0, 50),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    };
  }
  async get(id: string) {
    if (
      this.p.kind !== "subscription" &&
      this.p.kind !== "subscription_generation" &&
      this.p.kind !== "source_refresh"
    )
      resource(this.p, "sources", id);
    const row = (await this.repo.list(this.p, "", id))[0];
    if (!row) throw new AppError("not_found", 404, "来源不存在或不可访问。");
    return row;
  }
}
