import { RecordPanel } from "../resource-records/record-panel";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Plus, ArrowUpRight, CircleAlert } from "lucide-react";
import { useDemo } from "../../demo/context";
import {
  addInfraEvent,
  knownOnline,
  nodeHealth,
  type Machine,
} from "../../demo/infrastructure";
import { Button } from "../../components/ui/button";
import { Heading } from "../../components/ui/common";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { CreateNode } from "./forms";
import { Stats, DemoNote, InfraTabs, NodeTable, Events } from "./shared";
import { Usage } from "./usage";
import { Monitoring } from "./monitoring";
export default function MachineDetail({ machine }: { machine: Machine }) {
  const { data, update } = useDemo();
  const [params] = useSearchParams();
  const [create, setCreate] = useState(false);
  const tabs: [string, string][] = [
    ["overview", "运行概览"],
    ["nodes", "节点"],
    ["usage", "使用情况"],
    ["events", "运行记录"],
    ["settings", "服务器设置"],
  ];
  const requested = params.get("tab");
  const tab =
    requested === "domains"
      ? "nodes"
      : tabs.some(([id]) => id === requested)
        ? requested
        : "overview";
  const nodes = data.infrastructure.nodes.filter(
      (n) => n.machineId === machine.id,
    ),
    usage = data.infrastructure.usage.filter((u) =>
      nodes.some((n) => n.id === u.nodeId),
    );
  const problems = nodes.filter(
    (n) => nodeHealth(n, machine).tone !== "neutral",
  );
  return (
    <div className="infra-workspace">
      <Link className="back-link" to="/machines">
        <ArrowLeft size={15} />
        全部服务器
      </Link>
      <Heading
        title={machine.name}
        description={`${machine.region} · ${machine.address} · ${machine.state === "online" ? "Agent 在线" : machine.state === "offline" ? "Agent 连接中断" : "等待接入"}`}
        action={
          <Button
            onClick={() => setCreate(true)}
            disabled={machine.state !== "online"}
          >
            <Plus size={16} />
            创建节点
          </Button>
        }
      />
      <DemoNote />
      <RecordPanel
        value={machine.record}
        onSave={(record) =>
          update("保存服务器成本与流量记录", (d) => {
            d.infrastructure.machines.find((m) => m.id === machine.id)!.record =
              record;
          })
        }
      />
      {machine.state !== "online" && (
        <section className="panel setup-panel">
          <h2>
            {machine.state === "pending"
              ? "下一步：在服务器上接入 Agent"
              : "最后上报于 09:40，当前运行情况未知"}
          </h2>
          <p>
            {machine.state === "pending"
              ? "安装管理程序 → 一次性注册 → 等待上报。当前安装器尚未实现，下面只模拟注册成功。"
              : "已收到的历史用量仍然保留。检查服务器网络与 Agent 运行状态后，等待新的上报。"}
          </p>
          <Button
            variant="outline"
            onClick={() =>
              update("模拟 Agent 上报", (d) => {
                const m = d.infrastructure.machines.find(
                  (m) => m.id === machine.id,
                )!;
                m.state = "online";
                m.cpu = 12;
                m.memory = 24;
                d.infrastructure.usage
                  .filter((u) =>
                    d.infrastructure.nodes.some(
                      (n) => n.id === u.nodeId && n.machineId === m.id,
                    ),
                  )
                  .forEach((u) => {
                    u.connections = 0;
                    u.upRate = 0;
                    u.downRate = 0;
                  });
                addInfraEvent(
                  d.infrastructure,
                  m.id,
                  undefined,
                  "Agent 注册/恢复",
                  "载入空在线快照；历史用量保留",
                );
              })
            }
          >
            模拟 Agent 上报
          </Button>
        </section>
      )}
      <InfraTabs items={tabs} />
      {tab === "overview" && (
        <>
          <Stats
            items={[
              {
                label: "可用节点",
                value: (
                  <>
                    {
                      nodes.filter((n) =>
                        ["正常", "需关注"].includes(
                          nodeHealth(n, machine).label,
                        ),
                      ).length
                    }
                    <em> / {nodes.length}</em>
                  </>
                ),
                hint: "运行与连通检查",
              },
              {
                label: "已知在线",
                value:
                  machine.state === "online" ? (
                    <>
                      {knownOnline(data.infrastructure, nodes).size}
                      <em> 人</em>
                    </>
                  ) : (
                    "未知"
                  ),
                hint: "按成员去重",
              },
              {
                label: "今日用量",
                value: (
                  <>
                    {usage
                      .reduce((s, u) => s + u.upload + u.download, 0)
                      .toFixed(1)}
                    <em> GB</em>
                  </>
                ),
                hint: "上传 + 下载",
              },
              {
                label: "本月用量",
                value: (
                  <>
                    {usage
                      .reduce((s, u) => s + u.monthUpload + u.monthDownload, 0)
                      .toFixed(0)}
                    <em> GB</em>
                  </>
                ),
                hint: "已接收累计",
              },
            ]}
          />
          {problems.length > 0 && (
            <div className="attention-list">
              {problems.map((n) => (
                <Link
                  key={n.id}
                  to={`/machines/${machine.id}/nodes/${n.id}?tab=connection`}
                >
                  <CircleAlert size={16} />
                  <span>
                    <strong>{n.name}</strong>
                    <small>
                      {n.dns === "mismatch"
                        ? "域名解析不一致，检查 AAAA 记录"
                        : n.renewalFailed
                          ? "证书续期失败，旧证书仍有 6 天有效期"
                          : machine.state !== "online"
                            ? "Agent 失联，无法判断节点状态"
                            : "配置尚未验证"}
                    </small>
                  </span>
                  <span className="attention-action">
                    查看原因 <ArrowUpRight size={14} />
                  </span>
                </Link>
              ))}
            </div>
          )}
          <Monitoring nodes={nodes} />
          <section className="panel">
            <div className="section-heading">
              <h2>节点概况</h2>
              <Button asChild variant="ghost" size="sm">
                <Link to={"?tab=nodes"}>管理节点</Link>
              </Button>
            </div>
            <NodeTable nodes={nodes} machine={machine} />
          </section>
        </>
      )}
      {tab === "nodes" && (
        <section className="panel">
          <div className="section-heading">
            <div>
              <h2>服务器上的节点</h2>
              <p>连接域名、解析和证书在节点详情内配置。</p>
            </div>
            {nodes.length > 0 && (
              <Button asChild variant="outline">
                <Link to={"/sources?source=hosted-" + machine.id}>
                  来源与分享
                </Link>
              </Button>
            )}
          </div>
          <NodeTable nodes={nodes} machine={machine} />
        </section>
      )}
      {tab === "usage" && <Usage nodes={nodes} />}
      {tab === "events" && <Events machineId={machine.id} />}
      {tab === "settings" && <MachineSettings machine={machine} />}
      <CreateNode machine={machine} open={create} onOpenChange={setCreate} />
    </div>
  );
}
function MachineSettings({ machine }: { machine: Machine }) {
  const { update } = useDemo();
  const [name, setName] = useState(machine.name);
  function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    update("修改服务器名称", (d) => {
      d.infrastructure.machines.find((m) => m.id === machine.id)!.name =
        name.trim();
      addInfraEvent(
        d.infrastructure,
        machine.id,
        undefined,
        "修改名称",
        name.trim(),
      );
    });
  }
  return (
    <section className="panel infra-settings">
      <h2>服务器设置</h2>
      <form onSubmit={save} className="infra-form">
        <Label htmlFor="rename-machine">名称</Label>
        <Input
          id="rename-machine"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          required
          pattern=".*\S.*"
        />
        <Button disabled={name.trim() === machine.name} type="submit">
          保存名称
        </Button>
      </form>
      <div className="detail-list">
        <div>
          <span>所在地区</span>
          <strong>{machine.region}</strong>
        </div>
        <div>
          <span>主机地址</span>
          <strong>{machine.address} · 保留示例地址</strong>
        </div>
        <div>
          <span>管理身份</span>
          <strong>独立机器身份 · 尚未签发</strong>
        </div>
      </div>
      <p className="hint">
        这里管理机器本身；协议、连接域名和证书随节点管理。升级、卸载、真实凭证轮换将在
        Agent 接入后开放。
      </p>
    </section>
  );
}
