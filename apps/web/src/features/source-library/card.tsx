import { ResourceRecordSummary } from "../../components/resource-record-summary";
import { Radio } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Source } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { CheckField } from "../../components/fields";
import { formatNumber } from "../../i18n";
import { SourceSyncStatus } from "./sync-status";

export function SourceCard({
  source,
  mine,
  selected,
  selectionFull,
  onSelect,
  onOpen,
  onUse,
}: {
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
    source.nodes.length > 0;
  return (
    <article className="panel source-card">
      <div className="row between">
        <span className="tile-icon" aria-hidden="true">
          <Radio size={22} />
        </span>
        <div className="flex items-center gap-3">
          <Badge variant="outline">{t("sources." + source.status)}</Badge>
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
            ? "sources.fromURL"
            : source.kind === "manual"
              ? "sources.manual"
              : "sources.managed",
        )}{" "}
        · {mine ? t("sources.mine") : (source.owner_name ?? source.owner_id)}
      </p>
      <div className="source-facts">
        <div>
          <span>{t("sources.nodes")}</span>
          <strong>{formatNumber(source.nodes.length)}</strong>
        </div>
        <div>
          <span>{t("sources.visibility")}</span>
          <strong>{t("sources." + source.sharing.visibility)}</strong>
        </div>
      </div>
      <div className="source-card-status my-4 flex flex-wrap gap-2">
        {source.remote ? (
          <SourceSyncStatus source={source} compact />
        ) : (
          <span className="hint">
            {t(
              source.nodes.length
                ? "sourceLibrary.summaryAvailable"
                : "sourceLibrary.noNodes",
            )}
          </span>
        )}
        {source.distribution_paused && (
          <Badge variant="outline">
            {t("sourceLifecycle.distributionPaused")}
          </Badge>
        )}
        {source.refresh_paused && (
          <Badge variant="outline">{t("sourceLifecycle.refreshPaused")}</Badge>
        )}
      </div>
      <ResourceRecordSummary record={source.record} />
      <div className="card-footer">
        <Button variant="outline" onClick={onOpen}>
          {t("shell.viewSource")}
        </Button>
        <Button disabled={!available} onClick={onUse}>
          {t("shell.useSource")}
        </Button>
      </div>
    </article>
  );
}
