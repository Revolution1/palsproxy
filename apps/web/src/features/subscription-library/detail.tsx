import { History, LayoutDashboard, Network, Pencil, Settings2, X } from "lucide-react";
import { subscriptionTab } from "./navigation";
import { SubscriptionHistory } from "./history";
import { SubscriptionRecord } from "./record";
import { useLocation, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionSchema } from "@palsproxy/contracts";
import { readSourceSelection } from "../../lib/source-selection";
import { ResourcePage } from "../../components/resource-page";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { Button } from "../../components/ui/button";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, queryAccessDenied } from "../circle/common";
import { SubscriptionEditor } from "./editor";
import { SourceSummary } from "./source-summary";
import { SubscriptionNodes } from "./node-inventory";
import { SubscriptionOverview } from "./overview";
import { CopySubscriptionLink } from "./copy-link";
export function SubscriptionDetail({ id }: { id: string }) {
  const { t } = useTranslation(),
    query = useCircleQuery("/subscriptions/" + id, subscriptionSchema),
    [search, setSearch] = useSearchParams();
  const data = queryAccessDenied(query) ? undefined : query.data;
  const location = useLocation();
  const editing = search.get("edit") === "1";
  const setEditing = (value: boolean) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) {
        next.set("edit", "1");
        next.set("tab", "inputs");
      } else {
        next.delete("edit");
        next.delete("addSource");
        next.delete("addSources");
      }
      return next;
    });
  const tab = editing ? "inputs" : subscriptionTab(search.get("tab"));
  if (readSourceSelection(search, "add").error)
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
        data
          ? `${t("sourceLibrary.selected", { count: data.inputs.length })} · ${t("subscriptions." + data.status)}`
          : t("subscriptions.detailHint")
      }
      action={
        data && (
          <div className="flex flex-wrap items-end gap-2">
            {tab !== "overview" && (
              <CopySubscriptionLink
                key={data.revision}
                id={id}
                revision={data.revision}
                initialTarget={data.target}
                disabled={
                  data.status === "paused" ||
                  data.default_link_requires_reset || data.default_link_status === "paused"
                }
              />
            )}
            {!editing && (
              <Button variant="outline" onClick={() => setEditing(true)} disabled={query.isFetching || query.isError}>
                <Pencil aria-hidden="true" />
                {t("subscriptions.edit")}
              </Button>
            )}
          </div>
        )
      }
    >
      <QueryView query={query}>
        {data && (
          <>
            {location.state?.assetApplied && <p role="status" className="definition-strip">{t("assetApply.success")}</p>}
            {location.state?.created && (
              <p role="status" className="definition-strip">
                {t("subscriptionOverview.created")}
              </p>
            )}
            <Tabs
              activationMode="manual"
              value={tab}
              onValueChange={(value) =>
                setSearch((previous) => {
                  const next = new URLSearchParams(previous);
                  next.set("tab", value);
                  next.delete("edit");
                  next.delete("addSource");
                  next.delete("addSources");
                  return next;
                })
              }
            >
              <TabsList variant="line" className="h-auto flex-wrap justify-start">
                <TabsTrigger value="overview">
                  <LayoutDashboard aria-hidden="true" />
                  {t("shell.overview")}
                </TabsTrigger>
                <TabsTrigger value="inputs">
                  <Network aria-hidden="true" /> {t("shell.inputs")}
                </TabsTrigger>
                <TabsTrigger value="advanced">
                  <Settings2 aria-hidden="true" />
                  {t("subscriptionBindings.advanced")}
                </TabsTrigger>
                <TabsTrigger value="history">
                  <History aria-hidden="true" />
                  {t("subscriptionHistory.title")}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <SubscriptionOverview
                  subscription={data}
                  edit={() => setEditing(true)}
                  editDisabled={query.isFetching || query.isError}
                />
              </TabsContent>
              <TabsContent value="history" className="space-y-6">
                <SubscriptionHistory key={id} id={id} />
                {data.record && <SubscriptionRecord record={data.record} />}
              </TabsContent>
              <TabsContent value="advanced">
                <SubscriptionEditor
                  key={"processing-" + id}
                  mode="processing"
                  readReady={!query.isFetching && !query.isError}
                  initial={data}
                  saved={data}
                  id={id}
                  revision={data.revision}
                  onSaved={() => {
                    void query.refetch();
                  }}
                  onCancel={() => setSearch({ tab: "overview" })}
                />
              </TabsContent>
              <TabsContent value="inputs">
                <section className={editing ? "space-y-5" : "panel space-y-5"}>
                  <Button
                    variant="outline"
                    disabled={!editing && (query.isFetching || query.isError)}
                    onClick={() => setEditing(!editing)}
                  >
                    {editing ? <X aria-hidden="true" /> : <Pencil aria-hidden="true" />}
                    {t(
                      editing
                        ? "subscriptions.cancelEdit"
                        : "subscriptions.edit",
                    )}
                  </Button>
                  {editing ? (
                    <SubscriptionEditor
                      key={data.id}
                      readReady={!query.isFetching && !query.isError}
                      saved={data}
                      onCancel={() => setEditing(false)}
                      initialDirty={readSourceSelection(search, "add").ids.some(
                        (sourceId) =>
                          !data!.inputs.some(
                            (input) => input.source_id === sourceId,
                          ),
                      )}
                      initial={{
                        ...data,
                        inputs: [
                          ...data.inputs,
                          ...readSourceSelection(search, "add")
                            .ids.filter(
                              (sourceId) =>
                                !data!.inputs.some(
                                  (input) => input.source_id === sourceId,
                                ),
                            )
                            .map((source_id) => ({
                              source_id,
                              required: false,
                              selector: { mode: "all" as const },
                            })),
                        ],
                      }}
                      id={id}
                      revision={data.revision}
                      onSaved={() => {
                        setEditing(false);
                        void query.refetch();
                      }}
                    />
                  ) : (
                    <ul className="space-y-2">
                      {data.inputs.map((input) => (
                        <SourceSummary
                          key={input.source_id}
                          input={input}
                          compact
                        />
                      ))}
                    </ul>
                  )}
                </section>
                {!editing && (
                  <div className="mt-6">
                    <SubscriptionNodes inputs={data.inputs} />
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryView>
    </ResourcePage>
  );
}
