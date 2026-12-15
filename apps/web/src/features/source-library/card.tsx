import { TrafficSummary } from "../traffic";
import type {Traffic} from "@palsproxy/contracts";
import { UpstreamUsage } from "./upstream-usage";
import {
  Archive,
  ArrowUpRight,
  CircleCheck,
  Clock3,
  Info,
  Link2,
  LockKeyhole,
  Network,
  Pause,
  Plus,
  Radio,
  Route,
  Server,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Source } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { CheckField } from "../../components/fields";
import { formatNumber } from "../../i18n";
import { SourceSyncStatus } from "./sync-status";

export function SourceCard({
  traffic,
  source,
  mine,
  selected,
  selectionFull,
  onSelect,
  onOpen,
  onUse,
}: {
  traffic?: Traffic | null;
  source: Source;
  mine: boolean;
  selected: boolean;
  selectionFull: boolean;
  onSelect: (checked: boolean) => void;
  onOpen: () => void;
  onUse: () => void;
}) {
  const { t } = useTranslation();
  const available =
    source.status === "active" &&
    !source.distribution_paused &&
    source.managed_ready !== false &&
    source.nodes.length > 0;
  const KindIcon =
    source.kind === "subscription_url"
      ? Link2
      : source.kind === "managed"
        ? Server
        : Radio;
  const SharingIcon =
    source.sharing.visibility === "private" ? LockKeyhole : Users;
  return (
    <article className="panel source-card">
      <div className="row between">
        <span
          className="inline-grid size-11 place-items-center rounded-xl bg-info-soft"
          aria-hidden="true"
        >
          <KindIcon className="size-5 text-info" />
        </span>
        <div className="flex items-center gap-3">
          <Badge variant={available ? "success" : "outline"}>
            {source.status === "archived" ? (
              <Archive aria-hidden="true" />
            ) : (
              <CircleCheck aria-hidden="true" />
            )}
            {t("sources." + source.status)}
          </Badge>
          <CheckField
            aria-label={t("sourceLibrary.selectNamed", { name: source.name })}
            checked={selected}
            disabled={!selected && (!available || selectionFull)}
            onChange={(event) => onSelect(event.target.checked)}
          />
        </div>
      </div>
      <h2>
        <Button
          variant="link"
          className="p-0 h-auto text-inherit whitespace-normal text-left"
          onClick={onOpen}
        >
          {source.name}
        </Button>
      </h2>
      <p>
        {t(
          source.kind === "subscription_url"
            ? "listFilters.upstream"
            : source.kind === "manual"
              ? "listFilters.manual"
              : "sources.managed",
        )}{" "}
        · {mine ? t("sources.mine") : (source.owner_name ?? source.owner_id)}
      </p>
      {!!source.purposes?.length && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {source.purposes.map((purpose, index) => (
            <Badge
              key={index}
              variant="purpose"
              className="max-w-full whitespace-normal break-words"
            >
              <Route aria-hidden="true" />
              {purpose.name}
            </Badge>
          ))}
        </div>
      )}
      <div className="source-facts">
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Network aria-hidden="true" className="size-3.5 text-info" />
            {t("sources.nodes")}
          </div>
          <strong className="tabular-nums">
            {formatNumber(source.nodes.length)}
          </strong>
        </div>
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <SharingIcon aria-hidden="true" className="size-3.5" />
            {t("sources.visibility")}
          </div>
          <strong>{t("sources." + source.sharing.visibility)}</strong>
        </div>
      </div>
      <div className="source-card-status my-4 flex flex-wrap gap-2">
        {source.remote ? (
          <SourceSyncStatus source={source} compact />
        ) : (
          <span
            className={
              "hint inline-flex items-center gap-1.5 " +
                (source.managed_ready === false || source.nodes.length === 0
                ? "text-warning"
                : "text-muted-foreground")
            }
          >
              {source.managed_ready === false || source.nodes.length === 0 ? (
              <Clock3 aria-hidden="true" className="size-3.5" />
            ) : (
              <Info aria-hidden="true" className="size-3.5 text-info" />
            )}
            {t(
              source.managed_ready === false
                ? "sourceLibrary.managedNotReady"
                : source.nodes.length
                  ? "sourceLibrary.summaryAvailable"
                  : "sourceLibrary.noNodes",
            )}
          </span>
        )}
        {source.distribution_paused && (
          <Badge variant="warning">
            <Pause aria-hidden="true" />
            {t("sourceLifecycle.distributionPaused")}
          </Badge>
        )}
        {source.refresh_paused && (
          <Badge variant="warning">
            <Pause aria-hidden="true" />
            {t("sourceLifecycle.refreshPaused")}
          </Badge>
        )}
      </div>
      {source.kind === "managed" ? (
        traffic ? <TrafficSummary item={traffic} /> :
        traffic === null ? <p className="hint">{t("traffic.error")}</p> : null
      ) : <UpstreamUsage source={source} compact />}
      <div className="card-footer">
        <Button variant="outline" onClick={onOpen}>
          {t("shell.viewSource")}
          <ArrowUpRight aria-hidden="true" />
        </Button>
        <Button disabled={!available} onClick={onUse}>
          <Plus aria-hidden="true" />
          {t("shell.useSource")}
        </Button>
      </div>
    </article>
  );
}
