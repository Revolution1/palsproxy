import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";
import { History, RefreshCw } from "lucide-react";
import {
  egressLogSchema,
  type egressChangeSchema,
  type z,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { formatErrorCode, formatNumber, siteDateTimeFormat } from "../../i18n";
import { Pager, QueryView } from "./common";
import { useCircleQuery } from "./hooks";

export function formatElapsed(ms: number, language: string) {
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: ms < 1000 ? "millisecond" : "second",
    maximumFractionDigits: 2,
  }).format(ms < 1000 ? ms : ms / 1000);
}

type Server = { id: string; name: string };
export function EgressLogs({ id, name }: Server) {
  const { t } = useTranslation();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={t("egress.logTitle", { name })}
        >
          <History aria-hidden />
          {t("egress.logs")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-all">
            {t("egress.logTitle", { name })}
          </DialogTitle>
          <DialogDescription>{t("egress.logHint")}</DialogDescription>
        </DialogHeader>
        <LogPage id={id} />
      </DialogContent>
    </Dialog>
  );
}
function LogPage({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const [cursor, setCursor] = useState("");
  const query = useCircleQuery(
    "/admin/refresh-egresses/" + id + "/logs",
    egressLogSchema,
    cursor,
  );
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {pathname !== "/admin/audit" && (
          <Button size="sm" variant="outline" asChild>
            <Link to={"/admin/audit?object=egress&resource_id=" + id}>
              {t("egress.changes")}
            </Link>
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto"
          disabled={query.isFetching}
          onClick={() => (cursor ? setCursor("") : void query.refetch())}
        >
          <RefreshCw aria-hidden />
          {t("egress.latest")}
        </Button>
      </div>
      <div
        key={cursor}
        className="max-h-[min(49dvh,30rem)] overflow-y-auto overscroll-contain text-sm"
        role="region"
        tabIndex={0}
        aria-label={t("egress.logs")}
      >
        <QueryView query={query} layout="form">
          {query.data?.items.length === 0 && (
            <p className="py-6 text-center text-muted-foreground">
              {t("egress.noLogs")}
            </p>
          )}
          <ol className="divide-y">
            {query.data?.items.map((row) => (
              <li
                key={row.seq}
                className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-x-4"
              >
                <time
                  className="text-xs leading-5 text-muted-foreground"
                  dateTime={new Date(row.at * 1000).toISOString()}
                >
                  {date.format(row.at * 1000)}
                </time>
                <div className="min-w-0 space-y-1">
                  <p
                    className={
                      row.error ? "text-error break-words" : "break-words"
                    }
                  >
                    {row.event === "fetch"
                      ? t(row.error ? "egress.fetchFailed" : "egress.fetchOK", {
                          duration: formatElapsed(
                            row.elapsed_ms!,
                            i18n.language,
                          ),
                        })
                      : t("egress.log." + row.event, { name: row.previous })}
                  </p>
                  {row.error && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {formatErrorCode(row.error)}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </QueryView>
      </div>
      <Pager
        cursor={cursor}
        next={query.data?.next_cursor}
        onChange={setCursor}
      />
    </>
  );
}

export function EgressChange({
  id,
  change,
  action,
  time,
}: {
  id: string;
  action: string;
  time: string;
  change: z.infer<typeof egressChangeSchema>;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <dt className="font-medium break-all">
          {t("circle.events." + action.replaceAll(".", "_"))} · {change.name}
          <span className="block text-xs text-muted-foreground font-normal">
            {time}
          </span>
        </dt>
        <dd>
          <EgressLogs id={id} name={change.name} />
        </dd>
      </div>
      {(["before", "after"] as const).map((key) => {
        const state = change[key];
        return (
          <div key={key}>
            <dt className="text-xs text-muted-foreground">
              {t("egress." + key)}
            </dt>
            <dd>
              {state
                ? [
                    t("egress.rank", { rank: formatNumber(state.priority) }),
                    t(
                      state.enabled ? "egress.enabledState" : "egress.disabled",
                    ),
                    t(state.paired ? "egress.paired" : "egress.unpaired"),
                  ].join(" · ")
                : t(key === "before" ? "egress.notAdded" : "egress.removed")}
            </dd>
          </div>
        );
      })}
    </div>
  );
}
