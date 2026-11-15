import { useContext, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { sourceSchema, okSchema } from "@palsproxy/contracts";
import {
  ActorContext,
  useCircleQuery,
  useCircleCommand,
} from "../circle/hooks";
import { QueryView, Feedback, queryAccessDenied } from "../circle/common";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { ResourceRecordSummary } from "../../components/resource-record-summary";
import { ResourceRecordEditor } from "../../components/resource-record-editor";
import { SourceNodes } from "./nodes";
import { SourceSyncStatus, isSyncing, syncPollInterval } from "./sync-status";
import { SourceLifecycleActions } from "./lifecycle";
import { SourceImportSettings } from "./import-settings";
import { SourceEditor, ChangeURL } from "./editor";
import { SourceSharingSettings } from "./sharing";
import { SourceUsage } from "./usage";
import { SourceHistory } from "./history";
import { UseSource } from "./use-source";
import { formatNumber } from "../../i18n";

export function SourceDetail({ id, close }: { id: string; close: () => void }) {
  const { t, i18n } = useTranslation(),
    actor = useContext(ActorContext),
    [params, setParams] = useSearchParams();
  const query = useCircleQuery("/sources/" + id, sourceSchema, "", syncPollInterval),
    s = queryAccessDenied(query) ? undefined : query.data,
    owner = s?.owner_id === actor;
  const [editing, setEditing] = useState(false),
    [importBusy, setImportBusy] = useState(false),
    [using, setUsing] = useState(false),
    [changingURL, setChangingURL] = useState(false),
    refresh = useCircleCommand(okSchema);
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (!denied) return;
    setEditing(false);
    setUsing(false);
    setChangingURL(false);
  }, [denied]);
  const raw = params.get("tab") ?? "overview",
    tab = raw === "limits" ? "sharing" : raw === "updates" ? "history" : raw;
  const tabViewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = tabViewport.current,
      active = viewport?.querySelector<HTMLElement>(
        '[role="tab"][data-state="active"]',
      );
    if (!viewport || !active) return;
    const bounds = viewport.getBoundingClientRect(),
      selected = active.getBoundingClientRect();
    if (selected.right > bounds.right)
      viewport.scrollLeft += selected.right - bounds.right;
    else if (selected.left < bounds.left)
      viewport.scrollLeft -= bounds.left - selected.left;
  }, [tab, s?.id, owner, editing, i18n.language]);
  const allowed = [
    "overview",
    "nodes",
    ...(owner ? ["sharing", "usage", "history"] : []),
  ];
  if (editing && s)
    return (
      <SourceEditor source={s} readReady={!query.isError && !query.isFetching} readFeedback={<QueryView query={query}>{null}</QueryView>} close={() => setEditing(false)} />
    );
  return (
    <ResourcePage
      backTo="/sources"
      onBack={close}
      title={s?.name ?? t("sources.title")}
      description={t("sourceDetail.hint")}
    >
      <QueryView query={query}>
        {s && (
          <>
            <div className="flex flex-wrap gap-2 items-center mb-5">
              <Button
                disabled={
                  s.status !== "active" ||
                  s.distribution_paused ||
                  !s.nodes.length
                }
                onClick={() => setUsing(true)}
              >
                {t("shell.useSource")}
              </Button>
              <Badge>{t("sources." + s.sharing.visibility)}</Badge>
              <Badge variant="outline">{t("sources." + s.status)}</Badge>
              {s.distribution_paused && (
                <Badge variant="outline">
                  {t("sourceLifecycle.distributionPaused")}
                </Badge>
              )}
              {s.refresh_paused && (
                <Badge variant="outline">
                  {t("sourceLifecycle.refreshPaused")}
                </Badge>
              )}
            </div>
            {owner && s.governance && s.governance.state !== "clear" && <aside className="mb-5 rounded-lg border bg-muted/30 p-4 space-y-2" role="status"><strong>{t("governance.states."+s.governance.state)}</strong><p className="whitespace-pre-wrap break-words">{s.governance.reason}</p><p>{t(s.governance.state === "quarantined" ? "governance.ownerQuarantined" : s.kind === "subscription_url" ? "governance.ownerURLReview" : "governance.ownerReview")}</p></aside>}
            <Tabs
              activationMode="manual"
              className="min-w-0 max-w-full"
              value={tab}
              onValueChange={(value) =>
                setParams((p) => {
                  const next = new URLSearchParams(p);
                  next.set("tab", value);
                  return next;
                })
              }
            >
              <div
                ref={tabViewport}
                className="min-w-0 max-w-full overflow-x-auto"
              >
                <TabsList className="w-max">
                  {allowed.map((name) => (
                    <TabsTrigger key={name} value={name}>
                      {t("sourceDetail." + name)}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>
              {!allowed.includes(tab) && (
                <p role="status" className="py-5">
                  {t("sourceDetail.unavailableTab")}
                </p>
              )}
              <TabsContent value="overview" className="grid gap-5 mt-5">
                <dl className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-3 sm:border-0 sm:p-0">
                  {[
                    [t("sourceDetail.count"), formatNumber(s.nodes.length)],
                    [
                      t("sources.kind"),
                      t(
                        s.kind === "manual"
                          ? "sources.manual"
                          : s.kind === "managed"
                            ? "sources.managed"
                            : "sources.fromURL",
                      ),
                    ],
                    [
                      t("sourceDetail.owner"),
                      owner
                        ? t("sourceDetail.you")
                        : (s.owner_name ?? s.owner_id),
                    ],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-baseline gap-2 sm:grid-cols-1 sm:rounded-lg sm:border sm:border-border sm:p-4"
                    >
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd className="m-0 text-right font-medium break-words sm:text-left">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                {s.remote ? (
                  <SourceSyncStatus source={s} />
                ) : (
                  <p className="hint">
                    {t(
                      s.kind === "managed"
                        ? "sources.managedHint"
                        : "sourceDetail.manualSnapshot",
                    )}
                  </p>
                )}
                <Feedback error={refresh.error} pending={refresh.isPending} />
                {owner && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => setEditing(true)}>
                      {t("sources.edit")}
                    </Button>
                    {s.kind === "subscription_url" && (
                      <>
                        <Button
                          variant="outline"
                          disabled={
                            s.status !== "active" ||
                            s.refresh_paused ||
                            importBusy ||
                            refresh.isPending ||
                            isSyncing(s)
                          }
                          onClick={() =>
                            refresh.mutate(
                              {
                                path: "/sources/" + s.id + "/refresh",
                                revision: s.revision,
                              },
                              { onSettled: () => void query.refetch() },
                            )
                          }
                        >
                          {t(
                            s.remote?.last_error ||
                              s.remote?.sync?.state === "cancelled"
                              ? "sourceSync.retry"
                              : "sources.refresh",
                          )}
                        </Button>
                        <Button
                          variant="outline"
                          disabled={
                            s.status !== "active" ||
                            s.refresh_paused ||
                            importBusy ||
                            refresh.isPending ||
                            isSyncing(s)
                          }
                          onClick={() => setChangingURL(true)}
                        >
                          {t("sources.changeURL")}
                        </Button>
                      </>
                    )}
                  </div>
                )}
                {s.kind === "subscription_url" && (
                  <p className="hint">{t("sourceDetail.allowanceUnknown")}</p>
                )}
                {owner && (
                  <>
                    {s.kind === "subscription_url" && (
                      <SourceImportSettings
                        source={s}
                        busy={importBusy}
                        onBusyChange={setImportBusy}
                        reload={query.refetch}
                      />
                    )}
                    <SourceLifecycleActions source={s} onDeleted={close} />
                    {s.kind !== "managed" && (
                      <ResourceRecordEditor
                        initial={s.record}
                        path={"/sources/" + s.id + "/record"}
                        revision={s.revision}
                        hint={t("sources.recordHint")}
                      />
                    )}
                  </>
                )}
                {(!owner || s.kind === "managed") && (
                  <section className="rounded-lg border p-4 grid gap-3">
                    <h2>{t("sources.record")}</h2>
                    <p className="hint">
                      {t(
                        s.kind === "managed"
                          ? "sources.managedRecordHint"
                          : "sources.recordHint",
                      )}
                    </p>
                    <ResourceRecordSummary record={s.record} />
                    {owner && s.kind === "managed" && s.managed_machine_id && (
                      <Button
                        asChild
                        variant="outline"
                        className="justify-self-start"
                      >
                        <Link
                          to={`/machines/${s.managed_machine_id}?tab=settings`}
                        >
                          {t("sources.manageServerRecord")}
                        </Link>
                      </Button>
                    )}
                    {s.record.notes && (
                      <p className="break-words">{s.record.notes}</p>
                    )}
                  </section>
                )}
              </TabsContent>
              <TabsContent value="nodes" className="mt-5">
                <SourceNodes source={s} owner={owner} />
              </TabsContent>
              {owner && (
                <>
                  <TabsContent value="sharing" className="grid gap-4 mt-5">
                    <SourceSharingSettings source={s} readReady={!query.isFetching && !query.isError} />
                  </TabsContent>
                  <TabsContent value="usage" className="mt-5">
                    <SourceUsage sourceId={s.id} embedded />
                  </TabsContent>
                  <TabsContent value="history" className="mt-5">
                    <SourceHistory source={s} />
                  </TabsContent>
                </>
              )}
            </Tabs>
            {using && (
              <UseSource sourceId={s.id} close={() => setUsing(false)} />
            )}
            {changingURL && (
              <ChangeURL source={s} close={() => setChangingURL(false)} />
            )}
          </>
        )}
      </QueryView>
    </ResourcePage>
  );
}
