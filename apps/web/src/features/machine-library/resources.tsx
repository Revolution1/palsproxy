import { useTranslation } from "react-i18next";
import { machineResourcesState, type Machine } from "@palsproxy/contracts";
import { HelpTip } from "../../components/help-tip";
import { Badge } from "../../components/ui/badge";
export function MachineResources({
  statusText,
  machine,
  now,
}: {
  statusText?: string;
  machine: Machine;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const state = machineResourcesState(machine, now);
  const sample = !statusText && state === "current" ? machine.heartbeat?.resources : undefined;
  const number = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 2,
  });
  const percent = (value: number) => number.format(value) + "%";
  const gib = (value: string) =>
    number.format(Number(value) / 1024 ** 3) + " GiB";
  return (
    <section className="rounded-lg border p-4 space-y-3 mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h3>{t("resources.title")}</h3>
          <HelpTip label={t("resources.title")}>{t("resources.hint")}</HelpTip>
        </div>
        <Badge variant="outline">{statusText ?? t("resources." + state)}</Badge>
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
