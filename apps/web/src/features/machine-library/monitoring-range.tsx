import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../../components/ui/select";
export function useMonitoringRange() {
  const [hours, setHours] = useState("1"),
    [end, setEnd] = useState(Date.now);
  return {
    hours,
    from: new Date(end - Number(hours) * 3600000).toISOString(),
    to: new Date(end).toISOString(),
    change: (value: string) => {
      setHours(value);
      setEnd(Date.now());
    },
    refresh: () => setEnd(Date.now()),
  };
}
export function MonitoringRangeControls({
  range,
  busy,
}: {
  range: ReturnType<typeof useMonitoringRange>;
  busy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-2">
      <Select value={range.hours} onValueChange={range.change}>
        <SelectTrigger aria-label={t("machineTraffic.range")}>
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
