import { ChevronDown, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  activityObjectSchema,
  activityResultSchema,
  activitySchema,
  adminAuditSchema,
  z,
} from "@palsproxy/contracts";
import { ListFilters, FilterSelect } from "../../components/list-filters";
import { Button } from "../../components/ui/button";
import { Heading, Modal } from "../../components/ui/common";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { Input } from "../../components/ui/input";
import { formatNumber, siteDateTimeFormat } from "../../i18n";
import { useSearchUpdate } from "../../lib/use-search-update";
import { ActivityTable, EventReference } from "./activity-table";
import { EgressChange } from "./egress-history";
import { AuditMemberFilter } from "./audit-member-filter";
import { QueryView, Pager, queryAccessDenied } from "./common";
import { useCircleQuery } from "./hooks";

export function Activity({
  audit = false,
  resourceId,
  embedded = false,
  description,
}: {
  audit?: boolean;
  resourceId?: string;
  embedded?: boolean;
  description?: string;
} = {}) {
  const { t, i18n } = useTranslation();
  const rangeTime = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  function formatBound(value: string | null) {
    return value && Number.isFinite(Date.parse(value))
      ? rangeTime.format(new Date(value))
      : "—";
  }
  const [detail, setDetail] = useState<
    z.infer<typeof adminAuditSchema>["items"][number] | null
  >(null);
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("cursor") ?? "";
  const filters = new URLSearchParams();
  const filterKeys = [
    "object",
    "resource_id",
    "from",
    "to",
    "result",
    ...(audit ? ["actor_id"] : []),
  ];
  for (const key of filterKeys)
    if (search.has(key)) filters.set(key, search.get(key)!);
  const filtered = filters.size > 0 || !!cursor || search.has("period");
  if (resourceId) {
    filters.set("resource_id", resourceId);
    filters.delete("object");
  }
  const query = useCircleQuery(
    (audit ? "/admin/audit?" : "/activity?") + filters,
    z.union([adminAuditSchema, activitySchema]),
    cursor,
  );
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (denied) setDetail(null);
  }, [denied]);
  const setFilter = (key: string, value: string) =>
    updateSearch((next) => {
      if (value) next.set(key, value);
      else next.delete(key);
      if (key === "object") next.delete("resource_id");
      if (key !== "cursor") next.delete("cursor");
    });
  const setPeriod = (period: string, refresh = false) =>
    updateSearch((next) => {
      next.delete("cursor");
      if (period === "all") {
        for (const key of ["period", "from", "to"]) next.delete(key);
      } else {
        const end = new Date();
        next.set("period", period);
        next.set(
          "from",
          new Date(end.getTime() - Number(period) * 86400000).toISOString(),
        );
        next.set("to", end.toISOString());
      }
    }, refresh);
  const period = search.get("period");
  const resource = search.get("resource_id");
  const visibleName =
    !query.isError &&
    query.data?.items.find(
      (event) => event.resource_id === resource && event.target?.name,
    )?.target?.name;
  function refresh() {
    if (period && ["1", "7", "30"].includes(period)) setPeriod(period, true);
    else if (cursor) setFilter("cursor", "");
    else void query.refetch();
  }
  return (
    <div
      className="activity-view space-y-4"
      data-audit={audit}
      data-embedded={embedded}
    >
      {embedded ? (
        <p className="text-sm text-muted-foreground">
          {description ?? t("machineDetail.eventsHint")}
        </p>
      ) : (
        <Heading
          title={t(audit ? "adminAudit.title" : "circle.activity")}
          help={t("activityView.targetHint")}
          description={t(
            audit ? "adminAudit.description" : "activityView.description",
          )}
        />
      )}
      <section className="panel activity-panel">
        <ListFilters
          className="activity-filters"
          onClear={
            filtered
              ? () =>
                  updateSearch((next) => {
                    for (const key of [...filterKeys, "period", "cursor"])
                      next.delete(key);
                  })
              : undefined
          }
        >
          {audit && (
            <AuditMemberFilter
              id={search.get("actor_id") ?? ""}
              onChange={(id) => setFilter("actor_id", id)}
            />
          )}
          {!resourceId && (
            <FilterSelect
              label={t("activityView.object")}
              value={search.get("object") || "all"}
              onChange={(event) =>
                setFilter(
                  "object",
                  event.target.value === "all" ? "" : event.target.value,
                )
              }
              className="sm:w-48"
            >
              <option value="all">{t("activityView.allObjects")}</option>
              {activityObjectSchema.options.map((object) => (
                <option key={object} value={object}>
                  {t("activityView.objects." + object)}
                </option>
              ))}
            </FilterSelect>
          )}
          <FilterSelect
            label={t("activityView.period")}
            value={
              search.get("period") ||
              (search.has("from") || search.has("to") ? "custom" : "all")
            }
            onChange={(event) => setPeriod(event.target.value)}
            className="sm:w-44"
          >
            <option value="all">{t("activityView.allTime")}</option>
            {[1, 7, 30].map((days) => (
              <option key={days} value={String(days)}>
                {t("activityView.days", { count: days })}
              </option>
            ))}
            <option value="custom" disabled>
              {t("activityView.custom")}
            </option>
          </FilterSelect>
          <FilterSelect
            label={t("listFilters.result")}
            help={t("activityView.resultHint")}
            className="sm:w-44"
            value={search.get("result") || "all"}
            onChange={(e) =>
              setFilter(
                "result",
                e.target.value === "all" ? "" : e.target.value,
              )
            }
          >
            <option value="all">{t("adminAudit.allResults")}</option>
            {activityResultSchema.options.map((result) => (
              <option key={result} value={result}>
                {t("activityView.results." + result)}
              </option>
            ))}
          </FilterSelect>
          {audit && (
            <Collapsible className="min-w-0 max-w-full self-end">
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="[&[aria-expanded=true]>svg]:rotate-180"
                >
                  {t("listFilters.byId")} <ChevronDown aria-hidden="true" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2">
                <form
                  className="flex max-w-md gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = new FormData(event.currentTarget).get(
                      "actor_id",
                    );
                    setFilter("actor_id", String(value ?? "").trim());
                  }}
                >
                  <Input
                    key={search.get("actor_id") ?? ""}
                    name="actor_id"
                    aria-label={t("adminAudit.actor")}
                    placeholder={t("adminAudit.actor")}
                    className="min-w-0"
                    defaultValue={search.get("actor_id") ?? ""}
                  />
                  <Button type="submit" variant="outline">
                    {t("adminAudit.filter")}
                  </Button>
                </form>
              </CollapsibleContent>
            </Collapsible>
          )}
          <Button
            type="button"
            variant="outline"
            className="activity-refresh"
            onClick={refresh}
            disabled={query.isFetching}
          >
            <RefreshCw
              aria-hidden="true"
              className={query.isFetching ? "motion-safe:animate-spin" : ""}
            />
            {t("activityView.refresh")}
          </Button>
        </ListFilters>
        {((!resourceId && resource) ||
          search.has("from") ||
          search.has("to")) && (
          <div className="activity-applied flex flex-wrap items-center gap-x-3 gap-y-1">
            {!resourceId && resource && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                className="min-w-0 max-w-full"
                title={resource}
                aria-label={t("activityView.removeObject")}
                onClick={() => setFilter("resource_id", "")}
              >
                {t("activityView.only")}{" "}
                <span className="truncate">{visibleName || resource}</span>
                <X aria-hidden="true" />
              </Button>
            )}
            {(search.has("from") || search.has("to")) && (
              <p className="m-0! text-xs text-muted-foreground">
                {t("activityView.range", {
                  from: formatBound(search.get("from")),
                  to: formatBound(search.get("to")),
                })}
              </p>
            )}
          </div>
        )}
        <QueryView query={query}>
          {!query.isError && !!query.data?.items.length && (
            <ActivityTable
              key={query.data.items[0].id + filters.toString()}
              items={query.data.items}
              audit={audit}
              embedded={embedded}
              filterResource={
                resourceId || resource
                  ? undefined
                  : (id) => setFilter("resource_id", id)
              }
              filterActor={
                search.has("actor_id")
                  ? undefined
                  : (id) => setFilter("actor_id", id)
              }
              onDetail={setDetail}
            />
          )}
          {!query.isError && !query.data?.items.length && (
            <p
              role="status"
              className="px-4 py-6 text-sm text-muted-foreground"
            >
              {t(filtered ? "activityView.noMatches" : "activityView.empty")}
            </p>
          )}
          {(cursor || query.data?.next_cursor) && (
            <div className="px-4 pb-4">
              <Pager
                cursor={cursor}
                next={query.isError ? null : query.data?.next_cursor}
                onChange={(value) => setFilter("cursor", value)}
              />
            </div>
          )}
        </QueryView>
      </section>
      <Modal
        presentation="drawer"
        title={t("adminAudit.details")}
        description={t("adminAudit.safeDetails")}
        open={!!detail && !denied}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        {detail && !denied && (
          <dl className="grid gap-4 text-sm">
            {detail.egress_change && (
              <EgressChange
                id={detail.resource_id}
                change={detail.egress_change}
                action={detail.action}
                time={rangeTime.format(new Date(detail.created_at))}
              />
            )}
            {(
              [
                ["event", detail.id],
                [
                  "actor",
                  detail.actor_name
                    ? `${detail.actor_name} (${detail.actor_id})`
                    : detail.actor_id,
                ],
                ["object", detail.resource_id],
                ["action", detail.action],
                ["request", detail.request_id],
                ["task", detail.task_id],
                [
                  "revision",
                  detail.resource_revision === null
                    ? null
                    : formatNumber(detail.resource_revision),
                ],
                ["error", detail.error_code],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted-foreground">
                  {t("adminAudit." + label)}
                </dt>
                <dd className="mt-1 break-all select-all">
                  {value &&
                  ["event", "object", "request", "task"].includes(label) ? (
                    <EventReference
                      label={t("adminAudit." + label)}
                      value={value}
                    />
                  ) : (
                    (value ?? t("adminAudit.unrecorded"))
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </div>
  );
}
