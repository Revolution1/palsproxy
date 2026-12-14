import { BaseNodeCount } from "./base-node-count";
import { formatDate } from "../../i18n";
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { subscriptionTab } from "./navigation";
import { SubscriptionHistory } from "./history";
import { SubscriptionRecord } from "./record";
import { useLocation, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionSchema } from "@palsproxy/contracts";
import { readSourceSelection } from "../../lib/source-selection";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, queryAccessDenied } from "../circle/common";
import { SubscriptionEditor } from "./editor";
import { SubscriptionOverview } from "./overview";
import { ConfigurationDrawer } from "./configuration-drawer";

export function SubscriptionDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const query = useCircleQuery("/subscriptions/" + id, subscriptionSchema);
  const data = queryAccessDenied(query) ? undefined : query.data;
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  const selection = readSourceSelection(search, "add");
  const section = subscriptionTab(search.get("tab"));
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
    if (!data) return;

    const anchor = rename ? "subscription-name" : "subscription-" + section;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(anchor);
      if (rename) el?.focus({ preventScroll: true });
      if (section !== "overview" || rename)
        el?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [section, rename, data?.id]);
  if (selection.error)
    return (
      <ResourcePage
        backTo="/subscriptions"
        title={t("forms.invalidSelection")}
        description={t("subscriptions.detailHint")}
      >
        <p role="alert">{t("errors.invalid_input")}</p>
      </ResourcePage>
    );
  return (
    <ResourcePage
      backTo="/subscriptions"
      title={data?.name ?? t("subscriptions.title")}
      description={
        data ? t("subscriptions." + data.status) : t("subscriptions.detailHint")
      }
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
            <SubscriptionOverview
              subscription={data}
              rename={() => setRename(!rename)}
            />
            <SubscriptionEditor
              key={id + ":" + reset + ":" + selection.ids.join(",")}
              id={id}
              saved={data}
              revision={data.revision}
              rename={rename}
              section={section}
              editing={search.get("edit") === "1"}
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
            <Collapsible
              id="subscription-history"
              className="panel min-w-0 scroll-mt-20"
              open={history}
              onOpenChange={setHistory}
            >
              <CollapsibleTrigger asChild>
                <Button variant="ghost" className="w-full justify-between">
                  {t("detail.history")}
                  <ChevronDown />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-5 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <BaseNodeCount
                    count={data.base_node_count}
                    generatedAt={data.base_generated_at}
                  />
                  <p>
                    {t("subscriptions.updated")}{" "}
                    <time dateTime={data.updated_at}>
                      {formatDate(Date.parse(data.updated_at) / 1000)}
                    </time>
                  </p>
                  <ConfigurationDrawer name={data.name} id={id} />
                </div>
                <SubscriptionHistory key={id} id={id} />
                {data.record && <SubscriptionRecord record={data.record} />}
              </CollapsibleContent>
            </Collapsible>
          </div>
        )}
      </QueryView>
    </ResourcePage>
  );
}
