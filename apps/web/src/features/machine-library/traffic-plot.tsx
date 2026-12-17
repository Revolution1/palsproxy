import { formatBytes } from "../../lib/format-bytes";
import { siteDateTimeFormat } from "../../i18n";
import { MonitorPlot } from "./monitor-plot";
import { useTranslation } from "react-i18next";
import { machineTrafficSchema, z } from "@palsproxy/contracts";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
type Data = z.infer<typeof machineTrafficSchema>;
export default function TrafficPlot({
  data,
  compact,
}: {
  data: Data;
  compact?: boolean;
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
    // Exact counters remain strings; approximate numbers are only for chart geometry.
    const rate = (bytes: string | null) =>
      !p.missing_reason &&
      bytes !== null &&
      p.duration_ns &&
      BigInt(p.duration_ns) > 0n
        ? (Number(BigInt(bytes)) * 1e9) / Number(BigInt(p.duration_ns))
        : null;
    const point = {
      time: Date.parse(p.sampled_at),
      start: p.interval_start ? Date.parse(p.interval_start) : null,
      upload: rate(p.upload_bytes),
      download: rate(p.download_bytes),
    };
    return i && data.points[i - 1].epoch !== p.epoch
      ? [{ time: point.time, start: null, upload: null, download: null }, point]
      : [point];
  });
  const peak = rows.reduce(
    (max, r) => Math.max(max, r.upload ?? 0, r.download ?? 0),
    0,
  );
  const [scale, unit] =
    peak >= 1e6
      ? ([1e6, "MB/s"] as const)
      : peak >= 1000
        ? ([1000, "kB/s"] as const)
        : ([1, "B/s"] as const);
  for (const r of rows) {
    if (r.upload !== null) r.upload /= scale;
    if (r.download !== null) r.download /= scale;
  }
  return (
    <MonitorPlot
      rows={rows}
      from={data.from}
      to={data.to}
      series={[
        { key: "upload", label: t("machineTraffic.upload") },
        { key: "download", label: t("machineTraffic.download") },
      ]}
      title={t("machineTraffic.title")}
      unit={unit}
      compact={compact}
      empty={
        data.points.length === 1 && data.points[0].missing_reason === "baseline"
          ? t("monitorView.baseline")
          : t("machineTraffic.missing")
      }
    >
      <div className="max-h-72 overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {["start", "end", "upload", "download"].map((k) => (
                <TableHead key={k}>{t("monitorView." + k)}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.points.map((p, i) => (
              <TableRow key={i}>
                <TableCell>
                  {p.interval_start
                    ? date.format(new Date(p.interval_start))
                    : "—"}
                </TableCell>
                <TableCell>{date.format(new Date(p.sampled_at))}</TableCell>
                {[p.upload_bytes, p.download_bytes].map((v, j) => (
                  <TableCell
                    key={j}
                    title={
                      v === null ? undefined : number.format(BigInt(v)) + " B"
                    }
                  >
                    {v === null
                      ? t("machineTraffic.missing")
                      : formatBytes(v, i18n.language)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </MonitorPlot>
  );
}
