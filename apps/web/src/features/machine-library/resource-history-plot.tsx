import {siteDateTimeFormat} from "../../i18n";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { resourceHistorySchema, type z } from "@palsproxy/contracts";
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
export default function ResourceHistoryPlot({
  data,
}: {
  data: z.infer<typeof resourceHistorySchema>;
}) {
  const { t, i18n } = useTranslation(),
    [table, setTable] = useState(false),
    [cpu, setCPU] = useState(true),
    [memory, setMemory] = useState(true);
  const date = siteDateTimeFormat(i18n.language, {
      dateStyle: "short",
      timeStyle: "medium",
    }),
    time = siteDateTimeFormat(i18n.language, {
      hour: "2-digit",
      minute: "2-digit",
    }),
    number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 });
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
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          aria-pressed={cpu}
          onClick={() => setCPU(!cpu)}
        >
          {t("resources.cpu")}
        </Button>
        <Button
          variant="outline"
          aria-pressed={memory}
          onClick={() => setMemory(!memory)}
        >
          {t("resources.memory")}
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
        aria-label={t("resources.history")}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} accessibilityLayer>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="time"
              type="number"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(value) => time.format(new Date(value))}
            />
            <YAxis
              domain={[0, 100]}
              width={45}
              tickFormatter={(value) => number.format(value) + "%"}
            />
            <Tooltip
              labelFormatter={(value) => date.format(new Date(Number(value)))}
              formatter={(value) => number.format(Number(value)) + "%"}
            />
            {cpu && (
              <Line
                dataKey="cpu"
                name={t("resources.cpu")}
                stroke="var(--foreground)"
                connectNulls={false}
                isAnimationActive={false}
                dot={{ r: 2 }}
              />
            )}
            {memory && (
              <Line
                dataKey="memory"
                name={t("resources.memory")}
                stroke="var(--muted-foreground)"
                strokeDasharray="5 3"
                connectNulls={false}
                isAnimationActive={false}
                dot={{ r: 2 }}
              />
            )}
            <Brush
              dataKey="time"
              height={24}
              ariaLabel={t("machineTraffic.brush")}
              tickFormatter={(value) => time.format(new Date(value))}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {table && (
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
                  <TableCell>
                    {date.format(new Date(point.sampled_at))}
                  </TableCell>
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
      )}
    </div>
  );
}
