import { useEffect, useState } from "react";
import { Input } from "../../components/ui/input";
import { Modal } from "../../components/ui/common";
import {
  adminAuditSchema,
  activityResultSchema,
  z,
} from "@palsproxy/contracts";
import { formatErrorCode } from "../../i18n";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../components/ui/collapsible";
import { AuditMemberFilter } from "./audit-member-filter";
import { ActivityTarget } from "./activity-target";
import { useTranslation } from "react-i18next";
import { activitySchema, activityObjectSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView, Pager, queryAccessDenied } from "./common";
import { Heading } from "../../components/ui/common";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import { useSearchUpdate } from "../../lib/use-search-update";
import { formatDate, formatNumber } from "../../i18n";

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
  const { t } = useTranslation();
  const [detail, setDetail] = useState<
    z.infer<typeof adminAuditSchema>["items"][number] | null
  >(null);
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("cursor") ?? "";
  const filters = new URLSearchParams();
  for (const key of [
    "object",
    "resource_id",
    "from",
    "to",
    ...(audit ? ["actor_id", "result"] : []),
  ])
    if (search.has(key)) filters.set(key, search.get(key)!);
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
      if (key !== "cursor") next.delete("cursor");
    });
  const setPeriod = (period: string) =>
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
    });
  return (
    <div className="space-y-6">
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
      <section className="panel grid gap-5">
        <div className="flex flex-wrap items-center gap-3">
          {audit && (
            <>
              <AuditMemberFilter
                id={search.get("actor_id") ?? ""}
                onChange={(id) => setFilter("actor_id", id)}
              />
              <SelectField
                aria-label={t("activityView.result")}
                className="w-full sm:w-48"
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
              </SelectField>
            </>
          )}
          {!resourceId && (
            <SelectField
              aria-label={t("activityView.object")}
              value={search.get("object") || "all"}
              onChange={(event) =>
                setFilter(
                  "object",
                  event.target.value === "all" ? "" : event.target.value,
                )
              }
              className="w-full sm:w-52"
            >
              <option value="all">{t("activityView.allObjects")}</option>
              {activityObjectSchema.options.map((object) => (
                <option key={object} value={object}>
                  {t("activityView.objects." + object)}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField
            aria-label={t("activityView.period")}
            value={
              search.get("period") ||
              (search.has("from") || search.has("to") ? "custom" : "all")
            }
            onChange={(event) => setPeriod(event.target.value)}
            className="w-full sm:w-48"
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
          </SelectField>
          <Button
            variant="ghost"
            disabled={!filters.size && !cursor}
            onClick={() =>
              updateSearch((next) => {
                for (const key of [
                  "object",
                  "resource_id",
                  "period",
                  "from",
                  "to",
                  "cursor",
                ])
                  next.delete(key);
              })
            }
          >
            {t("activityView.clear")}
          </Button>
          <HelpTip label={t("activityView.result")}>
            {t("activityView.resultHint")}
          </HelpTip>
        </div>
        {(search.has("from") || search.has("to")) && (
          <p className="m-0! text-sm text-muted-foreground">
            {t("activityView.range", {
              from:
                search.get("from") &&
                Number.isFinite(Date.parse(search.get("from")!))
                  ? formatDate(Date.parse(search.get("from")!) / 1000)
                  : "—",
              to:
                search.get("to") &&
                Number.isFinite(Date.parse(search.get("to")!))
                  ? formatDate(Date.parse(search.get("to")!) / 1000)
                  : "—",
            })}
          </p>
        )}
        {!resourceId && search.has("resource_id") && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{t("activityView.resource")}</span>
            <code className="break-all">{search.get("resource_id")}</code>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilter("resource_id", "")}
            >
              {t("activityView.removeObject")}
            </Button>
          </div>
        )}
        {audit && (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm">{t("adminAudit.actor")}</Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              <form className="flex max-w-md gap-2" onSubmit={(event) => {
                event.preventDefault();
                const value = new FormData(event.currentTarget).get("actor_id");
                setFilter("actor_id", String(value ?? "").trim());
              }}>
                <Input
                  key={search.get("actor_id") ?? ""}
                  name="actor_id"
                  aria-label={t("adminAudit.actor")}
                  placeholder={t("adminAudit.actor")}
                  className="min-w-0"
                  defaultValue={search.get("actor_id") ?? ""}
                />
                <Button type="submit" variant="outline">{t("adminAudit.filter")}</Button>
              </form>
            </CollapsibleContent>
          </Collapsible>
        )}
        <QueryView query={query}>
          <ol className="m-0! grid list-none divide-y divide-border p-0!">
            {!query.isError &&
              query.data?.items.map((event) => (
                <li
                  key={event.id}
                  className="grid gap-2 py-5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 grid gap-2">
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-medium">
                        {t(
                          "circle.events." + event.action.replaceAll(".", "_"),
                          {
                            defaultValue: event.action,
                          },
                        )}
                      </span>
                      <Badge
                        className="w-fit shrink-0"
                        variant={
                          event.result === "failed"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {t("activityView.results." + event.result)}
                      </Badge>
                    </div>
                    {audit && "actor_id" in event && (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span>
                          {event.actor_name ??
                            event.actor_id ??
                            t("adminAudit.system")}
                        </span>
                        {event.actor_id && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setFilter("actor_id", event.actor_id!)
                            }
                          >
                            {t("adminAudit.onlyActor")}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetail(event)}
                        >
                          {t("adminAudit.details")}
                        </Button>
                      </div>
                    )}
                    <time
                      className="text-sm text-muted-foreground"
                      dateTime={event.created_at}
                    >
                      {formatDate(Date.parse(event.created_at) / 1000)}
                    </time>
                    {event.error_code && (
                      <div className="space-y-1 text-muted-foreground">
                        <p className="text-sm">
                          {formatErrorCode(event.error_code)}
                        </p>
                        <p className="text-xs">
                          {t("activityView.taskReference")}{" "}
                          <code className="select-all break-all">
                            {event.id}
                          </code>
                        </p>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {audit ? (
                        <span>
                          {t("adminAudit.object")}:{" "}
                          <code className="break-all">{event.resource_id}</code>
                        </span>
                      ) : (
                        <ActivityTarget
                          target={event.target}
                          resourceId={event.resource_id}
                        />
                      )}
                      {!resourceId && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setFilter("resource_id", event.resource_id)
                          }
                        >
                          {t("activityView.onlyObject")}
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
          </ol>
          {!query.isError && !query.data?.items.length && (
            <p role="status" className="text-sm text-muted-foreground">
              {t(
                filters.size ? "activityView.noMatches" : "activityView.empty",
              )}
            </p>
          )}
          <Pager
            cursor={cursor}
            next={query.isError ? null : query.data?.next_cursor}
            onChange={(value) => setFilter("cursor", value)}
          />
        </QueryView>
      </section>
      <Modal
        title={t("adminAudit.details")}
        description={t("adminAudit.safeDetails")}
        open={!!detail && !denied}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        {detail && !denied && (
          <dl className="grid gap-4 text-sm">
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
                  {value ?? t("adminAudit.unrecorded")}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </div>
  );
}
