import { PgSourceReader } from "../repositories/postgres/source-reader.ts";
import {
  z,
  sourceListFiltersSchema,
  validationIssues,
  type SourceListFilters,
  type Source,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { SourceRepository } from "../repositories/sources.ts";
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
  private project(row: Source): Source {
    if (row.owner_id === this.p.id) return row;
    return {
      ...row,
      record:{...row.record,traffic_account:undefined},
      sharing: { visibility: row.sharing.visibility, groups: [], excluded_member_ids: [] },
    };
  }
  async list(
    cursor: string,
    ownerId?: string,
    filters: SourceListFilters = { view: "all" },
    accessMode?: "member_catalog",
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
      accessMode,
    );
    return {
      items: rows.slice(0, 50).map(row => this.project(row)),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    };
  }
  async availableMany(ids: string[], accessMode?: "member_catalog") {
    if (this.env.PG_IDENTITY_RPC && this.repo instanceof PgSourceReader && ids.length > 1) {
      const rows = await this.repo.selected(ids, accessMode);
      return rows.map(row => row?.status === "active" && !row.distribution_paused
        ? this.project(row) : undefined);
    }
    const rows = [];
    for (const id of ids) rows.push(await this.available(id, accessMode));
    return rows;
  }
  async available(id: string, accessMode?: "member_catalog") {
    try {
      const source = await this.get(id, accessMode);
      return source.status === "active" && !source.distribution_paused
        ? source
        : undefined;
    } catch (error) {
      if (error instanceof AppError && error.code === "not_found") return;
      throw error;
    }
  }
  async get(id: string, accessMode?: "member_catalog") {
    const row = (await this.repo.list(this.p, "", id, undefined, undefined, accessMode))[0];
    if (!row) throw new AppError("not_found", 404, "来源不存在或不可访问。");
    return this.project(row);
  }
}
