import { useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { sourceUsageResponseSchema, type Source } from "@palsproxy/contracts";
import { ActorContext, useCircleQuery } from "../circle/hooks";
import { SourceUsageSummary } from "./usage-summary";
import { SourceUsageMembers } from "./usage-members";
import { formatDate } from "../../i18n";
import { Button } from "../../components/ui/button";
import { QueryView, Pager } from "../circle/common";
import { Modal, Empty } from "../../components/ui/common";

export function SourceUsage({
  sourceId,
  close = () => {},
  embedded = false,
  membersOnly = false,
}: {
  sourceId: string;
  close?: () => void;
  embedded?: boolean;
  membersOnly?: boolean;
}) {
  const { t } = useTranslation();
  const actor = useContext(ActorContext),
    client = useQueryClient();
  const [cursor, setCursor] = useState("");
  const query = useCircleQuery(
    "/sources/" + sourceId + "/usage",
    sourceUsageResponseSchema,
    cursor,
  );
  const revision = query.data?.summary.source_revision;
  const refresh = async () => {
    const result = await query.refetch();
    if (!result.isError) {
      await Promise.all([
        client.invalidateQueries({
          queryKey: ["circle", actor, "/sources?view=shared"],
        }),
        client.invalidateQueries({
          queryKey: ["circle", actor, "source-usage-summaries"],
        }),
      ]);
    }
  };
  useEffect(() => {
    const key = ["circle", actor, "/sources/" + sourceId, ""];
    const cached = client.getQueryData<Source>(key);
    if (revision !== undefined && cached && cached.revision < revision)
      void client.invalidateQueries({ queryKey: key, exact: true });
  }, [actor, client, sourceId, revision]);
  const content = (
    <QueryView query={query}>
      {query.data && (
        <div className="grid gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="hint">
              {t("sourceUsage.observed", {
                time: formatDate(query.data.observed_at),
              })}
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={query.isFetching}
              onClick={() => void refresh()}
            >
              {t("sourceUsage.refresh")}
            </Button>
          </div>
          {!membersOnly && <SourceUsageSummary data={query.data} />}
          <p className="hint">{t("usage.history")}</p>
          {query.data.items.length ? (
            <SourceUsageMembers sourceId={sourceId} data={query.data} />
          ) : (
            <Empty
              title={t(
                cursor
                  ? "sourceUsage.emptyPage"
                  : query.data.summary.total_members > 0
                    ? "sourceUsage.emptyPage"
                    : query.data.summary.visibility === "private"
                      ? "sourceUsage.notShared"
                      : "sourceUsage.nobodyBound",
              )}
            >
              <p className="hint">
                {t(
                  cursor
                    ? "sourceUsage.emptyPageHint"
                    : "sourceUsage.emptyHint",
                )}
              </p>
              {cursor ? (
                <Button variant="outline" onClick={() => setCursor("")}>
                  {t("circle.firstPage")}
                </Button>
              ) : (
                <Button asChild variant="outline">
                  <Link to={`/sources/${sourceId}?tab=sharing`}>
                    {t("sourceUsage.manageSharing")}
                  </Link>
                </Button>
              )}
            </Empty>
          )}
          {query.data.items.length > 0 &&
            (cursor || query.data.next_cursor) && (
              <Pager
                cursor={cursor}
                next={query.data.next_cursor}
                onChange={setCursor}
              />
            )}
        </div>
      )}
    </QueryView>
  );
  return embedded ? (
    <section className="source-usage grid gap-4">
      {!membersOnly && (
        <>
          <h2>{t("usage.title")}</h2>
          <p className="hint">{t("usage.hint")}</p>
        </>
      )}
      {content}
    </section>
  ) : (
    <Modal
      focusTitle
      open
      onOpenChange={(open) => !open && close()}
      title={t("usage.title")}
      description={t("usage.hint")}
      className="source-usage sm:max-w-6xl"
    >
      {content}
    </Modal>
  );
}
