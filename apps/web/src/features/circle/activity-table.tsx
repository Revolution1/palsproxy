import { Fragment, useEffect, useState } from "react";
import { Check, ChevronDown, Copy, ListFilter } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { activitySchema, adminAuditSchema, z } from "@palsproxy/contracts";
import { formatErrorCode, siteDateTimeFormat } from "../../i18n";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { ActivityTarget } from "./activity-target";

type AuditEvent = z.infer<typeof adminAuditSchema>["items"][number];
type ActivityEvent =
  z.infer<typeof activitySchema>["items"][number] | AuditEvent;

const actions: Record<string, string> = {
  "source.sync_queued": "sync",
  "source.sync_succeeded": "sync",
  "source.sync_failed": "sync",
  "source.sync_cancelled": "sync",
  "source.refresh_failed": "refreshSource",
  "subscription.generation_requested": "recheck",
  "subscription.generation_succeeded": "recheck",
  "subscription.generation_failed": "recheck",
  "subscription.automatic_generation_succeeded": "automatic",
  "subscription.automatic_generation_failed": "automatic",
  "subscription.update_failed": "saveSubscription",
  "subscription.restore_failed": "restoreSubscription",
  "node.dns_operation_cancelled": "dns",
};
const tones = {
  failed: "error",
  succeeded: "success",
  queued: "info",
  cancelled: "secondary",
  recorded: "secondary",
} as const;

export function EventReference({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<"copied" | "failed">();
  useEffect(() => {
    if (state !== "copied") return;
    const timeout = setTimeout(() => setState(undefined), 2000);
    return () => clearTimeout(timeout);
  }, [state]);
  const Icon = state === "copied" ? Check : Copy;
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  return (
    <div className="event-reference">
      <code className="min-w-0 select-all break-all text-xs">{value}</code>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={copy}
        aria-label={t("activityView.copy", { label })}
        title={t("activityView.copy", { label })}
      >
        <Icon aria-hidden="true" />
      </Button>
      {state && (
        <span
          role="status"
          className={
            state === "copied" ? "sr-only" : "text-destructive text-xs"
          }
        >
          {t(state === "copied" ? "common.copied" : "activityView.copyFailed")}
        </span>
      )}
    </div>
  );
}

export function ActivityTable({
  items,
  audit,
  embedded,
  filterResource,
  filterActor,
  onDetail,
}: {
  items: ActivityEvent[];
  audit: boolean;
  embedded: boolean;
  filterResource?: (id: string) => void;
  filterActor?: (id: string) => void;
  onDetail: (event: AuditEvent) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState("");
  const year = siteDateTimeFormat(i18n.language, { year: "numeric" });
  const current = year.format(new Date());
  const timeOptions = {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  } as const;
  const short = siteDateTimeFormat(i18n.language, timeOptions);
  const full = siteDateTimeFormat(i18n.language, {
    ...timeOptions,
    year: "numeric",
  });
  return (
    <Table
      aria-label={t("listFilters.records")}
      className="activity-table table-fixed"
    >
      <TableHeader>
        <TableRow>
          <TableHead className="event-time">{t("circle.time")}</TableHead>
          <TableHead className="event-action">{t("circle.action")}</TableHead>
          {audit && (
            <TableHead className="event-actor">
              {t("activityView.actor")}
            </TableHead>
          )}
          {!embedded && (
            <TableHead className="event-object">
              {t(audit ? "adminAudit.object" : "activityView.target")}
            </TableHead>
          )}
          <TableHead className="event-result">
            {t("listFilters.result")}
          </TableHead>
          <TableHead className="event-tools text-right">
            {t("activityView.more")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((event) => {
          const expanded = open === event.id;
          const date = new Date(event.created_at);
          const action = actions[event.action];
          const error = event.error_code && formatErrorCode(event.error_code);
          const label = t(
            expanded ? "activityView.collapse" : "activityView.expand",
          );
          const actor = "actor_id" in event ? event.actor_id : null;
          return (
            <Fragment key={event.id}>
              <TableRow className="event-row" data-result={event.result}>
                <TableCell className="event-time text-muted-foreground tabular-nums">
                  <time title={full.format(date)} dateTime={event.created_at}>
                    {year.format(date) === current
                      ? short.format(date)
                      : full.format(date)}
                  </time>
                </TableCell>
                <TableCell className="event-action">
                  <span className="font-medium">
                    {action
                      ? t("activityView." + action)
                      : t(
                          "circle.events." + event.action.replaceAll(".", "_"),
                          { defaultValue: event.action },
                        )}
                  </span>
                  {error && (
                    <div className="mt-1 text-error text-[12px] leading-4">
                      {error}
                    </div>
                  )}
                </TableCell>
                {"actor_id" in event && (
                  <TableCell className="event-actor">
                    <div className="flex items-center gap-1">
                      <span
                        className="truncate"
                        title={event.actor_name ?? actor ?? undefined}
                      >
                        {event.actor_name ?? actor ?? t("adminAudit.system")}
                      </span>
                      {actor && filterActor && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          title={t("adminAudit.onlyActor")}
                          aria-label={t("adminAudit.onlyActor")}
                          onClick={() => filterActor(actor)}
                        >
                          <ListFilter aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                )}
                {!embedded && (
                  <TableCell className="event-object">
                    {audit ? (
                      <>
                        {"egress_change" in event && event.egress_change && (
                          <span className="block truncate" title={event.egress_change.name}>{event.egress_change.name}</span>
                        )}
                        <code className="block truncate text-xs" title={event.resource_id}>
                          {event.resource_id}
                        </code>
                      </>
                    ) : (
                      <ActivityTarget target={event.target} action={event.action} />
                    )}
                  </TableCell>
                )}
                <TableCell className="event-result">
                  <StatusBadge tone={tones[event.result]}>
                    {t("activityView.results." + event.result)}
                  </StatusBadge>
                </TableCell>
                <TableCell className="event-tools">
                  <div className="flex justify-end items-center gap-1">
                    {filterResource && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="event-only text-muted-foreground"
                        title={t("activityView.onlyObject")}
                        aria-label={t("activityView.onlyObject")}
                        onClick={() => filterResource(event.resource_id)}
                      >
                        <ListFilter aria-hidden="true" />
                        <span>{t("activityView.onlyObject")}</span>
                      </Button>
                    )}
                    {"actor_id" in event ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className={event.result === "failed" ? "text-error" : undefined}
                        onClick={() => onDetail(event)}
                      >
                        {t("adminAudit.details")}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className={event.result === "failed" ? "text-error" : undefined}
                        aria-expanded={expanded}
                        title={label}
                        aria-label={label}
                        onClick={() => setOpen(expanded ? "" : event.id)}
                      >
                        <ChevronDown
                          aria-hidden="true"
                          className={expanded ? "rotate-180" : ""}
                        />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
              {expanded && !audit && (
                <TableRow className="event-extra bg-muted/40">
                  <TableCell colSpan={embedded ? 4 : 5}>
                    <dl className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
                      {event.target?.name && (
                        <div>
                          <dt className="sr-only">
                            {t("activityView.target")}
                          </dt>
                          <dd className="break-all">{event.target.name}</dd>
                        </div>
                      )}
                      {(
                        [
                          ["activityView.taskReference", event.id],
                          ["activityView.resource", event.resource_id],
                        ] as const
                      ).map(([key, value]) => (
                        <div
                          key={key}
                          className="flex min-w-0 items-center gap-2"
                        >
                          <dt className="shrink-0 text-muted-foreground">
                            {t(key)}
                          </dt>
                          <dd className="min-w-0">
                            <EventReference label={t(key)} value={value} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
