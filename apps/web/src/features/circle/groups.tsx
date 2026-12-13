import { useSearchUpdate } from "../../lib/use-search-update";
import { MoreHorizontal, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "../../components/ui/dropdown-menu";
import { GroupCreator } from "./group-creator";
import { GroupChangeConfirm } from "./group-change-confirm";
import { GroupEditor } from "./group-editor";
import { Link } from "react-router-dom";
import { MemberAvatar } from "../../components/member-avatar";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  groupsResponseSchema,
  groupSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView, Pager, queryAccessDenied } from "./common";
import { Button } from "../../components/ui/button";
export function Groups({ manager, administration = false }: { manager: boolean; administration?: boolean }) {
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("group_cursor") ?? "";
  const setCursor = (value: string) =>
    updateSearch((next) => {
      if (value) next.set("group_cursor", value);
      else next.delete("group_cursor");
    });
  const { t } = useTranslation(),
    [editing, setEditing] = useState<z.infer<typeof groupSchema> | null>(null),
    query = useCircleQuery("/groups", groupsResponseSchema, cursor);
  const [deleting, setDeleting] = useState<z.infer<typeof groupSchema> | null>(
    null,
  );
  const [creating, setCreating] = useState(false);
  const [lifecycle, setLifecycle] = useState<z.infer<
    typeof groupSchema
  > | null>(null);
  const Title = administration ? "h1" : "h2";
  const GroupTitle = administration ? "h2" : "h3";
  const canManage = manager && !queryAccessDenied(query);
  useEffect(() => {
    if (canManage) return;
    setEditing(null);
    setDeleting(null);
    setLifecycle(null);
    setCreating(false);
  }, [canManage]);
  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 grid gap-2">
          <Title>{t("circle.groups")}</Title>
          <p className="m-0! max-w-2xl text-sm text-muted-foreground">
            {t("circle.groupHint")}
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            {t("circle.createGroup")}
          </Button>
        )}
      </div>
      {canManage && creating && <GroupCreator close={() => setCreating(false)} />}
      <QueryView query={query}>
        <div className="grid gap-5 md:grid-cols-2">
          {query.data?.items.map((g) => (
            <article key={g.id} className="panel flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 grid gap-2">
                  <GroupTitle className="break-words">{g.name}</GroupTitle>
                  <p className="m-0! text-sm text-muted-foreground">
                    {t("circle.groupSize", { count: g.member_ids.length })} ·{" "}
                    {t("circle." + g.status)}
                  </p>
                </div>
              </div>
              <ul
                aria-label={t("circle.groupPreview")}
                className="m-0! grid gap-2 p-0!"
              >
                {g.member_preview.map((member) => (
                  <li
                    key={member.id}
                    className="flex min-w-0 items-center gap-2"
                  >
                    <MemberAvatar member={member} className="size-7 shrink-0" />
                    <span className="min-w-0 break-words text-sm">
                      {member.display_name}
                    </span>
                  </li>
                ))}
              </ul>
              {g.member_preview.length > 0 &&
                g.member_ids.length > g.member_preview.length && (
                  <p className="m-0! text-sm text-muted-foreground">
                    {t("circle.moreGroupMembers", {
                      count: g.member_ids.length - g.member_preview.length,
                    })}
                  </p>
                )}
              {g.member_ids.length === 0 && (
                <p className="m-0! text-sm text-muted-foreground">
                  {t("circle.emptyGroupMembers")}
                </p>
              )}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <Button asChild variant="outline">
                  <Link
                    to={
                      (administration ? "/admin/users?" : "/circle?") +
                      new URLSearchParams(administration ? {group_id: g.id} : { tab: "members", group_id: g.id })
                    }
                  >
                    {t("circle.viewGroupMembers")}
                  </Link>
                </Button>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => setEditing(g)}>
                      {t("circle.edit")}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label={t("circle.groupActions", {
                            name: g.name,
                          })}
                        >
                          <MoreHorizontal aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setLifecycle(g)}>
                          {t(
                            g.status === "active"
                              ? "circle.archive"
                              : "circle.restore",
                          )}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => setDeleting(g)}
                        >
                          {t("circle.deleteGroup")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
        {!query.data?.items.length && (
          <p>{t(cursor ? "circle.emptyGroupPage" : "circle.emptyGroups")}</p>
        )}
        {(cursor || query.data?.next_cursor) && (
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        )}
      </QueryView>
      {canManage && deleting && (
        <GroupChangeConfirm
          id={deleting.id}
          name={deleting.name}
          revision={deleting.revision}
          input={{ action: "delete" }}
          close={() => setDeleting(null)}
          saved={() => setDeleting(null)}
        />
      )}
      {canManage && lifecycle && (
        <GroupChangeConfirm
          id={lifecycle.id}
          revision={lifecycle.revision}
          input={{
            name: lifecycle.name,
            status: lifecycle.status === "active" ? "archived" : "active",
          }}
          close={() => setLifecycle(null)}
          saved={() => setLifecycle(null)}
        />
      )}
      {canManage && editing && (
        <GroupEditor
          key={editing.id}
          group={
            query.data?.items.find((current) => current.id === editing.id) ??
            editing
          }
          close={() => setEditing(null)}
        />
      )}
    </section>
  );
}
