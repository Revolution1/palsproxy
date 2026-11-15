import { RecordSummary } from "../resource-records/record-panel";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Server, ArrowUpRight, Search, CircleAlert } from "lucide-react";
import { useDemo } from "../../demo/context";
import { nodeHealth, knownOnline } from "../../demo/infrastructure";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Heading, Badge, Empty } from "../../components/ui/common";
import { SelectField } from "../../components/fields";
import { ConnectMachine } from "./forms";
import { Monitoring } from "./monitoring";
import { DemoNote, Stats } from "./shared";
export default function MachineList() {
  const { data } = useDemo();
  const [connect, setConnect] = useState(false),
    [q, setQ] = useState(""),
    [status, setStatus] = useState("all");
  const infra = data.infrastructure;
  const matches = infra.machines.filter(
    (m) =>
      (m.name + m.region).includes(q) &&
      (status === "all" ||
        (status === "attention"
          ? m.state !== "online" ||
            infra.nodes.some(
              (n) =>
                n.machineId === m.id && nodeHealth(n, m).tone !== "neutral",
            )
          : m.state === "online")),
  );
  const healthy = infra.nodes.filter((n) =>
    ["正常", "需关注"].includes(
      nodeHealth(
        n,
        infra.machines.find((m) => m.id === n.machineId)!,
      ).label,
    ),
  ).length;
  return (
    <div className="infra-workspace">
      <Heading
        title="自建服务器"
        help="服务器承载代理节点；每台服务器可以运行多个节点。域名、解析和证书在对应节点内管理。当前接入与监控均为演示。"
        description="你的连接基础设施。从这里查看运行情况、管理节点与分享。"
        action={
          <Button onClick={() => setConnect(true)}>
            <Plus size={16} />
            接入服务器
          </Button>
        }
      />
      <DemoNote />
      <Stats
        items={[
          {
            label: "服务器",
            value: (
              <>
                {infra.machines.filter((m) => m.state === "online").length}
                <em> / {infra.machines.length}</em>
              </>
            ),
            hint: "在线 / 已接入",
          },
          {
            label: "可用节点",
            value: (
              <>
                {healthy}
                <em> / {infra.nodes.length}</em>
              </>
            ),
            hint: "通过必要检查",
          },
          {
            label: "已知在线",
            value: (
              <>
                {knownOnline(infra, infra.nodes).size}
                <em> 人</em>
              </>
            ),
            hint: "跨节点去重 · 部分数据过期",
          },
          {
            label: "本月用量",
            value: (
              <>
                {infra.usage
                  .reduce((s, u) => s + u.monthUpload + u.monthDownload, 0)
                  .toFixed(0)}
                <em> GB</em>
              </>
            ),
            hint: "已接收的代理流量",
          },
        ]}
      />
      <section className="panel fleet-panel">
        <div className="fleet-heading">
          <div>
            <h2>
              我的服务器 <span>{infra.machines.length}</span>
            </h2>
            <p>节点、连接域名与证书都在对应服务器内管理。</p>
          </div>
          <div className="monitor-filters">
            <div className="infra-search">
              <Search size={15} />
              <Input
                aria-label="搜索服务器"
                placeholder="名称或地区"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <SelectField
              aria-label="服务器筛选"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">全部状态</option>
              <option value="online">Agent 在线</option>
              <option value="attention">需要关注</option>
            </SelectField>
          </div>
        </div>
        <div className="fleet-list">
          {matches.map((m) => {
            const nodes = infra.nodes.filter((n) => n.machineId === m.id);
            const warnings = nodes.filter(
              (n) => nodeHealth(n, m).tone !== "neutral",
            ).length;
            return (
              <article className="fleet-row" key={m.id}>
                <div className="fleet-identity">
                  <span className="fleet-icon">
                    <Server size={21} />
                  </span>
                  <div>
                    <Link to={"/machines/" + m.id}>
                      {m.name}
                      <ArrowUpRight size={14} />
                    </Link>
                    <small>
                      {m.region} · {m.address}
                    </small>
                    <RecordSummary value={m.record} />
                  </div>
                </div>
                <div className="fleet-signal">
                  <Badge tone={m.state === "online" ? "neutral" : "amber"}>
                    {m.state === "online"
                      ? "在线"
                      : m.state === "offline"
                        ? "连接中断"
                        : "等待接入"}
                  </Badge>
                  <small>
                    {m.state === "online"
                      ? `${nodes.length} 个节点 · ${warnings ? "有 " + warnings + " 项提醒" : "运行正常"}`
                      : m.state === "offline"
                        ? "09:40 后未上报"
                        : "尚未安装 Agent"}
                  </small>
                </div>
                <div className="fleet-load">
                  <small>
                    {m.state === "online" ? "CPU / 内存" : "资源监控"}
                  </small>
                  <strong>
                    {m.state === "online"
                      ? m.cpu + "% / " + m.memory + "%"
                      : "数据未知"}
                  </strong>
                </div>
                <div className="fleet-actions">
                  <Button asChild variant="outline" size="sm">
                    <Link to={"/machines/" + m.id}>
                      {m.state === "pending" ? "继续接入" : "查看详情"}
                    </Link>
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
        {!matches.length && (
          <Empty title="没有匹配的服务器">
            <Button
              variant="ghost"
              onClick={() => {
                setQ("");
                setStatus("all");
              }}
            >
              清除筛选
            </Button>
          </Empty>
        )}
        <div className="fleet-footnote">
          <CircleAlert size={14} />
          <span>
            有异常时先进入服务器查看原因；重启和重新部署不应是默认修复操作。
          </span>
        </div>
      </section>
      <Monitoring nodes={infra.nodes} />
      <ConnectMachine open={connect} onOpenChange={setConnect} />
    </div>
  );
}
