import { useContext, useEffect, useState } from "react";
import {
  Archive,
  ChartNoAxesColumn,
  History,
  Layers,
  LayoutDashboard,
  Link2,
  Network,
  Pencil,
  RefreshCw,
  UserRound,
  ChevronDown,
  NotebookPen,
  PauseCircle,
  LockKeyhole,
  ShieldAlert,
  UsersRound,
  Route,
  Settings2,
} from "lucide-react";
import { Availability, sourceState } from "./availability";
import {
  LinkedSubscriptions,
  MoreLinks,
  useLinkedSubscriptions,
} from "./linked-subscriptions";
import { SourceRefreshStatus } from "./refresh-fields";
import { DropdownMenuItem } from "../../components/ui/dropdown-menu";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  routeDestinationText,
  sourceSchema,
  okSchema,
} from "@palsproxy/contracts";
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { ResourceRecordSummary } from "../../components/resource-record-summary";
import { ResourceRecordEditor } from "../../components/resource-record-editor";
import { PasteUpdate } from "./paste-update";
import { SourceNodes } from "./nodes";
import { SourceSyncStatus, isSyncing, syncPollInterval } from "./sync-status";
import { SourceLifecycleActions } from "./lifecycle";
import { SourceImportSettings } from "./import-settings";
import { SourceEditor, ChangeURL } from "./editor";
import { SourceSharingSettings } from "./sharing";
import { UpstreamUsage } from "./upstream-usage";
import { TrafficPanel } from "../traffic";
import { SourceUsage } from "./usage";
import { SourceHistory } from "./history";
import { UseSource } from "./use-source";
import { formatNumber } from "../../i18n";
import { ApiError } from "../../lib/api";

const sourceTabs = {
  overview: LayoutDashboard,
  nodes: Network,
  sharing: UsersRound,
  usage: ChartNoAxesColumn,
  history: History,
} as const;

export function SourceDetail({ id, close }: { id: string; close: () => void }) {
  const { t } = useTranslation(),
    actor = useContext(ActorContext),
    [params, setParams] = useSearchParams();
  const query = useCircleQuery(
      "/sources/" + id,
      sourceSchema,
      "",
      syncPollInterval,
    ),
    s = queryAccessDenied(query) ? undefined : query.data,
    owner = s?.owner_id === actor;
  const [editing, setEditing] = useState(false),
    [updating, setUpdating] = useState(false),
    [updated, setUpdated] = useState<number | null>(null),
    [importBusy, setImportBusy] = useState(false),
    [using, setUsing] = useState<"choose" | "existing" | null>(null),
    [changingURL, setChangingURL] = useState(false),
    refresh = useCircleCommand(okSchema);
  const links = useLinkedSubscriptions(!!s);
  const created = useLocation().state?.created === id;
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (!denied) return;
    setEditing(false);
    setUpdating(false);
    setUsing(null);
    setChangingURL(false);
  }, [denied]);
  const raw = params.get("tab") ?? "overview",
    tab = raw === "limits" ? "sharing" : raw === "updates" ? "history" : raw;
  const allowed: (keyof typeof sourceTabs)[] = [
    "overview",
    "nodes",
    ...(owner
      ? (["sharing", "usage", "history"] as const)
      : s?.kind === "managed"
        ? (["usage"] as const)
        : []),
  ];
  if (editing && s)
    return (
      <SourceEditor
        source={s}
        readReady={!query.isError && !query.isFetching}
        readFeedback={
          <QueryView query={query} layout="detail">
            {null}
          </QueryView>
        }
        close={() => setEditing(false)}
      />
    );
  return (
    <ResourcePage
      backTo="/sources"
      onBack={close}
      title={s?.name ?? t("shell.sourceDetail")}
      description={t(!s || owner ? "sourceDetail.hint" : "libraryUX.friend", {
        name: s?.owner_name ?? s?.owner_id,
      })}
      titleMeta={
        s && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                s.sharing.visibility === "private" ? "outline" : "purpose"
              }
            >
              {s.sharing.visibility === "private" ? (
                <LockKeyhole aria-hidden="true" />
              ) : (
                <UsersRound aria-hidden="true" />
              )}
              {t("sources." + s.sharing.visibility)}
            </Badge>
            <Availability source={s} />
          </div>
        )
      }
      action={
        s && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={!sourceState(s).usable}
              onClick={() => setUsing("choose")}
            >
              <Layers aria-hidden />
              {t("shell.useSource")}
            </Button>
            {owner && s.kind === "manual" && (
              <Button
                variant="outline"
                disabled={s.status !== "active"}
                onClick={() => {
                  setUpdated(null);
                  setUpdating(true);
                }}
              >
                <RefreshCw aria-hidden="true" />
                {t("pasteUpdate.title")}
              </Button>
            )}
            {owner && s.kind === "subscription_url" && (
              <Button
                variant="outline"
                disabled={
                  s.status !== "active" ||
                  s.refresh_paused ||
                  importBusy ||
                  refresh.isPending ||
                  s.remote?.sync?.state === "running"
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
                <RefreshCw
                  aria-hidden="true"
                  className={
                    refresh.isPending ? "motion-safe:animate-spin" : undefined
                  }
                />
                {t(
                  s.remote?.last_error || s.remote?.sync?.state === "cancelled"
                    ? "sourceSync.retry"
                    : "sources.refresh",
                )}
              </Button>
            )}
            {owner && (
              <SourceLifecycleActions source={s} onDeleted={close}>
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <Pencil aria-hidden />
                  {t("sources.edit")}
                </DropdownMenuItem>
                {s.kind === "subscription_url" && (
                  <DropdownMenuItem
                    disabled={
                      s.status !== "active" ||
                      s.refresh_paused ||
                      importBusy ||
                      refresh.isPending ||
                      isSyncing(s)
                    }
                    onSelect={() => setChangingURL(true)}
                  >
                    <Link2 aria-hidden />
                    {t("sources.changeURL")}
                  </DropdownMenuItem>
                )}
              </SourceLifecycleActions>
            )}
          </div>
        )
      }
    >
      <QueryView query={query} layout="detail">
        {s && (
          <>
            {updated === s.revision && (
              <p role="status" className="mb-4 text-sm">
                {t("pasteUpdate.saved", { total: formatNumber(s.nodes.length) })}
              </p>
            )}
            {(s.status === "archived" ||
              s.distribution_paused ||
              s.refresh_paused) && (
              <p
                role="status"
                className="mb-4 flex items-start gap-2 text-sm leading-relaxed"
              >
                {s.status === "archived" ? (
                  <Archive
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  />
                ) : (
                  <PauseCircle
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-warning"
                  />
                )}
                {t(
                  s.status === "archived"
                    ? "sourceDetail.statusArchived"
                    : s.distribution_paused
                      ? "sourceDetail.statusPaused"
                      : "sourceDetail.statusRefreshPaused",
                )}
              </p>
            )}
            {s.managed_ready === false && (
              <div
                role="status"
                className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground"
              >
                <p>
                  {t(
                    owner
                      ? "sourceLibrary.managedOwnerHint"
                      : "sourceLibrary.managedMemberHint",
                  )}
                </p>
                {owner && s.managed_machine_id && (
                  <Link
                    className="font-medium text-foreground underline underline-offset-4"
                    to={`/machines/${s.managed_machine_id}`}
                  >
                    {t("sourceLibrary.managedOpenServer")}
                  </Link>
                )}
              </div>
            )}
            {owner && s.governance && s.governance.state !== "clear" && (
              <aside
                className="mb-5 rounded-lg border bg-muted/30 p-4 space-y-2"
                role="status"
              >
                <Badge
                  variant={
                    s.governance.state === "quarantined"
                      ? "destructive"
                      : "warning"
                  }
                >
                  <ShieldAlert aria-hidden="true" />
                  {t("governance.states." + s.governance.state)}
                </Badge>
                <p className="whitespace-pre-wrap break-words">
                  {s.governance.reason}
                </p>
                <p>
                  {t(
                    s.governance.state === "quarantined"
                      ? "governance.ownerQuarantined"
                      : s.kind === "subscription_url"
                        ? "governance.ownerURLReview"
                        : "governance.ownerReview",
                  )}
                </p>
              </aside>
            )}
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
              <TabsList variant="line" aria-label={s.name}>
                {allowed.map((name) => {
                  const Icon = sourceTabs[name];
                  return (
                    <TabsTrigger key={name} value={name}>
                      <Icon aria-hidden="true" />
                      {t("sourceDetail." + name)}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
              {!allowed.some((value) => value === tab) && (
                <p role="status" className="py-5">
                  {t("sourceDetail.unavailableTab")}
                </p>
              )}
              <TabsContent value="overview" className="grid gap-4">
                {created && sourceState(s).usable && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center gap-3 rounded-lg bg-info-soft p-3 text-sm"
                  >
                    <strong className="mr-auto">
                      {t("libraryUX.created", { count: s.nodes.length })}
                    </strong>
                    <Button asChild size="sm">
                      <Link to={"/subscriptions/new?source=" + s.id}>
                        {t("subscriptions.create")}
                      </Link>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setUsing("existing")}
                    >
                      {t("sourceLibrary.addExisting")}
                    </Button>
                  </div>
                )}
                <dl className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2 xl:grid-cols-4">
                  {(
                    [
                      [
                        Network,
                        t("sourceDetail.count"),
                        formatNumber(s.nodes.length),
                      ],
                      [
                        Layers,
                        t("sources.kind"),
                        t(
                          s.kind === "manual"
                            ? "listFilters.manual"
                            : s.kind === "managed"
                              ? "sources.managed"
                              : "listFilters.upstream",
                        ),
                      ],
                      [
                        UserRound,
                        t("sourceDetail.owner"),
                        owner
                          ? t("sourceDetail.you")
                          : (s.owner_name ?? s.owner_id),
                      ],
                    ] as const
                  ).map(([Icon, label, value]) => (
                    <div key={label} className="grid min-w-0 gap-1">
                      <dt className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <Icon aria-hidden="true" className="size-4 text-info" />
                        {label}
                      </dt>
                      <dd className="m-0! break-words font-semibold tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                  <div className="grid min-w-0 gap-1">
                    <dt className="text-xs font-medium text-muted-foreground">
                      {t("libraryUX.linked")}
                    </dt>
                    <dd className="m-0! text-sm">
                      <LinkedSubscriptions id={s.id} links={links} />
                      <MoreLinks links={links} />
                    </dd>
                  </div>
                </dl>
                {!owner && !!s.nodes.length && (
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <strong>{t("sourceDetail.nodes")}</strong>
                    {s.nodes
                      .slice(0, 4)
                      .map((n) => n.name)
                      .join(" · ")}
                    <Link
                      className="text-info! hover:underline"
                      to={"?tab=nodes"}
                    >
                      {t("libraryUX.allNodes")}
                    </Link>
                  </div>
                )}
                {!!s.purposes?.length && (
                  <section className="grid gap-2">
                    <h3 className="flex items-center gap-2 font-medium">
                      <Route
                        aria-hidden="true"
                        className="size-4 text-muted-foreground"
                      />
                      {t("sourceDetail.purposes")}
                    </h3>
                    <ul className="divide-y rounded-lg border px-3">
                      {s.purposes.map((rule) => (
                        <li
                          key={routeDestinationText(rule)}
                          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"
                        >
                          <strong className="break-all">{rule.name}</strong>
                          <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-1.5">
                            <span className="text-xs text-muted-foreground">
                              {t(
                                "sourceDetail.destinationKind." +
                                  ("suffix" in rule
                                    ? "suffix"
                                    : "cidr" in rule
                                      ? "cidr"
                                      : "hostname"),
                              )}
                            </span>
                            <code className="break-all">
                              {routeDestinationText(rule)}
                            </code>
                          </span>
                          <span className="text-muted-foreground">
                            {rule.tag
                              ? t("sourceDetail.purposeTag", { tag: rule.tag })
                              : t("sourceDetail.allPurposeNodes")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <div className="grid items-start gap-4 rounded-lg border p-4 lg:grid-cols-2">
                  <div className="grid gap-2">
                    {s.remote ? (
                      <SourceSyncStatus
                        source={s}
                        refreshing={refresh.isPending}
                      />
                    ) : (
                      <p className="hint">
                        {t(
                          s.kind === "managed"
                            ? "sources.managedHint"
                            : owner ? "sourceDetail.manualSnapshot" : "pasteUpdate.readOnly",
                        )}
                      </p>
                    )}
                    <Feedback
                      error={refresh.error}
                      messageVisibleElsewhere={
                        refresh.error instanceof ApiError &&
                        refresh.error.upstreamStatus !== undefined &&
                        s.remote?.last_error ===
                          `source_http_${refresh.error.upstreamStatus}`
                      }
                    />
                  </div>
                  {s.remote && <SourceRefreshStatus source={s} />}
                </div>
                <UpstreamUsage source={s} />
                {owner && (
                  <>
                    {s.kind !== "managed" && (
                      <h3 className="font-semibold">
                        {t("libraryUX.settings")}
                      </h3>
                    )}
                    {s.kind === "subscription_url" && (
                      <Collapsible>
                        <CollapsibleTrigger asChild>
                          <Button
                            variant="outline"
                            type="button"
                            className="group"
                          >
                            <Settings2 aria-hidden="true" />
                            {t("sourceImport.title")}
                            <ChevronDown
                              aria-hidden="true"
                              className="group-data-[state=open]:rotate-180"
                            />
                          </Button>
                        </CollapsibleTrigger>
                        <CollapsibleContent
                          forceMount
                          className="pt-4 data-[state=closed]:hidden"
                        >
                          <SourceImportSettings
                            source={s}
                            busy={importBusy}
                            onBusyChange={setImportBusy}
                            reload={query.refetch}
                          />
                        </CollapsibleContent>
                      </Collapsible>
                    )}
                    {s.kind !== "managed" && (
                      <Collapsible>
                        <CollapsibleTrigger asChild>
                          <Button
                            variant="ghost"
                            type="button"
                            className="group text-muted-foreground"
                          >
                            <NotebookPen aria-hidden="true" />
                            {t("sources.record")}
                            <ChevronDown
                              aria-hidden="true"
                              className="group-data-[state=open]:rotate-180"
                            />
                          </Button>
                        </CollapsibleTrigger>
                        <CollapsibleContent
                          forceMount
                          className="pt-4 data-[state=closed]:hidden"
                        >
                          <ResourceRecordEditor remote={s.kind==="subscription_url"}
                            initial={s.record}
                            path={"/sources/" + s.id + "/record"}
                            revision={s.revision}
                            hint={t("sources.recordHint")}
                          />
                        </CollapsibleContent>
                      </Collapsible>
                    )}
                  </>
                )}
                {((owner && s.kind === "managed") ||
                  (!owner &&
                    (s.record?.notes ||
                      s.record?.monthly_cost != null ||
                      s.record?.monthly_traffic_gb != null ||
                      s.record?.reset_day != null))) && (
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
              <TabsContent value="nodes">
                <SourceNodes source={s} owner={owner} />
              </TabsContent>
              {(owner || s.kind === "managed") && (
                <TabsContent value="usage" className="space-y-6">
                  {s.kind === "managed" && (
                    <TrafficPanel target={"source_id=" + s.id} />
                  )}
                  {owner && <SourceUsage sourceId={s.id} />}
                </TabsContent>
              )}
              {owner && (
                <>
                  <TabsContent value="sharing" className="grid gap-4">
                    <SourceSharingSettings
                      source={s}
                      readReady={!query.isFetching && !query.isError}
                    />
                  </TabsContent>

                  <TabsContent value="history">
                    <SourceHistory source={s} />
                  </TabsContent>
                </>
              )}
            </Tabs>
            {updating && owner && s.kind === "manual" && (
              <PasteUpdate
                key={s.id}
                source={s}
                close={() => setUpdating(false)}
                saved={(revision) => {
                  setUpdating(false);
                  setUpdated(revision);
                }}
              />
            )}
            {using && (
              <UseSource
                sources={[s]}
                existingOnly={using === "existing"}
                close={() => setUsing(null)}
              />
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
