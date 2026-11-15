import { sourceHistoryStore } from "../repositories/source-history.ts";
import { SourceService } from "./sources.ts";
import { sourceHistoryResponseSchema, z } from "@palsproxy/contracts";
import { AppError } from "./errors.ts";

export class SourceHistoryService extends SourceService {
  async history(id: string, cursor = "") {
    await this.owned(id);
    let time = "",
      key = "";
    if (cursor) {
      try {
        if (!/^[A-Za-z0-9_-]{1,240}$/.test(cursor)) throw Error();
        const value = z
          .tuple([
            z.iso.datetime(),
            z.string().regex(/^(event|sync):[a-f0-9-]{36}$/),
          ])
          .parse(
            JSON.parse(atob(cursor.replaceAll("-", "+").replaceAll("_", "/"))),
          );
        [time, key] = value;
      } catch {
        throw new AppError("invalid_input", 400, "更新记录游标无效。");
      }
    }
    const result = await sourceHistoryStore(this.env).listHistory(
      this.p,
      id,
      time,
      key,
    );
    const rows = sourceHistoryResponseSchema.shape.items.parse(result),
      last = rows[49];
    return sourceHistoryResponseSchema.parse({
      items: rows.slice(0, 50),
      next_cursor:
        rows.length > 50
          ? btoa(JSON.stringify([last.created_at, last.id]))
              .replaceAll("+", "-")
              .replaceAll("/", "_")
              .replaceAll("=", "")
          : null,
    });
  }
}
