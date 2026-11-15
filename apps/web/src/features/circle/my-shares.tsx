import { ShareOverview } from "./share-overview";
import { useUsageSummaries } from "../source-library/use-usage-summaries";
import { Skeleton } from "../../components/ui/skeleton";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { sourcesResponseSchema } from "@palsproxy/contracts";
import { useSearchUpdate } from "../../lib/use-search-update";
import { ResourceRecordSummary } from "../../components/resource-record-summary";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { SourceUsage } from "../source-library/usage";
import { StopSourceSharing } from "../source-library/stop-sharing";
import { useCircleQuery } from "./hooks";
import { QueryView, Pager, Feedback } from "./common";

export function MyShares() {
  const { t } = useTranslation();
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("shares_cursor") ?? "";
  const query = useCircleQuery(
    "/sources?view=shared",
    sourcesResponseSchema,
    cursor,
  );
  const sources = query.data?.items ?? [];
  const usage = useUsageSummaries(sources);
  const summaries = new Map(
    usage.data?.items.map((item) => [item.source_id, item]),
  );
  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-2">
          <h2>{t("shell.myShares")}</h2>
          <p className="m-0! text-sm text-muted-foreground">
            {t("shell.mySharesHint")}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/sources?view=mine">{t("shell.manageMySources")}</Link>
        </Button>
      </div>
      <QueryView query={query}>
        {usage.isError && (
          <div>
            <Feedback error={usage.error} />
            <Button variant="outline" onClick={() => void usage.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        )}
        {sources.map((source) => (
          <Collapsible asChild key={source.id}>
            <article className="panel min-w-0 grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="min-w-0 [overflow-wrap:anywhere]">
                  {source.name}
                </h3>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">
                    {t("sources." + source.sharing.visibility)}
                  </Badge>
                  {source.status === "archived" && (
                    <Badge variant="outline">{t("circle.archived")}</Badge>
                  )}
                  {source.distribution_paused && (
                    <Badge variant="outline">
                      {t("sourceLifecycle.distributionPaused")}
                    </Badge>
                  )}
                </div>
              </div>
              <ResourceRecordSummary record={source.record} />
              {usage.isPending ? (
                <Skeleton className="h-24 w-full" />
              ) : !usage.isError && summaries.has(source.id) ? (
                <>
                  <p className="m-0! text-sm text-muted-foreground">
                    {summaries.get(source.id)!.summary.node_count === null
                      ? t("sourceUsage.unknownNodes")
                      : t("subscriptions.nodeCount", {
                          count: summaries.get(source.id)!.summary.node_count!,
                        })}
                  </p>
                  <ShareOverview
                    data={summaries.get(source.id)!}
                    observedAt={usage.data!.observed_at}
                  />
                </>
              ) : null}
              <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                <CollapsibleTrigger asChild>
                  <Button variant="outline" className="group">
                    {t("shareOverview.members")}
                    <ChevronDown
                      className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </Button>
                </CollapsibleTrigger>
                <Button asChild variant="outline">
                  <Link to={`/sources/${source.id}?tab=sharing`}>
                    {t("sourceUsage.manageSharing")}
                  </Link>
                </Button>
                <StopSourceSharing
                  sourceId={source.id}
                  sourceName={source.name}
                />
                <Button asChild variant="ghost">
                  <Link to={"/sources/" + source.id}>
                    {t("shell.viewSource")}
                  </Link>
                </Button>
              </div>
              <CollapsibleContent className="border-t border-border pt-4">
                <SourceUsage sourceId={source.id} embedded membersOnly />
              </CollapsibleContent>
            </article>
          </Collapsible>
        ))}
        {!sources.length && (
          <p>{t(cursor ? "shell.emptySharesPage" : "shell.noSharesOnPage")}</p>
        )}
        {(cursor || query.data?.next_cursor) && (
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={(value) =>
              updateSearch((next) => {
                if (value) next.set("shares_cursor", value);
                else next.delete("shares_cursor");
              })
            }
          />
        )}
      </QueryView>
    </section>
  );
}
