import {QuotaOverview} from "./quota";
import { BaseNodeCount } from "./base-node-count";
import { formatDate } from "../../i18n";
import { useEffect, useState } from "react";
import { formatBytes } from "../../lib/format-bytes";
import { History } from "lucide-react";
import { subscriptionTab } from "./navigation";
import { SubscriptionHistory } from "./history";
import { SubscriptionRecord } from "./record";
import { useLocation, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionSchema } from "@palsproxy/contracts";
import { readSourceSelection } from "../../lib/source-selection";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { DetailPanel } from "./detail-panel";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, queryAccessDenied } from "../circle/common";
import { SubscriptionEditor } from "./editor";
import { SubscriptionLinkPanel } from "./link-panel";
import { SubscriptionStatusBadge } from "./status-badge";
import { ConfigurationDrawer } from "./configuration-drawer";

export function SubscriptionDetail({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const query = useCircleQuery(
    "/subscriptions/" + id,
    subscriptionSchema,
    "",
    (data) =>
      data?.managed_usage?.some((r) => r.state === "pending") ? 5000 : false,
  );
  const bytes = (value: string) => formatBytes(value, i18n.language);
  const data = queryAccessDenied(query) ? undefined : query.data;
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  // Opening a disclosure or changing the node filters can replace router state.
  const [listSearch] = useState(() => location.state?.listSearch);
  const backTo =
    "/subscriptions" +
    (typeof listSearch === "string" && listSearch.startsWith("?")
      ? listSearch
      : "");
  const selection = readSourceSelection(search, "add");
  const section = subscriptionTab(search.get("tab"));
  const fromActivity = section === "history" && !!search.get("generation");
  const history = search.has("historyOpen")
    ? search.get("historyOpen") === "1"
    : section === "history";
  const setHistory = (open: boolean) =>
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("historyOpen", open ? "1" : "0");
        return next;
      },
      { replace: true },
    );
  const [rename, setRename] = useState(false);
  const [reset, setReset] = useState(0);
  const additions = selection.ids.filter(
    (sourceId) => !data?.inputs.some((i) => i.source_id === sourceId),
  );
  const clearEdit = () => {
    setRename(false);
    if (search.has("edit") || selection.ids.length)
      setSearch(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const key of ["edit", "addSource", "addSources"])
            next.delete(key);
          return next;
        },
        { replace: true },
      );
  };
  useEffect(() => {
    if (!data || rename || section === "overview" || fromActivity) return;
    const frame = requestAnimationFrame(() => {
      document
        .getElementById("subscription-" + section)
        ?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [section, rename, data?.id, fromActivity]);
  if (selection.error)
    return (
      <ResourcePage
        backTo={backTo}
        title={t("forms.invalidSelection")}
        description={t("subscriptions.detailHint")}
      >
        <p role="alert">{t("errors.invalid_input")}</p>
      </ResourcePage>
    );
  return (
    <ResourcePage
      backTo={backTo}
      title={data?.name ?? t("shell.subscriptionDetail")}
      titleMeta={data && <SubscriptionStatusBadge status={data.status} />}
      description={data ? "" : t("subscriptions.detailHint")}
    >
      <QueryView query={query} layout="detail">
        {data && (
          <div className="grid min-w-0 gap-5">
            {location.state?.assetApplied && (
              <p role="status">{t("assetApply.success")}</p>
            )}
            {location.state?.created && (
              <p role="status">{t("subscriptionOverview.created")}</p>
            )}
            <SubscriptionLinkPanel
              subscription={data}
              rename={() => setRename(true)}
            />
            {data.usage&&<QuotaOverview key={data.revision} id={id} revision={data.revision} usage={data.usage} expires={data.expires_at}/>}
            {!!data.managed_usage?.length && (
              <section
                className="grid gap-3 rounded-lg border bg-card p-4 sm:p-5"
                aria-label={t("subscriptions.actual")}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">{t("subscriptions.actual")}</h3>
                  <strong className="tabular-nums">
                    {data.managed_usage.some((r) => r.sampled_at)
                      ? bytes(
                          String(
                            data.managed_usage.reduce(
                              (n, r) => n + BigInt(r.up) + BigInt(r.down),
                              0n,
                            ),
                          ),
                        )
                      : t("subscriptions.unreported")}
                  </strong>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("subscriptions.actualHint")}
                </p>
                {data.managed_usage.map((row) => (
                  <div
                    key={row.reference}
                    className="flex flex-wrap justify-between gap-2 border-t pt-3 text-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-medium break-all">
                        {row.node ?? t("subscriptions.managedNode")}
                      </span>
                      <span className="ml-2 font-mono text-xs text-muted-foreground">
                        #{row.reference}
                      </span>
                      <p
                        role="status"
                        className="mt-1 text-xs text-muted-foreground"
                      >
                        {t("subscriptions.execution." + row.state)}
                      </p>
                    </div>
                    {row.sampled_at ? (
                      <div className="tabular-nums sm:text-right">
                        {t("traffic.upload")} {bytes(row.up)} ·{" "}
                        {t("traffic.download")} {bytes(row.down)}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.charged_up&&row.charged_down&&t("quota.charged",{amount:bytes(String(BigInt(row.charged_up)+BigInt(row.charged_down)))})+" · "}
                          {formatDate(Date.parse(row.sampled_at) / 1000)}
                        </p>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {t("subscriptions.unreported")}
                      </span>
                    )}
                  </div>
                ))}
              </section>
            )}
            <SubscriptionEditor
              key={id + ":" + reset + ":" + selection.ids.join(",")}
              id={id}
              saved={data}
              revision={data.revision}
              rename={rename}
              closeRename={() => setRename(false)}
              section={section}
              editing={search.get("edit") === "1" && !selection.ids.length}
              readReady={!query.isFetching && !query.isError}
              initialDirty={!!additions.length}
              initial={{
                ...data,
                inputs: [
                  ...data.inputs,
                  ...additions.map((source_id) => ({
                    source_id,
                    required: false,
                    selector: { mode: "all" as const },
                  })),
                ],
              }}
              onSaved={() => {
                clearEdit();
                void query.refetch();
              }}
              onCancel={() => {
                clearEdit();
                setReset((n) => n + 1);
              }}
            />
            <DetailPanel
              id="subscription-history"
              title={t("detail.history")}
              icon={History}
              summary={
                <>
                  {t("subscriptions.updated")}{" "}
                  <time dateTime={data.updated_at}>
                    {formatDate(Date.parse(data.updated_at) / 1000)}
                  </time>
                </>
              }
              open={history}
              onOpenChange={setHistory}
            >
              <SubscriptionHistory
                key={id}
                id={id}
                record={
                  data.record && <SubscriptionRecord record={data.record} />
                }
                summary={
                  <>
                    <BaseNodeCount
                      compact
                      count={data.base_node_count}
                      generatedAt={data.base_generated_at}
                    />
                    <ConfigurationDrawer name={data.name} id={id} />
                  </>
                }
              />
            </DetailPanel>
          </div>
        )}
      </QueryView>
    </ResourcePage>
  );
}
