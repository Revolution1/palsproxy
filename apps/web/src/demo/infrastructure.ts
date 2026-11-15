import type { ResourceRecord } from "../features/resource-records/model.ts";
import type { DemoData } from "./store.ts";

export type Machine = {
  record?: ResourceRecord;
  id: string;
  name: string;
  region: string;
  state: "online" | "offline" | "pending";
  address: string;
  cpu: number;
  memory: number;
};
export type HostedNode = {
  id: string;
  machineId: string;
  name: string;
  protocol: string;
  port: number;
  enabled: boolean;
  applied: boolean;
  external: "passed" | "failed" | "unknown";
  host: string;
  dns: "ready" | "mismatch" | "pending";
  dnsMode: "manual" | "cloudflare";
  certificate: "valid" | "pending" | "expiring";
  certificateDays: number;
  renewalFailed?: boolean;
  revision: number;
};
export type NodeUsage = {
  nodeId: string;
  memberId: string;
  connections: number;
  upload: number;
  download: number;
  monthUpload: number;
  monthDownload: number;
  upRate: number;
  downRate: number;
};
export type InfraEvent = {
  id: string;
  machineId: string;
  nodeId?: string;
  action: string;
  result: string;
  time: string;
};
export type Infrastructure = {
  machines: Machine[];
  nodes: HostedNode[];
  usage: NodeUsage[];
  events: InfraEvent[];
};
export const initialInfrastructure: Infrastructure = {
  machines: [
    {
      id: "tokyo",
      name: "东京服务器",
      region: "日本 · 东京",
      state: "online",
      address: "192.0.2.10",
      cpu: 18,
      memory: 36,
    },
    {
      id: "singapore",
      name: "新加坡备用",
      region: "新加坡",
      state: "offline",
      address: "192.0.2.20",
      cpu: 0,
      memory: 0,
    },
  ],
  nodes: [
    {
      id: "tokyo-daily",
      machineId: "tokyo",
      name: "东京日常",
      protocol: "Trojan",
      port: 443,
      enabled: true,
      applied: true,
      external: "passed",
      host: "tokyo.example.invalid",
      dns: "ready",
      dnsMode: "cloudflare",
      certificate: "valid",
      certificateDays: 52,
      revision: 3,
    },
    {
      id: "tokyo-backup",
      machineId: "tokyo",
      name: "东京备用",
      protocol: "VLESS",
      port: 8443,
      enabled: true,
      applied: true,
      external: "failed",
      host: "backup.example.invalid",
      dns: "mismatch",
      dnsMode: "manual",
      certificate: "valid",
      certificateDays: 41,
      revision: 2,
    },
    {
      id: "tokyo-home",
      machineId: "tokyo",
      name: "东京家庭",
      protocol: "Hysteria2",
      port: 443,
      enabled: true,
      applied: true,
      external: "passed",
      host: "home.example.invalid",
      dns: "ready",
      dnsMode: "cloudflare",
      certificate: "expiring",
      certificateDays: 6,
      renewalFailed: true,
      revision: 1,
    },
    {
      id: "sg-daily",
      machineId: "singapore",
      name: "新加坡日常",
      protocol: "Trojan",
      port: 443,
      enabled: true,
      applied: true,
      external: "unknown",
      host: "sg.example.invalid",
      dns: "ready",
      dnsMode: "manual",
      certificate: "valid",
      certificateDays: 32,
      revision: 2,
    },
  ],
  usage: [
    {
      nodeId: "tokyo-daily",
      memberId: "you",
      connections: 2,
      upload: 0.3,
      download: 2.1,
      monthUpload: 4,
      monthDownload: 32,
      upRate: 0.2,
      downRate: 2.4,
    },
    {
      nodeId: "tokyo-daily",
      memberId: "sam",
      connections: 1,
      upload: 0.4,
      download: 3.3,
      monthUpload: 6,
      monthDownload: 51,
      upRate: 0.3,
      downRate: 4.8,
    },
    {
      nodeId: "tokyo-home",
      memberId: "you",
      connections: 1,
      upload: 0.1,
      download: 0.3,
      monthUpload: 1,
      monthDownload: 9,
      upRate: 0.1,
      downRate: 1.2,
    },
    {
      nodeId: "tokyo-home",
      memberId: "lily",
      connections: 1,
      upload: 0.1,
      download: 0.4,
      monthUpload: 2,
      monthDownload: 12,
      upRate: 0,
      downRate: 0,
    },
    {
      nodeId: "tokyo-backup",
      memberId: "sam",
      connections: 0,
      upload: 0.2,
      download: 1,
      monthUpload: 1,
      monthDownload: 8,
      upRate: 0,
      downRate: 0,
    },
    {
      nodeId: "sg-daily",
      memberId: "sam",
      connections: 2,
      upload: 0.4,
      download: 2,
      monthUpload: 3,
      monthDownload: 17,
      upRate: 0,
      downRate: 0,
    },
  ],
  events: [
    {
      id: "ev-cert",
      machineId: "tokyo",
      nodeId: "tokyo-home",
      action: "自动续期",
      result: "DNS 授权失效 · 旧证书仍有效 6 天",
      time: "10:25 · 示例",
    },
    {
      id: "ev-dns",
      machineId: "tokyo",
      nodeId: "tokyo-backup",
      action: "外部连通检查",
      result: "AAAA 与服务器地址不一致",
      time: "10:20 · 示例",
    },
    {
      id: "ev-sync",
      machineId: "tokyo",
      nodeId: "tokyo-daily",
      action: "配置 v3 应用",
      result: "示例 ACK 与协议检查通过",
      time: "10:00 · 示例",
    },
  ],
};

export function nodeHealth(node: HostedNode, machine: Machine) {
  if (!node.enabled) return { label: "已暂停", tone: "neutral" as const };
  if (machine.state !== "online")
    return { label: "未知", tone: "amber" as const };
  if (!node.applied) return { label: "待应用", tone: "amber" as const };
  if (node.external === "failed" || node.dns === "mismatch")
    return { label: "不可用", tone: "red" as const };
  if (
    node.external === "unknown" ||
    node.dns === "pending" ||
    node.certificate === "pending"
  )
    return { label: "未验证", tone: "amber" as const };
  if (node.certificate === "expiring")
    return { label: "需关注", tone: "amber" as const };
  return { label: "正常", tone: "neutral" as const };
}
export function knownOnline(infra: Infrastructure, nodes: HostedNode[]) {
  const observable = nodes.filter(
    (n) =>
      n.enabled &&
      n.applied &&
      infra.machines.find((m) => m.id === n.machineId)?.state === "online",
  );
  return new Set(
    infra.usage
      .filter(
        (u) => u.connections > 0 && observable.some((n) => n.id === u.nodeId),
      )
      .map((u) => u.memberId),
  );
}
export function addInfraEvent(
  infra: Infrastructure,
  machineId: string,
  nodeId: string | undefined,
  action: string,
  result: string,
) {
  infra.events.unshift({
    id: crypto.randomUUID(),
    machineId,
    nodeId,
    action,
    result,
    time: new Date().toLocaleTimeString("zh-CN") + " · 演示操作",
  });
}
export function syncHostedSources(data: DemoData) {
  for (const machine of data.infrastructure.machines) {
    const sourceId = "hosted-" + machine.id;
    const nodes = data.infrastructure.nodes.filter(
      (n) => n.machineId === machine.id,
    );
    if (!nodes.length) continue;
    const available = nodes.filter((n) =>
      ["正常", "需关注"].includes(nodeHealth(n, machine).label),
    );
    let source = data.sources.find((s) => s.id === sourceId);
    if (!source) {
      source = {
        id: sourceId,
        name: machine.name + " · 自建节点",
        owner: "you",
        sharing: "private",
        kind: "selfhosted",
        machineId: machine.id,
        nodes: 0,
        status: "pending",
      };
      data.sources.push(source);
    }
    source.nodes = available.length;
    if (source.status !== "quarantined")
      source.status = available.length ? "ready" : "pending";
    source.manualNodes = available.map((n) => ({
      id: n.id,
      name: n.name,
      protocol: n.protocol,
      region: machine.region,
    }));
  }
}
export function validateNodeDraft(
  machine: Machine,
  nodes: HostedNode[],
  draft: { name: string; host: string; port: number; protocol: string },
) {
  if (machine.state !== "online") return "先模拟 Agent 接入，才能创建节点。";
  if (!draft.name.trim()) return "请填写节点名称。";
  if (
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+example\.invalid$/.test(
      draft.host,
    )
  )
    return "演示域名请使用 tokyo.example.invalid 这样的子域名，不填写真实地址。";
  if (!Number.isInteger(draft.port) || draft.port < 1 || draft.port > 65535)
    return "端口应为 1–65535 的整数。";
  const transport = (p: string) => (p === "Hysteria2" ? "udp" : "tcp");
  if (
    nodes.some(
      (n) =>
        n.machineId === machine.id &&
        n.port === draft.port &&
        transport(n.protocol) === transport(draft.protocol),
    )
  )
    return "这个传输类型的端口已被占用，请换一个端口。";
  if (nodes.some((n) => n.host === draft.host))
    return "这个示例域名已绑定其他节点，请换一个名称。";
  return "";
}
