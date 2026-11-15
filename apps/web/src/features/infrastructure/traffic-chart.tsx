import { HelpTip } from "../../components/help-tip";
import { useMemo, useState } from "react";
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
import {
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Maximize2,
  Table2,
} from "lucide-react";
import { SelectField } from "../../components/fields";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { Button } from "../../components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { Modal, Empty } from "../../components/ui/common";
import { useDemo } from "../../demo/context";
import { knownOnline, type HostedNode } from "../../demo/infrastructure";

type Metric = "rate" | "traffic" | "online" | "latency" | "system";
const metrics: Record<
  Metric,
  { title: string; unit: string; names: string[]; description: string }
> = {
  rate: {
    title: "传输速率",
    unit: "MB/s",
    names: ["下载", "上传"],
    description: "客户端视角 · 每个点为采样区间的平均速率",
  },
  traffic: {
    title: "区间流量",
    unit: "GB",
    names: ["下载", "上传"],
    description: "每个点为区间增量，非累计曲线",
  },
  online: {
    title: "在线人数",
    unit: "人",
    names: ["在线成员"],
    description: "连接快照中的去重成员；空闲连接也计入",
  },
  latency: {
    title: "连接耗时",
    unit: "ms",
    names: ["协议与出口耗时"],
    description: "新加坡探测点 · 成功样本中位数 · 失败处留空",
  },
  system: {
    title: "主机资源",
    unit: "%",
    names: ["CPU", "内存"],
    description: "整台服务器的使用率，不是某个节点的占用",
  },
};
export default function TrafficChart({ nodes }: { nodes: HostedNode[] }) {
  const { data } = useDemo();
  const infra = data.infrastructure;
  const machineIds = Array.from(new Set(nodes.map((n) => n.machineId)));
  const [machineChoice, setMachineChoice] = useState(machineIds[0] ?? "");
  const machineId = machineIds.includes(machineChoice)
    ? machineChoice
    : machineIds[0];
  const machine = infra.machines.find((m) => m.id === machineId);
  const [nodeChoice, setNodeChoice] = useState("all"),
    [metric, setMetric] = useState<Metric>("rate"),
    [hours, setHours] = useState("6"),
    [table, setTable] = useState(false);
  const [range, setRange] = useState({ startIndex: 0, endIndex: 48 });
  const [hidden, setHidden] = useState<string[]>([]);
  const scope = nodes.filter(
    (n) =>
      n.machineId === machineId &&
      (nodeChoice === "all" || n.id === nodeChoice),
  );
  const cfg = metrics[metric];
  const samples = useMemo(() => {
    const chosen = infra.usage.filter((u) =>
      scope.some((n) => n.id === u.nodeId),
    );
    const active = chosen.filter(
      (u) => scope.find((n) => n.id === u.nodeId)?.enabled,
    );
    const current = [
      active.reduce((s, u) => s + u.downRate, 0),
      active.reduce((s, u) => s + u.upRate, 0),
    ];
    const traffic = [
      chosen.reduce((s, u) => s + u.download, 0),
      chosen.reduce((s, u) => s + u.upload, 0),
    ];
    const people = knownOnline(infra, scope).size;
    const healthy = scope.some((n) => n.enabled && n.external === "passed");
    return Array.from({ length: 49 }, (_, i) => {
      const minutes = 630 - ((48 - i) * Number(hours) * 60) / 48;
      const clock = ((minutes % 1440) + 1440) % 1440;
      const time =
        (minutes < 0 ? "昨天 " : "") +
        String(Math.floor(clock / 60)).padStart(2, "0") +
        ":" +
        String(Math.floor(clock % 60)).padStart(2, "0");
      const factor =
        i === 48
          ? 1
          : 0.65 +
            0.18 * Math.sin(i * 0.59) +
            0.14 * Math.cos(i * 0.23) +
            (i > 28 && i < 34 ? 0.55 : 0);
      const gap =
        i === 22 || i === 23 || (machine?.state !== "online" && i >= 40);
      let first: number | null = 0,
        second: number | null = null;
      if (metric === "rate") {
        first = current[0] * factor;
        second = current[1] * (0.75 + factor * 0.25);
      }
      if (metric === "traffic") {
        first = (traffic[0] * factor) / 49;
        second = (traffic[1] * factor) / 49;
      }
      if (metric === "online")
        first =
          i === 48
            ? people
            : Math.min(people, Math.max(0, Math.round(people * factor)));
      if (metric === "latency")
        first = healthy ? Math.round(72 + factor * 18) : null;
      if (metric === "system") {
        first = (machine?.cpu ?? 0) * factor;
        second = (machine?.memory ?? 0) * (0.94 + 0.06 * factor);
      }
      return {
        time,
        primary: gap ? null : first === null ? null : Number(first.toFixed(2)),
        secondary: gap
          ? null
          : second === null
            ? null
            : Number(second.toFixed(2)),
      };
    });
  }, [
    infra,
    scope.map((n) => n.id + ":" + n.enabled + ":" + n.external).join(","),
    metric,
    hours,
    machine,
  ]);
  const latest = samples[48];
  function reset() {
    setRange({ startIndex: 0, endIndex: 48 });
  }
  function switchMetric(v: string) {
    setMetric(v as Metric);
    setHidden([]);
    reset();
  }
  return (
    <section className="panel monitor-panel">
      <div className="monitor-heading">
        <div>
          <h2>
            <Activity size={17} />
            运行监控
            <HelpTip label="运行监控">
              选择指标、节点和时间范围查看趋势。点击曲线图例可隐藏或显示，底部滑块可缩放；缺失数据留空。所有数值都是固定演示样本。
            </HelpTip>
          </h2>
          <p>示例数据 · 截至 10:30 · Asia/Shanghai</p>
        </div>
        <div className="monitor-filters">
          {machineIds.length > 1 && (
            <SelectField
              aria-label="监控服务器"
              value={machineId}
              onChange={(e) => {
                setMachineChoice(e.target.value);
                setNodeChoice("all");
                reset();
              }}
            >
              {machineIds.map((id) => (
                <option key={id} value={id}>
                  {infra.machines.find((m) => m.id === id)?.name}
                </option>
              ))}
            </SelectField>
          )}
          {metric !== "system" &&
            nodes.filter((n) => n.machineId === machineId).length > 1 && (
              <SelectField
                aria-label="监控节点"
                value={nodeChoice}
                onChange={(e) => {
                  setNodeChoice(e.target.value);
                  reset();
                }}
              >
                <option value="all">全部节点</option>
                {nodes
                  .filter((n) => n.machineId === machineId)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
              </SelectField>
            )}
          <SelectField
            aria-label="监控时间范围"
            value={hours}
            onChange={(e) => {
              setHours(e.target.value);
              reset();
            }}
          >
            <option value="1">最近 1 小时</option>
            <option value="6">最近 6 小时</option>
            <option value="24">最近 24 小时</option>
          </SelectField>
        </div>
      </div>
      <Tabs
        value={metric}
        onValueChange={switchMetric}
        className="monitor-metrics"
      >
        <TabsList variant="line">
          {Object.entries(metrics).map(([key, c]) => (
            <TabsTrigger key={key} value={key}>
              {c.title}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {!machine ||
      (metric !== "system" &&
        !infra.usage.some((u) => scope.some((n) => n.id === u.nodeId))) ? (
        <Empty title="还没有监控样本" />
      ) : (
        <>
          <div className="monitor-readings">
            {cfg.names.map((name, i) => (
              <div key={name}>
                {metric === "rate" ? (
                  i === 0 ? (
                    <ArrowDownRight size={15} />
                  ) : (
                    <ArrowUpRight size={15} />
                  )
                ) : null}
                <span>{name}</span>
                <strong>
                  {(i === 0 ? latest.primary : latest.secondary) ?? "—"}
                  <small>{cfg.unit}</small>
                </strong>
              </div>
            ))}
            <p>
              {machine.name}
              {metric === "system"
                ? " · 整机"
                : nodeChoice === "all"
                  ? " · 全部节点"
                  : " · " + scope[0]?.name}
              <br />
              {machine.state === "online"
                ? "最近一次示例采样"
                : "数据已过期，最新值未知"}
            </p>
          </div>
          <div className="monitor-legend">
            {cfg.names.map((name, i) => (
              <Button
                key={name}
                variant="ghost"
                size="sm"
                aria-pressed={!hidden.includes(name)}
                onClick={() =>
                  setHidden(
                    hidden.includes(name)
                      ? hidden.filter((n) => n !== name)
                      : [...hidden, name],
                  )
                }
              >
                <span
                  className={
                    "monitor-line-key " +
                    (i ? "secondary " : "") +
                    (hidden.includes(name) ? "hidden-line" : "")
                  }
                />
                {name}
              </Button>
            ))}
            <span>{cfg.unit}</span>
          </div>
          <div className="infra-chart monitor-chart">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart
                data={samples}
                margin={{ left: 0, right: 15, top: 12, bottom: 0 }}
                accessibilityLayer
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--border)"
                  strokeDasharray="3 4"
                />
                <XAxis
                  dataKey="time"
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={35}
                />
                <YAxis
                  width={42}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  domain={metric === "system" ? [0, 100] : [0, "auto"]}
                  allowDecimals={metric !== "online"}
                />
                <Tooltip
                  cursor={{
                    stroke: "var(--muted-foreground)",
                    strokeDasharray: "4 4",
                  }}
                  contentStyle={{
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    background: "var(--background)",
                    fontSize: 12,
                    boxShadow: "0 6px 18px #00000010",
                  }}
                  formatter={(value, name) => [`${value} ${cfg.unit}`, name]}
                />
                <Line
                  type="linear"
                  name={cfg.names[0]}
                  dataKey="primary"
                  stroke="var(--foreground)"
                  strokeWidth={2}
                  isAnimationActive={false}
                  connectNulls={false}
                  dot={false}
                  activeDot={{ r: 4 }}
                  hide={hidden.includes(cfg.names[0])}
                />
                {cfg.names[1] && (
                  <Line
                    type="linear"
                    name={cfg.names[1]}
                    dataKey="secondary"
                    stroke="var(--muted-foreground)"
                    strokeWidth={1.7}
                    strokeDasharray="5 4"
                    isAnimationActive={false}
                    connectNulls={false}
                    dot={false}
                    activeDot={{ r: 4 }}
                    hide={hidden.includes(cfg.names[1])}
                  />
                )}
                <Brush
                  ariaLabel="调整监控时间区间"
                  dataKey="time"
                  height={25}
                  stroke="var(--muted-foreground)"
                  fill="var(--muted)"
                  travellerWidth={8}
                  startIndex={range.startIndex}
                  endIndex={range.endIndex}
                  onChange={(r) =>
                    setRange({
                      startIndex: r.startIndex ?? 0,
                      endIndex: r.endIndex ?? 48,
                    })
                  }
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="monitor-footer">
            <p>{cfg.description} · 缺失数据留空</p>
            <div className="row">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRange({ startIndex: 36, endIndex: 48 })}
              >
                <Maximize2 size={14} />
                放大最近一段
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={range.startIndex === 0 && range.endIndex === 48}
                onClick={reset}
              >
                重置视图
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setTable(true)}
                aria-label="查看采样数据"
              >
                <Table2 size={15} />
              </Button>
            </div>
          </div>
          <p className="sr-only" aria-live="polite">
            当前显示 {samples[range.startIndex].time} 至{" "}
            {samples[range.endIndex].time} 的 {cfg.title}
            。可使用图表底部滑块调整区间。
          </p>
        </>
      )}
      <Modal
        title={cfg.title + " · 示例采样"}
        description="与当前图表相同的虚构样本，便于键盘和屏幕阅读器查看。"
        open={table}
        onOpenChange={setTable}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>时间</TableHead>
              {cfg.names.map((n) => (
                <TableHead key={n}>
                  {n} ({cfg.unit})
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {samples.slice(range.startIndex, range.endIndex + 1).map((s) => (
              <TableRow key={s.time}>
                <TableCell>{s.time}</TableCell>
                <TableCell>{s.primary ?? "未采集"}</TableCell>
                {cfg.names[1] && (
                  <TableCell>{s.secondary ?? "未采集"}</TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Modal>
    </section>
  );
}
