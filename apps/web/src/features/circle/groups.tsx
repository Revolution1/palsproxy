import {
  Table,
  TableBody,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
} from "../../components/ui/table";
import { StatusBadge } from "../../components/status-badge";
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
export function Groups() {
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("group_cursor") ?? "";
  const setCursor = (value: string) =>
    updateSearch((next) => {
      if (value) next.set("group_cursor", value);
      else next.delete("group_cursor");
    });
  const { t, i18n } = useTranslation(),
    [editing, setEditing] = useState<z.infer<typeof groupSchema> | null>(null),
    query = useCircleQuery("/groups", groupsResponseSchema, cursor);
  const [deleting, setDeleting] = useState<z.infer<typeof groupSchema> | null>(
    null,
  );
  const [creating, setCreating] = useState(false);
  const [lifecycle, setLifecycle] = useState<z.infer<
    typeof groupSchema
  > | null>(null);
  const canManage = !queryAccessDenied(query);
  useEffect(() => {
    if (canManage) return;
    setEditing(null);
    setDeleting(null);
    setLifecycle(null);
    setCreating(false);
  }, [canManage]);
  const actions = (g: z.infer<typeof groupSchema>) => (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <Button asChild variant="ghost" size="sm">
        <Link
          to={
            "/circle?" + new URLSearchParams({ tab: "members", group_id: g.id })
          }
        >
          {t("circle.viewGroupMembers")}
        </Link>
      </Button>
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(g)}>
            {t("circle.edit")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("circle.groupActions", {
                  name: g.name,
                })}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setLifecycle(g)}>
                {t(g.status === "active" ? "circle.archive" : "circle.restore")}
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
  );
  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 grid gap-2">
          <h2>{t("circle.groups")}</h2>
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
      {canManage && creating && (
        <GroupCreator close={() => setCreating(false)} />
      )}
      <QueryView query={query}>
        {!!query.data?.items.length && (
          <Table
            aria-label={t("circle.groups")}
            className="admin-table admin-stack"
          >
            <TableHeader>
              <TableRow>
                {[
                  "groupNameColumn",
                  "memberCountColumn",
                  "groupPreview",
                  "status",
                  "actions",
                ].map((key) => (
                  <TableHead key={key}>{t("circle." + key)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.items.map((g) => (
                <TableRow key={g.id}>
                  <TableCell>
                    <h3 className="text-sm! font-medium! break-words">
                      {g.name}
                    </h3>
                  </TableCell>
                  <TableCell>
                    <span className="sm:hidden">
                      {t("circle.groupSize", { count: g.member_ids.length })}
                    </span>
                    <span className="hidden sm:inline">
                      {g.member_ids.length.toLocaleString(i18n.language)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <ul
                        aria-label={t("circle.groupPreview")}
                        className="m-0! p-0! list-none flex -space-x-1.5"
                      >
                        {g.member_preview.map((m) => (
                          <li key={m.id} title={m.display_name}>
                            <MemberAvatar
                              member={m}
                              className="size-6 ring-2 ring-background"
                            />
                          </li>
                        ))}
                      </ul>
                      <span className="max-w-56 truncate text-muted-foreground">
                        {g.member_preview
                          .map((m) => m.display_name)
                          .join(", ") || "—"}
                      </span>
                      {g.member_ids.length > g.member_preview.length && (
                        <>
                          <span className="sr-only">
                            {t("circle.moreGroupMembers", {
                              count:
                                g.member_ids.length - g.member_preview.length,
                            })}
                          </span>
                          <span aria-hidden>
                            +
                            {(
                              g.member_ids.length - g.member_preview.length
                            ).toLocaleString(i18n.language)}
                          </span>
                        </>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      tone={g.status === "active" ? "success" : "secondary"}
                    >
                      {t("circle." + g.status)}
                    </StatusBadge>
                  </TableCell>
                  <TableCell>{actions(g)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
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
