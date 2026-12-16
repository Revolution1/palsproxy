import { siteDateTimeFormat } from "../../i18n";
import { MonitorPlot } from "./monitor-plot";
import { useTranslation } from "react-i18next";
import { resourceHistorySchema, type z } from "@palsproxy/contracts";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
export default function ResourceHistoryPlot({
  data,
}: {
  data: z.infer<typeof resourceHistorySchema>;
}) {
  const { t, i18n } = useTranslation();
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const number = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 2,
  });
  const rows = data.points.flatMap((point, index) => {
    const previous = data.points[index - 1],
      at = Date.parse(point.received_at),
      row = {
        time: at,
        cpu: point.resources?.cpu?.percent ?? null,
        memory: point.resources?.memory?.used_percent ?? null,
      };
    return previous &&
      (previous.boot_id !== point.boot_id ||
        previous.sequence + 1 !== point.sequence ||
        at - Date.parse(previous.received_at) > 90000)
      ? [{ time: at, cpu: null, memory: null }, row]
      : [row];
  });
  return (
    <MonitorPlot
      rows={rows}
      from={data.from}
      to={data.to}
      series={[
        { key: "cpu", label: t("resources.cpu") },
        { key: "memory", label: t("resources.memory") },
      ]}
      title={t("resources.history")}
      unit="%"
      empty={t("monitorView.unavailable")}
    >
      <div className="max-h-72 overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("resources.received")}</TableHead>
              <TableHead>{t("machineUsage.sampled")}</TableHead>
              <TableHead>{t("resources.cpu")}</TableHead>
              <TableHead>{t("resources.memory")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.points.map((point) => (
              <TableRow key={point.boot_id + "/" + point.sequence}>
                <TableCell>
                  {date.format(new Date(point.received_at))}
                </TableCell>
                <TableCell>{date.format(new Date(point.sampled_at))}</TableCell>
                <TableCell>
                  {point.resources?.cpu
                    ? number.format(point.resources.cpu.percent) + "%"
                    : t("resources.unknown")}
                </TableCell>
                <TableCell>
                  {point.resources?.memory
                    ? number.format(point.resources.memory.used_percent) + "%"
                    : t("resources.unknown")}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </MonitorPlot>
  );
}
