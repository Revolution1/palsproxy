import { formatBytes } from "../../lib/format-bytes";
import { siteDateTimeFormat } from "../../i18n";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { machineTrafficSchema, z } from "@palsproxy/contracts";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Brush,
} from "recharts";
import { Button } from "../../components/ui/button";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
type Data = z.infer<typeof machineTrafficSchema>;
export default function TrafficPlot({ data }: { data: Data }) {
  const { t, i18n } = useTranslation(),
    [upload, setUpload] = useState(true),
    [download, setDownload] = useState(true),
    [table, setTable] = useState(false);
  const date = siteDateTimeFormat(i18n.language, {
      dateStyle: "short",
      timeStyle: "medium",
    }),
    number = new Intl.NumberFormat(i18n.language, {
      maximumSignificantDigits: 3,
      notation: "compact",
    });
  const scientific = new Intl.NumberFormat(i18n.language, {
    maximumSignificantDigits: 3,
    notation: "scientific",
  });
  // Tiny five-minute averages otherwise produce labels wider than the axis.
  // Preserve nonzero values and the MB/s unit; the table keeps exact bytes.
  const formatRate = (value: number) =>
    value !== 0 && Math.abs(value) < 0.0001
      ? scientific.format(value)
      : number.format(value);
  const rows = data.points.flatMap((p, i) => {
    // Exact counters remain strings; approximate numbers are only for chart geometry.
    const rate = (bytes: string | null) =>
      bytes !== null && p.duration_ns && BigInt(p.duration_ns) > 0n
        ? (Number(BigInt(bytes)) * 1000) / Number(BigInt(p.duration_ns))
        : null;
    const point = {
      time: Date.parse(p.sampled_at),
      upload: rate(p.upload_bytes),
      download: rate(p.download_bytes),
    };
    return i && data.points[i - 1].epoch !== p.epoch
      ? [{ time: point.time, upload: null, download: null }, point]
      : [point];
  });
  return (
    <div className="min-w-0 space-y-3">
      <p className="text-xs text-muted-foreground">
        {date.format(new Date(data.from))} — {date.format(new Date(data.to))} ·{" "}
        {t("machineTraffic.unit")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          aria-pressed={upload}
          onClick={() => setUpload(!upload)}
        >
          {t("machineTraffic.upload")}
        </Button>
        <Button
          variant="outline"
          aria-pressed={download}
          onClick={() => setDownload(!download)}
        >
          {t("machineTraffic.download")}
        </Button>
        <Button
          variant="outline"
          aria-expanded={table}
          onClick={() => setTable(!table)}
        >
          {t("machineTraffic.table")}
        </Button>
      </div>
      <div
        className="h-72 min-w-0"
        role="group"
        aria-label={t("machineTraffic.title")}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} accessibilityLayer>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="time"
              type="number"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(v) =>
                siteDateTimeFormat(i18n.language, {
                  hour: "2-digit",
                  minute: "2-digit",
                }).format(new Date(v))
              }
            />
            <YAxis
              width={76}
              tickFormatter={(v) => formatRate(Number(v))}
              domain={[
                0,
                (maximum: number) => (maximum > 0 ? maximum * 1.1 : 1),
              ]}
            />
            <Tooltip
              labelFormatter={(v) => date.format(new Date(Number(v)))}
              formatter={(v) => formatRate(Number(v)) + " MB/s"}
            />
            {upload && (
              <Line
                dataKey="upload"
                name={t("machineTraffic.upload")}
                stroke="var(--foreground)"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            )}
            {download && (
              <Line
                dataKey="download"
                name={t("machineTraffic.download")}
                stroke="#64748b"
                strokeDasharray="5 3"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            )}
            <Brush
              ariaLabel={t("machineTraffic.brush")}
              dataKey="time"
              height={24}
              tickFormatter={(v) =>
                siteDateTimeFormat(i18n.language, {
                  hour: "2-digit",
                  minute: "2-digit",
                }).format(new Date(v))
              }
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {table && (
        <div className="max-h-72 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {["sampled", "upload", "download"].map((k) => (
                  <TableHead key={k}>
                    {t(
                      k === "sampled"
                        ? "machineUsage.sampled"
                        : "machineTraffic." + k,
                    )}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.points.map((p, i) => (
                <TableRow key={i}>
                  <TableCell>{date.format(new Date(p.sampled_at))}</TableCell>
                  {[p.upload_bytes, p.download_bytes].map((v, j) => (
                    <TableCell key={j} title={v === null ? undefined : new Intl.NumberFormat(i18n.language).format(BigInt(v)) + " B"}>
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
      )}
    </div>
  );
}
