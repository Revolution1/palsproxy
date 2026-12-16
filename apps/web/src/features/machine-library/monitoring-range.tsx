import { RefreshCw } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { HelpTip } from "../../components/help-tip";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../../components/ui/select";
export function useMonitoringRange(compact = false) {
  const [search, setSearch] = useSearchParams(),
    requested = search.get("hours"),
    hours =
      !compact && (requested === "6" || requested === "24") ? requested : "1",
    [end, setEnd] = useState(Date.now);
  return {
    hours,
    from: new Date(end - Number(hours) * 3600000).toISOString(),
    to: new Date(end).toISOString(),
    change: (value: string) => {
      const next = new URLSearchParams(search);
      next.set("hours", value);
      setSearch(next);
    },
    refresh: () => setEnd(Date.now()),
  };
}
export function MonitoringRangeControls({
  range,
  busy,
  scope,
  title,
  hint,
}: {
  range: ReturnType<typeof useMonitoringRange>;
  busy: boolean;
  scope?: ReactNode;
  title: string;
  hint: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <h3 className="flex items-center gap-1 mr-auto">
        {title}
        <HelpTip label={title}>{hint}</HelpTip>
      </h3>
      {scope}
      <Select value={range.hours} onValueChange={range.change}>
        <SelectTrigger className="w-auto" aria-label={t("machineTraffic.range")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {["1", "6", "24"].map((h) => (
            <SelectItem key={h} value={h}>
              {t("machineTraffic.hours", { count: Number(h) })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="outline" disabled={busy} onClick={range.refresh}>
        <RefreshCw aria-hidden />
        {t("machineTraffic.refreshChart")}
      </Button>
    </div>
  );
}
