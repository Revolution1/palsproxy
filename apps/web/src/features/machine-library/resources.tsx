import { Link, useSearchParams } from "react-router-dom";
import { StatusBadge } from "../../components/status-badge";
import { useTranslation } from "react-i18next";
import { machineResourcesState, type Machine } from "@palsproxy/contracts";
import { HelpTip } from "../../components/help-tip";
import { ConnectionBadge, type Notice } from "./setup-state-badge";
export function MachineResources({
  notice,
  machine,
  now,
}: {
  notice?: Notice;
  machine: Machine;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const [search] = useSearchParams();
  const target = new URLSearchParams(search);
  target.set("tab", "monitoring");
  target.set("metric", "resources");
  const state = machineResourcesState(machine, now);
  const sample =
    !notice && state === "current" ? machine.heartbeat?.resources : undefined;
  const number = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 2,
  });
  const percent = (value: number) => number.format(value) + "%";
  const gib = (value: string) =>
    number.format(Number(value) / 1024 ** 3) + " GiB";
  return (
    <section className="border-t pt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h3>{t("resources.title")}</h3>
          <HelpTip label={t("resources.title")}>{t("resources.hint")}</HelpTip>
        </div>
        <div className="flex items-center gap-3">
          {notice ? (
            <ConnectionBadge state={notice} />
          ) : (
            <StatusBadge
              tone={
                state === "current"
                  ? "success"
                  : state === "stale"
                    ? "warning"
                    : "secondary"
              }
            >
              {t("resources." + state)}
            </StatusBadge>
          )}
          <Link className="text-sm text-info hover:underline" to={"?" + target}>
            {t("machineDetail.monitoring")}
          </Link>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt>{t("resources.cpu")}</dt>
          <dd className="text-xl font-semibold">
            {sample?.cpu ? percent(sample.cpu.percent) : t("resources.unknown")}
          </dd>
          {sample?.cpu && (
            <dd className="hint">
              {t("resources.interval", {
                seconds: number.format(sample.cpu.interval_ms / 1000),
              })}
            </dd>
          )}
        </div>
        <div>
          <dt>{t("resources.memory")}</dt>
          <dd className="text-xl font-semibold">
            {sample?.memory
              ? percent(sample.memory.used_percent)
              : t("resources.unknown")}
          </dd>
          {sample?.memory && (
            <dd className="hint">
              {t("resources.available", {
                available: gib(sample.memory.available_bytes),
                total: gib(sample.memory.total_bytes),
              })}
            </dd>
          )}
        </div>
      </dl>
    </section>
  );
}
