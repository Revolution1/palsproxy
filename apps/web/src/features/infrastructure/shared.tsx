import { HelpTip } from "../../components/help-tip";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
import { Badge, Empty } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { useDemo } from "../../demo/context";
import {
  nodeHealth,
  type HostedNode,
  type Machine,
} from "../../demo/infrastructure";

export function InfraTabs({ items }: { items: [string, string][] }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const alias =
    requested === "domains"
      ? items.some(([key]) => key === "connection")
        ? "connection"
        : "nodes"
      : requested === "settings" && !items.some(([key]) => key === "settings")
        ? "connection"
        : requested;
  const tab = items.some(([key]) => key === alias) ? alias! : items[0][0];
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setParams({ tab: value })}
      className="infra-tabs"
    >
      <TabsList variant="line">
        {items.map(([id, label]) => (
          <TabsTrigger key={id} value={id}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
const metricHelp: Record<string, string> = {
  今日用量:
    "已收到的今日上传与下载流量之和，按客户端视角计量；上报延迟或失联不代表流量为零。当前均为演示样本。",
  服务器:
    "在线指 Agent 最近有上报，不代表所有节点都能连接；分母包含尚未接入或失联的服务器。",
  可用节点:
    "节点须通过配置应用、DNS、证书及外部连接检查。证书临近到期但仍有效的节点可用，同时会提示关注。",
  已知在线:
    "按仍有连接的成员去重，同一人连接多个节点只算一人。它不是 IP 或设备数；过期上报不计入已知在线。",
  本月用量:
    "已收到的本月上传与下载流量之和；上报可能延迟，按客户端视角计量，GB 为十进制单位。",
  在线成员:
    "按连接快照中的成员去重，不是连接数或设备数；Agent 失联时显示未知。",
  今日流量:
    "已收到的今日上传与下载流量之和。暂停节点后历史流量仍保留；这里是演示数据。",
  "健康 / 配置":
    "分别检查 Agent、配置版本、域名、证书和外部连通性。Agent 在线或配置已应用，都不单独代表节点可用。",
};

export function Stats({
  items,
}: {
  items: { label: string; value: ReactNode; hint: string }[];
}) {
  return (
    <div className="infra-stats">
      {items.map((item) => (
        <section className="panel" key={item.label}>
          <p>
            {item.label}
            {metricHelp[item.label] && (
              <HelpTip label={item.label}>{metricHelp[item.label]}</HelpTip>
            )}
          </p>
          <strong>{item.value}</strong>
          <small>{item.hint}</small>
        </section>
      ))}
    </div>
  );
}
export function DemoNote() {
  return (
    <p className="hint infra-note">
      示例环境 · 固定快照 10:30 · 所有监控与操作均为演示
    </p>
  );
}
export function NodeTable({
  nodes,
  machine,
}: {
  nodes: HostedNode[];
  machine: Machine;
}) {
  const { data } = useDemo();
  if (!nodes.length)
    return (
      <Empty title="还没有节点">
        <p>创建第一个节点后，会自动组成私有来源。</p>
      </Empty>
    );
  return (
    <Table className="responsive-table">
      <TableHeader>
        <TableRow>
          {["节点", "健康 / 配置", "在线成员", "今日流量", "操作"].map((h) => (
            <TableHead key={h}>
              {h}
              {metricHelp[h] && <HelpTip label={h}>{metricHelp[h]}</HelpTip>}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {nodes.map((n) => {
          const health = nodeHealth(n, machine),
            usage = data.infrastructure.usage.filter((u) => u.nodeId === n.id);
          const count =
            machine.state !== "online"
              ? "未知"
              : !n.enabled || !n.applied
                ? "—"
                : new Set(
                    usage
                      .filter((u) => u.connections > 0)
                      .map((u) => u.memberId),
                  ).size;
          return (
            <TableRow key={n.id}>
              <TableCell data-label="节点">
                <strong>{n.name}</strong>
                <small className="node-host">{n.host}</small>
                <small>
                  {n.protocol} · {n.port} /{" "}
                  {n.protocol === "Hysteria2" ? "UDP" : "TCP"}
                </small>
              </TableCell>
              <TableCell data-label="健康 / 配置">
                <Badge tone={health.tone}>{health.label}</Badge>
                <small>
                  {n.applied ? "已应用 v" + n.revision : "等待应用"}
                </small>
              </TableCell>
              <TableCell data-label="在线成员">
                {count}
                {typeof count === "number" ? " 人" : ""}
              </TableCell>
              <TableCell data-label="今日流量">
                {usage
                  .reduce((sum, u) => sum + u.upload + u.download, 0)
                  .toFixed(1)}{" "}
                GB<small>已收到的示例累计</small>
              </TableCell>
              <TableCell data-label="操作">
                <Button asChild variant="outline">
                  <Link to={`/machines/${machine.id}/nodes/${n.id}`}>
                    查看节点
                  </Link>
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
export function Events({
  machineId,
  nodeId,
}: {
  machineId: string;
  nodeId?: string;
}) {
  const { data } = useDemo();
  const events = data.infrastructure.events.filter(
    (e) => e.machineId === machineId && (!nodeId || e.nodeId === nodeId),
  );
  return (
    <section className="panel">
      <h2>运行记录</h2>
      {events.length ? (
        events.map((e) => (
          <div className="infra-event" key={e.id}>
            <div>
              <strong>{e.action}</strong>
              <p>{e.result}</p>
            </div>
            <small>{e.time}</small>
          </div>
        ))
      ) : (
        <Empty title="还没有运行记录" />
      )}
    </section>
  );
}
