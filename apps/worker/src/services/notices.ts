import {
  noticeSchema,
  noticeListSchema,
  publishedNoticeListSchema,
  type NoticeInput,
} from "@palsproxy/contracts";
import { noticeStore, type NoticeStore } from "../repositories/notice-store.ts";
import { requireManager, type Principal } from "./principal.ts";
import { idempotent } from "./idempotency.ts";
import { nowSeconds } from "./auth.ts";
import type { Bindings } from "../types.ts";
export class NoticesService {
  private env: Bindings;
  private p: Principal;
  private repo: NoticeStore;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo = noticeStore(env, p);
  }
  async list(cursor: string, managed: boolean) {
    const rows = await this.repo.list(this.p, cursor, managed);
    return (managed ? noticeListSchema : publishedNoticeListSchema).parse({
      items: rows.slice(0, 50),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    });
  }
  create(input: NoticeInput, key?: string) {
    requireManager(this.p);
    const repo = noticeStore(this.env, this.p);
    return idempotent(
      this.env,
      repo,
      this.p,
      "POST /admin/notices",
      key,
      input,
      async (prepare) => {
        const now = nowSeconds(),
          id = crypto.randomUUID();
        const result = noticeSchema.parse({
          ...input,
          id,
          status: "draft",
          revision: 1,
          created_by: this.p.id,
          created_at: now,
          updated_at: now,
          published_at: null,
          withdrawn_at: null,
        });
        await prepare(result, "notice", id);
        await repo.create(this.p, id, input, now);
        return result;
      },
    );
  }
  async edit(id: string, revision: number, input: NoticeInput) {
    await this.repo.edit(this.p, id, revision, input, nowSeconds());
    return { ok: true as const };
  }
  async transition(id: string, revision: number, publish: boolean) {
    await this.repo.transition(this.p, id, revision, publish, nowSeconds());
    return { ok: true as const };
  }
}
