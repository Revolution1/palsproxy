import {
  Table,
  TableBody,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
} from "../../components/ui/table";
import { StatusBadge } from "../../components/status-badge";
import { Plus, RefreshCw, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  z,
  noticeListSchema,
  publishedNoticeListSchema,
  okSchema,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Pager, Feedback, queryAccessDenied } from "./common";
import { Heading, Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { ConfirmAction } from "../../components/confirm-action";
import { NoticeEditor } from "./notice-editor";
import { formatDate } from "../../i18n";
import { useSearchUpdate } from "../../lib/use-search-update";
export function Notices({ managed = false }: { managed?: boolean }) {
  const { t } = useTranslation(),
    { search, updateSearch } = useSearchUpdate(),
    cursor = search.get("cursor") ?? "";
  const query = useCircleQuery(
    managed ? "/admin/notices" : "/notices",
    z.union([noticeListSchema, publishedNoticeListSchema]),
    cursor,
    () => !managed,
  );
  const command = useCircleCommand(okSchema);
  const [editing, setEditing] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const viewed = query.data?.items.find((n) => n.id === preview);
  const denied = queryAccessDenied(query);
  useEffect(() => {
    setEditing(null);
    setPreview(null);
  }, [denied, managed]);
  const selected = query.data?.items.find((n) => n.id === editing);
  const editable = selected && "revision" in selected ? selected : undefined;
  return (
    <div className="space-y-6">
      <Heading
        title={t(managed ? "notices.adminTitle" : "notices.title")}
        description={t(
          managed ? "notices.adminHint" : "listFilters.noticeHint",
        )}
        action={
          managed ? (
            !denied && (
              <Button onClick={() => setEditing("new")}>
                <Plus aria-hidden="true" />
                {t("notices.create")}
              </Button>
            )
          ) : (
            <Button
              variant="outline"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw
                aria-hidden="true"
                className={
                  query.isFetching ? "motion-safe:animate-spin" : undefined
                }
              />
              {t("notices.refresh")}
            </Button>
          )
        }
      />
      <Feedback error={command.error} />
      <QueryView query={query}>
        {managed ? (
          !query.isError &&
          !!query.data?.items.length && (
            <Table className="admin-table admin-stack">
              <TableHeader>
                <TableRow>
                  {[
                    "circle.titleColumn",
                    "circle.status",
                    "notices.audience",
                    "circle.publishTime",
                    "circle.actions",
                  ].map((key) => (
                    <TableHead key={key}>{t(key)}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.items.map(
                  (n) =>
                    "revision" in n && (
                      <TableRow key={n.id}>
                        <TableCell>
                          <h2 className="text-sm!">
                            <Button
                              variant="link"
                              title={t("circle.previewNotice")}
                              className="h-auto max-w-full p-0 text-left whitespace-normal [overflow-wrap:anywhere]"
                              onClick={() => setPreview(n.id)}
                            >
                              {n.title}
                              <ChevronRight
                                aria-hidden
                                className="text-muted-foreground"
                              />
                            </Button>
                          </h2>
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            tone={
                              n.status === "published" ? "success" : "secondary"
                            }
                          >
                            {t("notices." + n.status)}
                          </StatusBadge>
                        </TableCell>
                        <TableCell>
                          {n.audience === "all"
                            ? t("notices.all")
                            : t("notices.selected", {
                                count: n.group_ids.length,
                              })}
                        </TableCell>
                        <TableCell>
                          {n.published_at === null
                            ? t("notices.neverPublished")
                            : formatDate(n.published_at)}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1 items-center justify-end">
                            {n.status !== "published" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={command.isPending}
                                onClick={() => setEditing(n.id)}
                              >
                                {t("notices.edit")}
                              </Button>
                            )}{" "}
                            {n.status === "published" && (
                              <HelpTip label={t("notices.edit")}>
                                {t("notices.withdrawToEdit")}
                              </HelpTip>
                            )}
                            <ConfirmAction
                              title={t(
                                n.status === "published"
                                  ? "notices.withdraw"
                                  : "notices.publish",
                              )}
                              description={t(
                                n.status === "published"
                                  ? "notices.withdrawHint"
                                  : "notices.publishHint",
                              )}
                              disabled={command.isPending}
                              error={<Feedback error={command.error} />}
                              onConfirm={() =>
                                command.mutateAsync({
                                  path:
                                    "/admin/notices/" +
                                    n.id +
                                    (n.status === "published"
                                      ? "/withdraw"
                                      : "/publish"),
                                  revision: n.revision,
                                })
                              }
                              trigger={
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={command.isPending}
                                >
                                  {t(
                                    n.status === "published"
                                      ? "notices.withdraw"
                                      : "notices.publish",
                                  )}
                                </Button>
                              }
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    ),
                )}
              </TableBody>
            </Table>
          )
        ) : (
          <div className="grid gap-5">
            {!query.isError &&
              query.data?.items.map((n) => (
                <article className="panel space-y-4" key={n.id}>
                  <div className="flex flex-wrap justify-between items-start gap-3">
                    <h2 className="break-words">{n.title}</h2>
                    {"status" in n && (
                      <Badge variant="secondary">
                        {t("notices." + n.status)}
                      </Badge>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap break-words text-foreground!">
                    {n.body}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {n.published_at === null
                      ? t("notices.neverPublished")
                      : t("notices.publishedAt", {
                          time: formatDate(n.published_at),
                        })}
                  </p>
                </article>
              ))}
          </div>
        )}
        {managed && !query.isError && viewed && (
          <Modal
            presentation="drawer"
            title={viewed.title}
            description={t("circle.previewNotice")}
            open
            onOpenChange={(open) => {
              if (!open) setPreview(null);
            }}
          >
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {viewed.body}
            </p>
          </Modal>
        )}
        {!query.isError && !query.data?.items.length && (
          <div role="status" className="rounded-lg border p-5 space-y-1">
            <p className="font-medium">{t("notices.empty")}</p>
            <p className="text-sm text-muted-foreground">
              {t(managed ? "listFilters.draftHint" : "notices.readerHint")}
            </p>
          </div>
        )}
        <Pager
          cursor={cursor}
          next={query.isError ? null : query.data?.next_cursor}
          onChange={(value) =>
            updateSearch((next) => {
              if (value) next.set("cursor", value);
              else next.delete("cursor");
            })
          }
        />
      </QueryView>
      {managed && !denied && (editing === "new" || editable) && (
        <NoticeEditor notice={editable} close={() => setEditing(null)} />
      )}
    </div>
  );
}
