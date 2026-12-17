import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScanLine, Table2 } from "lucide-react";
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
import { siteDateTimeFormat } from "../../i18n";

type Row = { time: number; [key: string]: number | null };
type Series = { key: string; label: string };

export function MonitorPlot({
  rows,
  series,
  title,
  from,
  to,
  unit,
  integer = false,
  compact = false,
  empty,
  children,
}: {
  rows: Row[];
  series: Series[];
  title: string;
  from: string;
  to: string;
  unit: string;
  integer?: boolean;
  compact?: boolean;
  empty: string;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [hidden, setHidden] = useState<string>(),
    [table, setTable] = useState(false),
    [zoom, setZoom] = useState(false);
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const span = rows[rows.length - 1].time - rows[0].time;
  const time = siteDateTimeFormat(i18n.language, {
    hour: "2-digit",
    minute: "2-digit",
    second: span < 300000 ? "2-digit" : undefined,
    fractionalSecondDigits: span > 0 && span < 5000 ? 3 : undefined,
    hourCycle: "h23",
  });
  const preciseTime = siteDateTimeFormat(i18n.language, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const number = new Intl.NumberFormat(i18n.language, {
    maximumSignificantDigits: 3,
  });
  const fmt = (v: number) => number.format(v);
  const descending = rows.slice().reverse();
  const samples = series.map(({ key, label }, i) => ({
    key,
    label,
    color: i ? "var(--monitor-secondary)" : "var(--monitor-primary)",
    latest: descending.find((row) => row[key] != null),
    isolated: new Set(
      rows.filter(
        (row, index) =>
          row[key] != null &&
          rows[index - 1]?.[key] == null &&
          rows[index + 1]?.[key] == null,
      ),
    ),
  }));
  const valid = samples.filter((s) => s.latest);
  const interrupted = rows.some(
    (row, index) => index > 0 && valid.some(({ key }) => row[key] == null),
  );
  const canZoom = span > 0 && rows.length > 2;
  const visible = samples.filter((s) => s.key !== hidden);
  const axes =
    span > 0 ? ["dataMin", "dataMax"] : [Date.parse(from), Date.parse(to)];
  return (
    <div className="monitor-plot min-w-0 space-y-3">
      {valid.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-xs text-muted-foreground max-sm:w-full">
              {t("monitorView.latest")}
              {unit.endsWith("/s") && " · " + t("monitorView.rate")}
            </span>
            {samples.map(({ key, label, color, latest }, i) => {
              const disabled =
                !latest ||
                valid.length === 1 ||
                (hidden !== undefined && hidden !== key);
              const value = (
                <>
                  <span
                    aria-hidden
                    className="w-6 border-t-[3px]"
                    style={{
                      borderColor: color,
                      borderStyle: i ? "dashed" : "solid",
                      borderWidth: "3px 0 0",
                    }}
                  />
                  {label}
                  <strong className="text-base tabular-nums">
                    {latest ? fmt(latest[key]!) : "—"}
                  </strong>
                  {latest && (
                    <span className="text-xs text-muted-foreground">
                      {unit}
                    </span>
                  )}
                </>
              );
              if (series.length === 1 || compact || !latest)
                return (
                  <span
                    key={key}
                    className="inline-flex items-center gap-2 px-2 py-1.5 text-sm"
                  >
                    {value}
                  </span>
                );
              return (
                <Button
                  variant="ghost"
                  size="sm"
                  key={key}
                  aria-label={label}
                  aria-pressed={hidden !== key}
                  disabled={disabled}
                  className="gap-1.5 border border-border/70 px-1 sm:px-2 aria-[pressed=false]:opacity-45! disabled:opacity-100!"
                  title={latest ? date.format(latest.time) : undefined}
                  onClick={() => setHidden(hidden === key ? undefined : key)}
                >
                  {value}
                </Button>
              );
            })}
            {interrupted && (
              <span className="ml-auto text-xs text-muted-foreground">
                {t("monitorView.gap")}
              </span>
            )}
          </div>
          <div
            className={compact ? "h-32 min-w-0" : "h-72 min-w-0"}
            role="group"
            aria-label={title}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={rows}
                accessibilityLayer
                margin={{ top: 12, left: 0, right: 24, bottom: 4 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--border)"
                  strokeDasharray="3 4"
                />
                <XAxis
                  type="number"
                  dataKey="time"
                  domain={axes}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  minTickGap={24}
                  tickMargin={10}
                  tickFormatter={(v) => time.format(Number(v))}
                />
                <YAxis
                  width={54}
                  axisLine={false}
                  tickLine={false}
                  tickMargin={10}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  allowDecimals={!integer}
                  tickCount={compact ? 3 : 6}
                  domain={[0, unit === "%" ? 100 : "auto"]}
                  tickFormatter={(v) => fmt(Number(v))}
                />
                <Tooltip
                  labelFormatter={(v, entries) => {
                    const start = entries[0]?.payload?.start;
                    return typeof start === "number"
                      ? date.format(start) +
                          " – " +
                          preciseTime.format(Number(v))
                      : date.format(Number(v));
                  }}
                  formatter={(v) => fmt(Number(v)) + " " + unit}
                  cursor={{
                    stroke: "var(--muted-foreground)",
                    strokeDasharray: "3 4",
                  }}
                  contentStyle={{
                    background: "var(--popover)",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    fontSize: 13,
                  }}
                />
                {visible.map(({ key, label, color, isolated }) => (
                  <Line
                    key={key}
                    dataKey={key}
                    name={label}
                    stroke={color}
                    strokeWidth={2.25}
                    strokeDasharray={key === series[0].key ? undefined : "6 4"}
                    connectNulls={false}
                    isAnimationActive={false}
                    activeDot={{ r: 4 }}
                    dot={
                      !isolated.size
                        ? false
                        : ({ index, cx, cy, payload }) => {
                            // Brush changes the visible indexes. Match isolated samples by their original rows.
                            return isolated.has(payload) ? (
                              <circle
                                key={index}
                                cx={cx}
                                cy={cy}
                                r={3}
                                fill={color}
                              />
                            ) : (
                              <g key={index} />
                            );
                          }
                    }
                  />
                ))}
                {zoom && (
                  <Brush
                    ariaLabel={t("machineTraffic.brush")}
                    dataKey="time"
                    height={22}
                    stroke="var(--muted-foreground)"
                    fill="var(--muted)"
                    tickFormatter={(v) => time.format(Number(v))}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <p
          role="status"
          className="rounded-md bg-muted/60 px-4 py-5 text-sm text-muted-foreground"
        >
          {empty}
        </p>
      )}
      {!compact && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="mr-auto text-xs text-muted-foreground tabular-nums">
            {date.format(Date.parse(from))} – {date.format(Date.parse(to))} ·{" "}
            {date.resolvedOptions().timeZone}
          </span>
          {!!valid.length && canZoom && (
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={zoom}
              onClick={() => setZoom(!zoom)}
            >
              <ScanLine aria-hidden />
              {t("monitorView.zoom")}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            aria-expanded={table}
            onClick={() => setTable(!table)}
          >
            <Table2 aria-hidden />
            {t("machineTraffic.table")}
          </Button>
        </div>
      )}
      {table && children}
    </div>
  );
}
