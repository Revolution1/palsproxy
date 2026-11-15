import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Users } from "lucide-react";
import { useDemo } from "../../demo/context";
import {
  addInfraEvent,
  nodeHealth,
  type HostedNode,
  type Machine,
} from "../../demo/infrastructure";
import { Button } from "../../components/ui/button";
import { Heading, Badge, Modal } from "../../components/ui/common";
import { DemoNote, InfraTabs, Events } from "./shared";
import { Usage } from "./usage";
import { Monitoring } from "./monitoring";
import { DomainInspector } from "./domains";
export default function NodeDetail({
  node,
  machine,
}: {
  node: HostedNode;
  machine: Machine;
}) {
  const { data, update } = useDemo();
  const [params] = useSearchParams(),
    [confirm, setConfirm] = useState(false);
  const tabs: [string, string][] = [
    ["overview", "运行概览"],
    ["usage", "使用情况"],
    ["connection", "连接与证书"],
    ["events", "事件"],
  ];
  const tab = ["domains", "settings"].includes(params.get("tab") ?? "")
      ? "connection"
      : tabs.some(([id]) => id === params.get("tab"))
        ? params.get("tab")
        : "overview",
    health = nodeHealth(node, machine);
  const fresh = machine.state === "online";
  return (
    <div className="infra-workspace">
      <Link className="back-link" to={"/machines/" + machine.id + "?tab=nodes"}>
        <ArrowLeft size={16} />
        {machine.name}
      </Link>
      <Heading
        title={node.name}
        description={`${node.protocol} · ${node.host}:${node.port} · ${health.label}`}
        action={
          <Button
            variant="outline"
            disabled={!fresh}
            onClick={() => setConfirm(true)}
          >
            {node.enabled ? "暂停节点" : "恢复节点"}
          </Button>
        }
      />
      <DemoNote />
      <InfraTabs items={tabs} />
      {tab === "overview" && (
        <>
          <Monitoring nodes={[node]} />
          <section className="panel">
            <div className="section-heading">
              <h2>健康检查</h2>
              <Badge tone={health.tone}>{health.label}</Badge>
            </div>
            <div className="infra-checks">
              {[
                [
                  "管理连接",
                  fresh ? "Agent 在线" : "Agent 失联",
                  "只代表控制通信",
                ],
                [
                  "配置同步",
                  node.applied
                    ? "已应用 v" + node.revision
                    : "等待应用 v" + node.revision,
                  "期望版本 v" + node.revision,
                ],
                [
                  "本机监听",
                  !fresh
                    ? "未知"
                    : !node.enabled
                      ? "已暂停"
                      : node.applied
                        ? "示例监听正常"
                        : "未启动",
                  "TCP / UDP 按协议区分",
                ],
                [
                  "入口解析",
                  node.dns === "ready"
                    ? "解析一致"
                    : node.dns === "mismatch"
                      ? "AAAA 不一致"
                      : "待检查",
                  node.host,
                ],
                [
                  "证书部署",
                  node.certificate === "pending"
                    ? "尚未部署"
                    : "剩余 " + node.certificateDays + " 天",
                  node.renewalFailed
                    ? "续期失败，旧证书仍有效"
                    : "仅展示安全摘要",
                ],
                [
                  "协议与出口",
                  !node.enabled
                    ? "暂停探测"
                    : !fresh
                      ? "未知"
                      : node.external === "passed"
                        ? "示例检查通过"
                        : node.external === "failed"
                          ? "检查失败"
                          : "未验证",
                  "新加坡探测点 · 固定目标 · 示例 10:30",
                ],
              ].map(([label, value, hint]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{value}</strong>
                  <p>{hint}</p>
                </div>
              ))}
            </div>
            <div className="row wrap">
              <Button asChild variant="outline">
                <Link to={`?tab=connection`}>查看解析与证书</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to={`?tab=usage`}>
                  <Users size={16} />
                  查看使用成员
                </Link>
              </Button>
            </div>
          </section>
          <section className="panel">
            <h2>用于订阅</h2>
            <p>
              这个节点由「
              {data.sources.find((s) => s.id === "hosted-" + machine.id)?.name}
              」统一管理分享范围。
            </p>
            <Button asChild variant="outline">
              <Link to={"/sources?source=hosted-" + machine.id}>
                查看来源与分享设置
              </Link>
            </Button>
            <p className="hint">
              只有通过示例检查且未暂停的节点进入可选来源。真实凭证撤销和已下载配置失效尚未实现。
            </p>
          </section>
        </>
      )}
      {tab === "usage" && <Usage nodes={[node]} />}
      {tab === "connection" && (
        <section className="panel">
          <h2>连接与证书</h2>
          <p className="hint">
            {node.protocol} + TLS · {node.port}/
            {node.protocol === "Hysteria2" ? "UDP" : "TCP"} ·
            域名和证书仅用于这个节点。
          </p>
          <DomainInspector node={node} />
        </section>
      )}
      {tab === "events" && <Events machineId={machine.id} nodeId={node.id} />}
      <Modal
        open={confirm}
        onOpenChange={setConfirm}
        title={node.enabled ? "暂停这个节点？" : "恢复这个节点？"}
        description="仅修改演示状态。真实系统需要等待 Agent 应用确认，已下载连接不能仅靠修改列表收回。"
      >
        <p>
          {node.enabled
            ? "暂停后，这个节点将从自建来源候选列表移除；已有示例使用记录保留。"
            : "恢复后仍须满足配置、域名与健康检查，才能重新进入自建来源。"}
        </p>
        <div className="form-actions">
          <Button variant="outline" onClick={() => setConfirm(false)}>
            取消
          </Button>
          <Button
            onClick={() => {
              update(node.enabled ? "暂停示例节点" : "恢复示例节点", (d) => {
                const n = d.infrastructure.nodes.find((n) => n.id === node.id)!;
                n.enabled = !n.enabled;
                d.infrastructure.usage
                  .filter((u) => u.nodeId === n.id)
                  .forEach((u) => {
                    u.connections = 0;
                    u.upRate = 0;
                    u.downRate = 0;
                  });
                addInfraEvent(
                  d.infrastructure,
                  n.machineId,
                  n.id,
                  n.enabled ? "恢复节点" : "暂停节点",
                  "示例状态已更新；在线快照清空，历史流量保留",
                );
              });
              setConfirm(false);
            }}
          >
            确认{node.enabled ? "暂停" : "恢复"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
