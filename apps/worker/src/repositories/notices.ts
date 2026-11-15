import {
  noticeSchema,
  publishedNoticeSchema,
  type NoticeInput,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class NoticesRepository extends CircleRepository {
  async list(p: Principal, cursor: string, managed: boolean) {
    if (managed) requireManager(p);
    const conditions = managed
      ? "1=1"
      : "status='published' AND (audience='all' OR EXISTS(SELECT 1 FROM json_each(notices.group_ids) selected JOIN member_groups g ON g.id=selected.value AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=?))";
    const results = await this.db
      .batch([
        ...this.principalGuard(p),
        ...this.credentialScopeGuard(p, managed ? "site:manage" : "notices:read"),
        this.statement(
          `WITH visible AS (SELECT ${managed ? "*" : "id,title,body,published_at"} FROM notices WHERE ${conditions}) SELECT * FROM visible WHERE (?='' OR (${managed ? "created_at" : "published_at"},id)<(SELECT ${managed ? "created_at" : "published_at"},id FROM visible WHERE id=?)) ORDER BY ${managed ? "created_at" : "published_at"} DESC,id DESC LIMIT 51`,
          ...(managed ? [] : [p.id]),
          cursor,
          cursor,
        ),
      ])
      .catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("forbidden", 403, "公告读取权限已改变。");
        throw error;
      });
    return results.at(-1)!.results.map((raw) => {
      const row = raw as Record<string, unknown>;
      return managed
        ? noticeSchema.parse({
            ...row,
            group_ids: JSON.parse(String(row.group_ids)),
          })
        : publishedNoticeSchema.parse(row);
    });
  }
  audienceGuard(input: NoticeInput) {
    const id = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN NOT EXISTS(SELECT 1 FROM json_each(?) s LEFT JOIN member_groups g ON g.id=s.value AND g.status='active' WHERE g.id IS NULL) THEN 1 ELSE 0 END",
        id,
        JSON.stringify(input.group_ids),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
  create(p: Principal, id: string, input: NoticeInput, now: number) {
    requireManager(p);
    return this.write(p, "notice.created", id, [
      ...this.credentialScopeGuard(p, "site:manage"),
      ...this.audienceGuard(input),
      this.statement(
        "INSERT INTO notices(id,title,body,audience,group_ids,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
        id,
        input.title,
        input.body,
        input.audience,
        JSON.stringify(input.group_ids),
        p.id,
        now,
        now,
      ),
    ]);
  }
  edit(
    p: Principal,
    id: string,
    revision: number,
    input: NoticeInput,
    now: number,
  ) {
    requireManager(p);
    return this.write(p, "notice.updated", id, [
      ...this.credentialScopeGuard(p, "site:manage"),
      ...this.audienceGuard(input),
      this.statement(
        "UPDATE notices SET title=?,body=?,audience=?,group_ids=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND status!='published'",
        input.title,
        input.body,
        input.audience,
        JSON.stringify(input.group_ids),
        now,
        id,
        revision,
      ),
      ...this.guard(),
    ]);
  }
  transition(
    p: Principal,
    id: string,
    revision: number,
    publish: boolean,
    now: number,
  ) {
    requireManager(p);
    return this.write(
      p,
      publish ? "notice.published" : "notice.withdrawn",
      id,
      [
        ...this.credentialScopeGuard(p, "site:manage"),
        this.statement(
          publish
            ? "UPDATE notices SET status='published',published_at=?,withdrawn_at=NULL,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND status!='published' AND NOT EXISTS(SELECT 1 FROM json_each(notices.group_ids) selected LEFT JOIN member_groups g ON g.id=selected.value AND g.status='active' WHERE g.id IS NULL)"
            : "UPDATE notices SET status='withdrawn',withdrawn_at=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND status='published'",
          now,
          now,
          id,
          revision,
        ),
        ...this.guard(),
      ],
    );
  }
}
