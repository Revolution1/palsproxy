import type { ResourceRecord } from "../features/resource-records/model.ts";
import { canUseSource } from "../../../../packages/subscriptions/src/distribution.ts";
import {
  initialInfrastructure,
  syncHostedSources,
  type Infrastructure,
} from "./infrastructure.ts";
export type Source = {
  record?: ResourceRecord;
  id: string;
  name: string;
  sharing: "private" | "circle" | "groups";
  kind?: "subscription" | "manual" | "selfhosted";
  machineId?: string;
  groupIds?: string[];
  distribution?: { maxIps: number; windowHours: number };
  manualNodes?: {
    id?: string;
    name: string;
    protocol: string;
    region: string;
  }[];
  owner?: string;
  nodes: number;
  status: "ready" | "pending" | "quarantined";
};
export type Profile = {
  record?: ResourceRecord;
  selectionMode?: "follow" | "fixed";
  nodeIds?: string[];
  paused?: boolean;
  id: string;
  name: string;
  target: string;
  sources: string[];
  recipe: string;
  revision: number;
  testedRevision?: number;
  releasedRevision?: number;
  endpoint?: string;
  deviceName?: string;
  testedNodes?: NodeSummary[];
  releasedNodes?: NodeSummary[];
};
export type Member = {
  id: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "member";
  active: boolean;
  credentialsRevoked?: boolean;
};
export type NodeSummary = {
  id: string;
  name: string;
  protocol: string;
  region: string;
  sourceId: string;
  sourceName: string;
};
export type DemoData = {
  infrastructure: Infrastructure;
  groups: { id: string; name: string; members: string[] }[];
  usage: {
    sourceId: string;
    memberId: string;
    slots: number;
    state: "distributed" | "bound" | "revoked";
    last: string;
  }[];
  sources: Source[];
  profiles: Profile[];
  members: Member[];
  site: {
    name: string;
    description: string;
    help: string;
    language: string;
    timezone: string;
  };
  invitations: { id: string; email: string; active: boolean }[];
  keys: { id: string; name: string; scope: string; active: boolean }[];
  notices: { id: string; title: string; published: boolean }[];
  events: { id: string; action: string; time: string }[];
};
export const initialData: DemoData = {
  infrastructure: structuredClone(initialInfrastructure),
  groups: [
    { id: "close", name: "好友", members: ["you", "sam", "lily"] },
    { id: "travel", name: "旅行伙伴", members: ["you", "sam"] },
  ],
  usage: [
    {
      sourceId: "src-share",
      memberId: "sam",
      slots: 1,
      state: "distributed",
      last: "今天 09:20 · 示例",
    },
    {
      sourceId: "src-share",
      memberId: "lily",
      slots: 0,
      state: "bound",
      last: "尚未获取",
    },
  ],
  sources: [
    {
      id: "src-personal",
      name: "我的机场订阅",
      owner: "you",
      sharing: "private",
      nodes: 8,
      status: "ready",
    },
    {
      id: "src-friends",
      name: "Sam 的亚洲线路",
      owner: "sam",
      sharing: "circle",
      nodes: 12,
      status: "ready",
    },
    {
      id: "src-backup",
      name: "备用订阅",
      owner: "you",
      sharing: "private",
      nodes: 0,
      status: "pending",
    },
  ],
  profiles: [
    {
      id: "daily",
      name: "日常连接",
      target: "Clash Meta",
      sources: ["src-personal", "src-friends"],
      recipe: "balanced-v1",
      revision: 1,
      testedRevision: 1,
      releasedRevision: 1,
      endpoint: "https://demo.invalid/sub/daily/device-example",
    },
    {
      id: "travel",
      name: "出门在外",
      target: "sing-box",
      sources: ["src-friends"],
      recipe: "balanced-v1",
      revision: 1,
    },
  ],
  members: [
    {
      id: "you",
      name: "Alex",
      email: "alex@example.invalid",
      role: "owner",
      active: true,
    },
    {
      id: "sam",
      name: "Sam",
      email: "sam@example.invalid",
      role: "member",
      active: true,
    },
    {
      id: "lily",
      name: "Lily",
      email: "lily@example.invalid",
      role: "member",
      active: true,
    },
  ],
  site: {
    name: "PalsProxy",
    description: "朋友的连接，自己的选择。",
    help: "",
    language: "简体中文",
    timezone: "Asia/Shanghai",
  },
  invitations: [
    { id: "invite-example", email: "new-pal@example.invalid", active: true },
  ],
  keys: [
    {
      id: "key-example",
      name: "本地 coding agent",
      scope: "编辑草稿",
      active: true,
    },
  ],
  notices: [
    { id: "notice-example", title: "欢迎来到我们的共享空间", published: true },
  ],
  events: [
    {
      id: "event-example",
      action: "日常连接 · 示例版本 v1 已发布",
      time: "演示初始记录",
    },
  ],
};
export const targets = [
  "Clash",
  "Clash Meta",
  "sing-box",
  "Shadowrocket",
  "Surge",
  "Surfboard",
  "Loon",
  "Stash",
  "Quantumult X",
  "URI/Base64",
];
export const recipes = [
  {
    id: "balanced-v1",
    name: "日常均衡",
    version: "v1",
    description: "合并输入，按地区分组，保留直连规则。",
  },
  {
    id: "minimal-v1",
    name: "轻量出行",
    version: "v1",
    description: "精简分组，适合手机和临时设备。",
  },
];

export function demoNodes(
  sources: Source[],
  recipe = "balanced-v1",
): NodeSummary[] {
  const nodes = sources.flatMap((source) =>
    source.kind === "manual" || source.kind === "selfhosted"
      ? (source.status === "ready" ? (source.manualNodes ?? []) : []).map(
          (node, i) => ({
            ...node,
            id: node.id ?? source.id + "-" + i,
            sourceId: source.id,
            sourceName: source.name,
          }),
        )
      : Array.from(
          { length: source.status === "ready" ? source.nodes : 0 },
          (_, i) => ({
            id: source.id + "-" + i,
            name:
              ["日本", "新加坡", "香港", "美国"][i % 4] +
              " " +
              String(i + 1).padStart(2, "0"),
            protocol: i % 2 ? "Trojan" : "VLESS",
            region: ["日本", "新加坡", "香港", "美国"][i % 4],
            sourceId: source.id,
            sourceName: source.name,
          }),
        ),
  );
  return recipe === "minimal-v1" ? nodes.slice(0, 4) : nodes;
}
initialData.sources.push({
  id: "src-share",
  name: "我分享的备用线路",
  owner: "you",
  sharing: "circle",
  nodes: 4,
  status: "ready",
});
initialData.profiles[0]!.releasedNodes = demoNodes(
  initialData.sources.filter((s) =>
    initialData.profiles[0]!.sources.includes(s.id),
  ),
);
initialData.profiles[0]!.testedNodes = structuredClone(
  initialData.profiles[0]!.releasedNodes,
);

export function visibleSource(
  source: Source,
  data: DemoData,
  memberId = "you",
) {
  return canUseSource(source, memberId, data.groups);
}

syncHostedSources(initialData);
for (const profile of initialData.profiles) {
  profile.releasedRevision = profile.revision;
  profile.releasedNodes = demoNodes(
    initialData.sources.filter((s) => profile.sources.includes(s.id)),
    profile.recipe,
  );
  profile.endpoint ??= `https://demo.invalid/sub/${profile.id}/default-example`;
}
