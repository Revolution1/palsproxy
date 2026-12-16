import { siteDateTimeFormat } from "../../i18n";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { nodeHealthSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import {
  Archive,
  CircleDashed,
  CircleHelp,
  ClockAlert,
  Globe,
  Info,
  Minus,
  PauseCircle,
  RefreshCw,
  ServerCog,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import {
  StatusBadge,
  statusIcon,
  statusText,
  type StatusTone,
} from "../../components/status-badge";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
import { useMachineClock } from "./clock";

const layerStyles = {
  reported: { tone: "success" },
  pending: { tone: "info" },
  failed: { tone: "error" },
  warning: { tone: "warning" },
  stale: { tone: "warning", icon: ClockAlert },
  unknown: { tone: "warning", icon: CircleHelp },
  unverified: { tone: "secondary", icon: CircleDashed },
  not_applicable: { tone: "secondary", icon: Minus },
} satisfies Record<string, { tone: StatusTone; icon?: LucideIcon }>;

export function NodeHealth({
  machineId,
  nodeId,
}: {
  machineId: string;
  nodeId: string;
}) {
  const { t, i18n } = useTranslation(),
    query = useCircleQuery(
      `/machines/${machineId}/nodes/${nodeId}/health`,
      nodeHealthSchema,
    ),
    now = Math.max(useMachineClock(), Date.now()),
    data = query.data;
  const expired =
    data &&
    (now > Date.parse(data.valid_until) || now < Date.parse(data.observed_at));
  const overall = expired ? "expired" : (data?.overall ?? "unknown");
  const failed = data?.layers.some((row) => row.state === "failed");
  const summaries = {
    partial: ["info", Info],
    attention: failed
      ? ["error", statusIcon.error]
      : ["warning", TriangleAlert],
    unknown: ["warning", CircleHelp],
    maintenance: ["info", PauseCircle],
    archived: ["secondary", Archive],
    expired: ["warning", ClockAlert],
  } satisfies Record<string, [StatusTone, LucideIcon]>;
  const [tone, Icon] = summaries[overall];
  const needsReview = (layers: string[]) =>
    !expired &&
    data?.layers.some(
      (row) =>
        layers.includes(row.layer) &&
        (failed
          ? row.state === "failed"
          : layerStyles[row.state].tone === "warning"),
    );
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  return (
    <section
      className="panel flex min-w-0 flex-col gap-4"
      aria-label={t("nodeHealth.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2">
          {t("nodeHealth.title")}
          <HelpTip label={t("nodeHealth.title")}>
            {t("nodeHealth.hint")}
          </HelpTip>
        </h2>
        <Button
          variant={expired || query.isError ? "recovery" : "outline"}
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw
            aria-hidden
            className={
              query.isFetching ? "motion-safe:animate-spin" : undefined
            }
          />
          {t("machines.refresh")}
        </Button>
      </div>
      <QueryView query={query}>
        {data && !query.isError && (
          <>
            <div
              className={`flex items-start gap-2 text-sm font-medium ${statusText[tone]}`}
            >
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t("nodeHealth.overall." + overall)}</span>
            </div>
            <ul className="m-0! grid list-none gap-3 p-0! sm:grid-cols-2">
              {data.layers.map((row) => {
                const state =
                  expired &&
                  ["reported", "pending", "failed", "warning"].includes(
                    row.state,
                  )
                    ? "stale"
                    : row.state;
                return (
                  <li
                    key={row.layer}
                    className="min-w-0 rounded-lg border px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="text-sm font-semibold">
                        {t("nodeHealth.layers." + row.layer)}
                      </h3>
                      <StatusBadge {...layerStyles[state]}>
                        {t("nodeHealth.states." + state)}
                      </StatusBadge>
                      {row.sampled_at && (
                        <time
                          dateTime={row.sampled_at}
                          className="text-xs tabular-nums text-muted-foreground sm:ml-auto"
                        >
                          {date.format(new Date(row.sampled_at))}
                        </time>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                      {t("nodeHealth.descriptions." + row.layer)}
                    </p>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button
                asChild
                variant={
                  needsReview(["control", "configuration", "core"])
                    ? "recovery"
                    : "outline"
                }
              >
                <Link to={`/machines/${machineId}?tab=overview&setup=1`}>
                  <ServerCog aria-hidden />
                  {t("nodeHealth.setup")}
                </Link>
              </Button>
              <Button
                asChild
                variant={
                  needsReview(["dns", "certificate"]) ? "recovery" : "outline"
                }
              >
                <Link
                  to={`/machines/${machineId}/nodes/${nodeId}?tab=connection`}
                >
                  <Globe aria-hidden />
                  {t("nodeHealth.connection")}
                </Link>
              </Button>
            </div>
          </>
        )}
      </QueryView>
    </section>
  );
}
