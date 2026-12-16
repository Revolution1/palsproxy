import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { okSchema, type Source, type Traffic } from "@palsproxy/contracts";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { HelpTip } from "../../components/help-tip";
import { Button } from "../../components/ui/button";
import { CheckField } from "../../components/fields";
import { formatNumber, formatErrorCode } from "../../i18n";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { TrafficSummary } from "../traffic";
import { UpstreamUsage } from "./upstream-usage";
import { Availability, sourceState } from "./availability";
import { LinkedSubscriptions, type Links } from "./linked-subscriptions";

export function SourceCard({
  traffic,
  source,
  mine,
  selected,
  selectionFull,
  onSelect,
  onOpen,
  onUse,
  links,
}: {
  traffic?: Traffic | null;
  source: Source;
  mine: boolean;
  selected: boolean;
  selectionFull: boolean;
  onSelect: (checked: boolean) => void;
  onOpen: () => void;
  onUse: () => void;
  links: Links;
}) {
  const { t } = useTranslation();
  const { usable, failed } = sourceState(source);
  const refresh = useCircleCommand(okSchema);
  return (
    <article
      className={
        "source-card source-line " +
        (selected ? "bg-info-soft" : "hover:bg-muted/30")
      }
    >
      <div className="flex min-w-0 items-center gap-3">
        <CheckField
          aria-label={t("sourceLibrary.selectNamed", { name: source.name })}
          checked={selected}
          disabled={!selected && (!usable || selectionFull)}
          onChange={(event) => onSelect(event.target.checked)}
        />
        <div className="min-w-0">
          <Button
            variant="link"
            className="h-auto min-h-0! max-w-full justify-start whitespace-normal break-all p-0 text-left font-semibold text-foreground"
            onClick={onOpen}
          >
            {source.name}
          </Button>
          <div className="mt-1 break-words text-xs text-muted-foreground">
            {t(
              source.kind === "subscription_url"
                ? "listFilters.upstream"
                : source.kind === "manual"
                  ? "listFilters.manual"
                  : "sources.managed",
            )}{" "}
            ·{" "}
            {mine ? t("sources.mine") : (source.owner_name ?? source.owner_id)}
          </div>
          {!!source.purposes?.length && (
            <div className="mt-1 break-words text-xs text-purpose">
              {source.purposes.map((p) => p.name).join(" · ")}
            </div>
          )}
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-1">
        <Availability source={source} />
        {failed && source.remote?.last_error && (
          <span className={`flex items-center gap-1 text-xs ${usable ? "text-warning" : "text-error"}`}>
            {source.remote.last_error.match(/^source_http_(\d+)$/)?.[1]
              ? source.remote.last_error.replace("source_http_", "HTTP ")
              : t("sourceSync.failed")}
            <HelpTip label={t("sourceSync.failed")}>
              {formatErrorCode(source.remote.last_error)}
            </HelpTip>
          </span>
        )}
        <Feedback error={refresh.error} />
      </div>
      <span className="tabular-nums">
        <span className="source-small-label">{t("sources.nodes")} </span>
        {formatNumber(source.nodes.length)}
      </span>
      <span>{t("sources." + source.sharing.visibility)}</span>
      <div className="min-w-0 text-xs text-muted-foreground">
        {source.kind === "managed" ? (
          traffic ? (
            <TrafficSummary item={traffic} compact />
          ) : traffic === null ? (
            t("traffic.error")
          ) : (
            "…"
          )
        ) : source.remote?.usage ? (
          <UpstreamUsage source={source} compact />
        ) : (
          "—"
        )}
      </div>
      <div className="min-w-0 text-xs text-muted-foreground">
        <span className="source-small-label">{t("libraryUX.linked")} · </span>
        <LinkedSubscriptions id={source.id} links={links} compact />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1">
        {usable && (
          <Button size="sm" variant="outline" onClick={onUse}>
            {t("shell.useSource")}
          </Button>
        )}
        {mine &&
          failed &&
          !source.refresh_paused &&
          source.status === "active" &&
          !source.distribution_paused && (
            <Button
              size={usable ? "icon-sm" : "sm"}
              variant="recovery"
              aria-label={t("sourceSync.retry")}
              title={t("sourceSync.retry")}
              disabled={refresh.isPending}
              onClick={() =>
                refresh.mutate({
                  path: "/sources/" + source.id + "/refresh",
                  revision: source.revision,
                })
              }
            >
              <RefreshCw aria-hidden />
              {!usable && t("sourceSync.retry")}
            </Button>
          )}
        {mine &&
          source.managed_ready === false &&
          source.managed_machine_id && (
            <Button size="sm" variant="recovery" asChild>
              <Link to={"/machines/" + source.managed_machine_id}>
                {t("sourceLibrary.managedOpenServer")}
              </Link>
            </Button>
          )}
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={onOpen}
          aria-label={t("shell.viewSource")}
          title={t("shell.viewSource")}
        >
          <ArrowUpRight aria-hidden />
        </Button>
      </div>
    </article>
  );
}
