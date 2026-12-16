import { siteDateTimeFormat } from "../../i18n";
import { MonitorPlot } from "./monitor-plot";
import { useTranslation } from "react-i18next";
import { presenceHistorySchema, z } from "@palsproxy/contracts";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
export default function PresenceHistoryPlot({
  data,
}: {
  data: z.infer<typeof presenceHistorySchema>;
}) {
  const { t, i18n } = useTranslation();
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const number = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 2,
  });
  const rows = data.points.flatMap((p, i) => {
    const previous = data.points[i - 1],
      at = Date.parse(p.sampled_at),
      point = { time: at, count: p.online_members };
    return previous &&
      (previous.boot_id !== p.boot_id ||
        previous.applied_revision !== p.applied_revision ||
        at - Date.parse(previous.sampled_at) > 90000)
      ? [{ time: at, count: null }, point]
      : [point];
  });
  return (
    <MonitorPlot
      rows={rows}
      from={data.from}
      to={data.to}
      series={[{ key: "count", label: t("presenceHistory.members") }]}
      title={t("presenceHistory.title")}
      integer
      unit={t("monitorView.people")}
      empty={t("monitorView.unavailable")}
    >
      <div className="max-h-72 overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("machineUsage.sampled")}</TableHead>
              <TableHead>{t("presenceHistory.members")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.points.map((p) => (
              <TableRow key={p.boot_id + "/" + p.sequence}>
                <TableCell>{date.format(new Date(p.sampled_at))}</TableCell>
                <TableCell>
                  {p.online_members === null
                    ? t("presenceHistory.unknown")
                    : number.format(p.online_members)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </MonitorPlot>
  );
}
