import {siteDateTimeFormat} from "../../i18n";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { presenceHistorySchema, z } from "@palsproxy/contracts";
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
export default function PresenceHistoryPlot({
  data,
}: {
  data: z.infer<typeof presenceHistorySchema>;
}) {
  const { t, i18n } = useTranslation(),
    [table, setTable] = useState(false),
    date = siteDateTimeFormat(i18n.language, {
      dateStyle: "short",
      timeStyle: "medium",
    }),
    time = siteDateTimeFormat(i18n.language, {
      hour: "2-digit",
      minute: "2-digit",
    }),
    number = new Intl.NumberFormat(i18n.language);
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
    <div className="min-w-0 space-y-3">
      <p className="text-xs text-muted-foreground">
        {date.format(new Date(data.from))} — {date.format(new Date(data.to))}
      </p>
      <Button
        variant="outline"
        aria-expanded={table}
        onClick={() => setTable(!table)}
      >
        {t("machineTraffic.table")}
      </Button>
      <div
        className="h-72 min-w-0"
        role="group"
        aria-label={t("presenceHistory.title")}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} accessibilityLayer>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="time"
              type="number"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(v) => time.format(new Date(v))}
            />
            <YAxis
              allowDecimals={false}
              width={40}
              domain={[0, (max: number) => Math.max(1, max + 1)]}
            />
            <Tooltip
              labelFormatter={(v) => date.format(new Date(Number(v)))}
              formatter={(v) => number.format(Number(v))}
            />
            <Line
              dataKey="count"
              name={t("presenceHistory.members")}
              stroke="var(--foreground)"
              connectNulls={false}
              isAnimationActive={false}
              dot={{ r: 2 }}
            />
            <Brush
              dataKey="time"
              height={24}
              ariaLabel={t("machineTraffic.brush")}
              tickFormatter={(v) => time.format(new Date(v))}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {table && (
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
      )}
    </div>
  );
}
