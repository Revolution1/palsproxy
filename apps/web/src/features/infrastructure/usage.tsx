import { lazy, Suspense, useState } from "react";
import { useDemo } from "../../demo/context";
import type { HostedNode } from "../../demo/infrastructure";
import { Input } from "../../components/ui/input";
import { SelectField } from "../../components/fields";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableCaption,
} from "../../components/ui/table";
import { Badge, Empty } from "../../components/ui/common";
import { Skeleton } from "../../components/ui/skeleton";
const TrafficChart = lazy(() => import("./traffic-chart"));
export function Usage({
  nodes,
  chart = false,
}: {
  nodes: HostedNode[];
  chart?: boolean;
}) {
  const { data } = useDemo();
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("all"),
    [period, setPeriod] = useState("today");
  const rows = data.members
    .map((member) => {
      const entries = data.infrastructure.usage.filter(
        (u) => u.memberId === member.id && nodes.some((n) => n.id === u.nodeId),
      );
      const fresh = entries.filter((u) => {
        const n = nodes.find((n) => n.id === u.nodeId)!;
        return (
          n.enabled &&
          n.applied &&
          data.infrastructure.machines.find((m) => m.id === n.machineId)
            ?.state === "online"
        );
      });
      const unknown = entries.some(
        (u) =>
          data.infrastructure.machines.find(
            (m) => m.id === nodes.find((n) => n.id === u.nodeId)?.machineId,
          )?.state !== "online",
      );
      const connections = fresh.reduce((s, u) => s + u.connections, 0);
      return {
        member,
        entries,
        connections,
        unknown,
        state: connections ? "online" : unknown ? "unknown" : "recent",
        up: entries.reduce(
          (s, u) => s + (period === "today" ? u.upload : u.monthUpload),
          0,
        ),
        down: entries.reduce(
          (s, u) => s + (period === "today" ? u.download : u.monthDownload),
          0,
        ),
        rate: fresh.reduce((s, u) => s + u.downRate, 0),
      };
    })
    .filter(
      (r) =>
        r.entries.length &&
        r.member.name.toLowerCase().includes(q.toLowerCase()) &&
        (filter === "all" || r.state === filter),
    );
  return (
    <>
      {chart && (
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <TrafficChart nodes={nodes} />
        </Suspense>
      )}
      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>使用成员</h2>
            <p>
              连接快照判断在线；空闲连接也可能在线。仅展示本人节点的示例成员。
            </p>
          </div>
        </div>
        <div className="toolbar">
          <Input
            aria-label="搜索使用成员"
            placeholder="搜索成员"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="max-w-56"
          />
          <SelectField
            aria-label="在线状态"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">全部状态</option>
            <option value="online">在线</option>
            <option value="recent">近期活跃</option>
            <option value="unknown">未知</option>
          </SelectField>
          <SelectField
            aria-label="用量周期"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            <option value="today">今日用量</option>
            <option value="month">本月用量</option>
          </SelectField>
        </div>
        {rows.length ? (
          <Table className="responsive-table">
            <TableCaption>
              GB 为十进制单位；上下行按客户端视角。Asia/Shanghai · 示例统计截至
              10:30；未知状态不计入已知在线人数。
            </TableCaption>
            <TableHeader>
              <TableRow>
                {["成员", "状态", "连接数", "上传 / 下载", "下行速率"].map(
                  (h) => (
                    <TableHead key={h}>{h}</TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.member.id}>
                  <TableCell data-label="成员">
                    <strong>{r.member.name}</strong>
                    <small>{r.member.id === "you" ? "我" : "圈内成员"}</small>
                  </TableCell>
                  <TableCell data-label="状态">
                    <Badge tone={r.state === "unknown" ? "amber" : "neutral"}>
                      {r.state === "online"
                        ? "在线"
                        : r.state === "unknown"
                          ? "未知"
                          : "近期活跃"}
                    </Badge>
                    <small>
                      {r.state === "unknown"
                        ? "最后上报 09:40"
                        : r.state === "online"
                          ? "10:30 连接快照"
                          : "10:10 有过流量"}
                      {r.unknown && r.connections > 0 ? " · 部分节点过期" : ""}
                    </small>
                  </TableCell>
                  <TableCell data-label="连接数">
                    {r.state === "unknown" ? "—" : r.connections}
                  </TableCell>
                  <TableCell data-label="上传 / 下载">
                    {r.up.toFixed(1)} / {r.down.toFixed(1)} GB
                  </TableCell>
                  <TableCell data-label="下行速率">
                    {r.state === "unknown" ? "—" : r.rate.toFixed(1) + " MB/s"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Empty title="没有符合条件的使用记录" />
        )}
      </section>
    </>
  );
}
