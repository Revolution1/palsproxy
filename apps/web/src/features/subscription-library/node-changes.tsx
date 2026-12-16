import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { OutputInputs } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { Feedback } from "../circle/common";
import { useSubscriptionSources } from "./source-queries";
import { subscriptionNodeChanges, type PreviewSource } from "./node-preview";

export function SubscriptionNodeChanges({
  saved,
  draft,
  draftQueries,
}: {
  saved: OutputInputs;
  draft: OutputInputs;
  draftQueries: ReturnType<typeof useSubscriptionSources>;
}) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(0);
  const current = draft.map((input) => input.source_id);
  const removed = saved.map((input) => input.source_id).filter(id => !current.includes(id));
  const removedQueries = useSubscriptionSources(removed);
  const ids = [...current, ...removed];
  const queries = [...draftQueries, ...removedQueries];
  const sources = new Map<string, PreviewSource>();
  for (const query of queries)
    if (query.data && !query.isError) sources.set(query.data.id, query.data);
  const result = subscriptionNodeChanges(saved, draft, sources);
  const refreshing = queries.some(
    (query) => query.isFetching || query.isPending,
  );
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(result.changes.length / 10) - 1),
  );
  const number = (value: number) =>
    new Intl.NumberFormat(i18n.language).format(value);
  return (
    <section
      aria-label={t("subscriptionNodeChanges.title")}
      className="grid gap-3 border-t pt-3"
    >
      <h4 className="text-sm font-medium">
        {t("subscriptionNodeChanges.title")}
      </h4>
      <p className="text-sm text-muted-foreground">
        {t("subscriptionNodeChanges.hint")}
      </p>
      {refreshing && (
        <p role="status" className="text-sm">
          {t("subscriptionNodeChanges.refreshing")}
        </p>
      )}
      {result.unavailable.length > 0 && !refreshing && (
        <p role="status" className="text-sm">
          {t("subscriptionNodeChanges.partial", {
            count: result.unavailable.length,
          })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(["added", "removed", "renamed"] as const).map((kind) => (
          <Badge key={kind} variant="outline">
            {t("subscriptionNodeChanges." + kind)} ·{" "}
            {number(
              result.changes.filter((change) => change.kind === kind).length,
            )}
          </Badge>
        ))}
      </div>
      {result.changes.length === 0 &&
        !refreshing &&
        result.unavailable.length === 0 && (
          <p className="text-sm">{t("subscriptionNodeChanges.unchanged")}</p>
        )}
      {(result.changes.length > 0 ||
        queries.some((query) => query.isError)) && (
        <Collapsible className="grid gap-3">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
            >
              {t("subscriptionNodeChanges.details")}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-3">
            {queries.map(
              (query, index) =>
                query.isError && (
                  <div key={ids[index]} className="space-y-2">
                    <Feedback error={query.error} />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void query.refetch()}
                    >
                      {t("common.retry")}
                    </Button>
                  </div>
                ),
            )}
            <ul className="grid gap-3 sm:grid-cols-2">
              {result.changes
                .slice(currentPage * 10, (currentPage + 1) * 10)
                .map((change) => (
                  <li
                    key={change.node.sourceId + change.node.id}
                    className="grid content-start min-w-0 gap-2 rounded-lg border bg-background p-3"
                  >
                    <Badge variant="secondary" className="justify-self-start">
                      {t("subscriptionNodeChanges." + change.kind)}
                    </Badge>
                    <strong className="break-words text-sm font-medium">
                      {change.node.name}
                    </strong>
                    {change.previousName && (
                      <p className="break-words text-sm text-muted-foreground">
                        {t("subscriptionNodeChanges.before", {
                          name: change.previousName,
                        })}
                      </p>
                    )}
                    <p className="break-words text-xs text-muted-foreground">
                      {change.node.sourceName} · {change.node.protocol}
                    </p>
                  </li>
                ))}
            </ul>
            {result.changes.length > 10 && (
              <div className="flex items-center justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  {t("subscriptionNodes.previous")}
                </Button>
                <span className="text-sm">
                  {number(currentPage + 1)} /{" "}
                  {number(Math.ceil(result.changes.length / 10))}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={(currentPage + 1) * 10 >= result.changes.length}
                  onClick={() => setPage(currentPage + 1)}
                >
                  {t("subscriptionNodes.next")}
                </Button>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}
