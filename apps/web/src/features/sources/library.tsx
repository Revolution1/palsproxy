import { RecordPanel, RecordSummary } from "../resource-records/record-panel";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Plus,
  Search,
  ArrowUpRight,
  Radio,
  Users,
  RefreshCw,
} from "lucide-react";
import { useDemo } from "../../demo/context";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { Badge, Heading, Modal, Empty } from "../../components/ui/common";
import { SourceModal } from "./source-dialog";
import { visibleSource } from "../../demo/store";
import { DistributionPreview } from "./distribution-preview";
export default function Library() {
  const { data, update } = useDemo();
  const [params] = useSearchParams();
  const [view, setView] = useState(params.get("owner") ? "shared" : "all");
  const [q, setQ] = useState("");
  const [add, setAdd] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [detail, setDetail] = useState<string | undefined>(
    params.get("source") ?? undefined,
  );
  const source = data.sources.find((s) => s.id === detail);
  const items = data.sources.filter(
    (s) =>
      visibleSource(s, data) &&
      (!params.get("owner") || s.owner === params.get("owner")) &&
      (view === "all" ||
        (view === "mine" ? s.owner === "you" : s.owner !== "you")) &&
      s.name.includes(q),
  );
  return (
    <>
      <Heading
        eyebrow="01 / INPUT"
        title="来源库"
        help="来源是一组输入节点，可以来自其他订阅、手动录入或自建服务器。先添加或选择来源，再用于自己的订阅。"
        description="这里是输入。导入订阅、手动添加节点，或使用朋友分享给你的来源。"
        action={
          <Button onClick={() => setAdd(true)}>
            <Plus size={16} />
            添加来源
          </Button>
        }
      />
      <div className="definition-strip">
        <Radio size={20} />
        <p>
          <strong>来源提供节点，订阅组合节点。</strong>{" "}
          选好来源后，点击“用于订阅”生成自己的客户端配置。
        </p>
      </div>
      <div className="toolbar">
        <Tabs value={view} onValueChange={setView}>
          <TabsList>
            <TabsTrigger value="all">全部可用</TabsTrigger>
            <TabsTrigger value="mine">我添加的</TabsTrigger>
            <TabsTrigger value="shared">朋友分享的</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="search">
          <Search size={16} />
          <Input
            aria-label="搜索来源"
            placeholder="搜索来源名称"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      <div className="source-grid">
        {items.map((s) => (
          <article className="panel source-card" key={s.id}>
            <div className="row between">
              <span className="tile-icon">
                <Radio size={22} />
              </span>
              <Badge tone={s.status === "ready" ? "green" : "amber"}>
                {s.status === "ready"
                  ? "示例快照可用"
                  : s.status === "pending"
                    ? "等待检查"
                    : "已隔离"}
              </Badge>
            </div>
            <h2>{s.name}</h2>
            <p>
              {s.kind === "selfhosted"
                ? "自建节点"
                : s.kind === "manual"
                  ? "手动节点"
                  : "上游订阅"}{" "}
              ·{" "}
              {s.owner === "you"
                ? "由我添加"
                : `${data.members.find((m) => m.id === s.owner)?.name} 分享`}
            </p>
            <div className="source-facts">
              <div>
                <span>候选节点</span>
                <strong>
                  {s.status === "pending" ? "待解析" : `${s.nodes} 个`}
                </strong>
              </div>
              <div>
                <span>使用范围</span>
                <strong>
                  {s.sharing === "private"
                    ? "仅自己"
                    : s.sharing === "groups"
                      ? "指定分组"
                      : "朋友圈"}
                </strong>
              </div>
            </div>
            <p className="hint">
              {s.distribution
                ? `${s.distribution.windowHours} 小时内最多分发给 ${s.distribution.maxIps} 个 IP · 演示`
                : "未设置分发 IP 限制"}
            </p>
            <RecordSummary
              value={
                s.kind === "selfhosted"
                  ? data.infrastructure.machines.find(
                      (m) => m.id === s.machineId,
                    )?.record
                  : s.record
              }
            />
            <div className="card-footer">
              <Button variant="outline" onClick={() => setDetail(s.id)}>
                查看来源
              </Button>
              <Button
                disabled={s.status !== "ready"}
                asChild={s.status === "ready"}
              >
                {s.status === "ready" ? (
                  <Link to={`/subscriptions/new?source=${s.id}`}>
                    用于订阅
                    <ArrowUpRight size={15} />
                  </Link>
                ) : (
                  <span>检查后可用</span>
                )}
              </Button>
            </div>
          </article>
        ))}
      </div>
      {!items.length && (
        <Empty title="没有符合条件的来源">
          <Button
            variant="outline"
            onClick={() => {
              setQ("");
              setView("all");
            }}
          >
            清除筛选
          </Button>
        </Empty>
      )}
      <SourceModal open={add} onOpenChange={setAdd} />
      <SourceModal
        source={data.sources.find((s) => s.id === editing)}
        open={!!editing}
        onOpenChange={(v) => !v && setEditing(undefined)}
      />
      <Modal
        title={source?.name ?? "来源详情"}
        description="输入来源的状态与共享设置；演示不展示或保存真实上游地址。"
        open={!!source}
        onOpenChange={(v) => !v && setDetail(undefined)}
      >
        {source && (
          <>
            <RecordPanel
              value={
                source.kind === "selfhosted"
                  ? data.infrastructure.machines.find(
                      (m) => m.id === source.machineId,
                    )?.record
                  : source.record
              }
              caption={
                source.kind === "selfhosted"
                  ? "沿用服务器记录，在对应服务器详情中编辑；此处不重复记账。"
                  : "由来源所有者填写，对可以查看此来源的成员可见；仅供参考，不参与分发限制。"
              }
              onSave={
                source.owner === "you" && source.kind !== "selfhosted"
                  ? (record) =>
                      update("保存来源成本与流量记录", (d) => {
                        d.sources.find((s) => s.id === source.id)!.record =
                          record;
                      })
                  : undefined
              }
            />
            <div className="detail-list">
              <div>
                <span>所有者</span>
                <strong>
                  {data.members.find((m) => m.id === source.owner)?.name}
                </strong>
              </div>
              <div>
                <span>节点数量</span>
                <strong>
                  {source.status === "pending" ? "待解析" : source.nodes}
                </strong>
              </div>
              <div>
                <span>
                  {source.kind === "manual" || source.kind === "selfhosted"
                    ? "节点连接参数"
                    : "上游订阅地址（输入）"}
                </span>
                <code>•••• · 不显示凭证</code>
              </div>
            </div>
            {(source.kind === "manual" || source.kind === "selfhosted") && (
              <ul className="my-3">
                {source.manualNodes?.map((n, i) => (
                  <li key={i}>
                    {n.name} · {n.protocol}
                  </li>
                ))}
              </ul>
            )}
            {source.owner === "you" ? (
              <>
                <p className="hint">
                  分享范围：
                  {source.sharing === "private"
                    ? "仅自己"
                    : source.sharing === "circle"
                      ? "整个朋友圈"
                      : data.groups
                          .filter((g) => source.groupIds?.includes(g.id))
                          .map((g) => g.name)
                          .join("、")}
                </p>
                <Button
                  onClick={() => {
                    setDetail(undefined);
                    setEditing(source.id);
                  }}
                >
                  编辑来源、分享与限制
                </Button>
                <div className="form-actions">
                  {source.kind === "selfhosted" && (
                    <Button asChild variant="outline">
                      <Link to={"/machines/" + source.machineId + "?tab=nodes"}>
                        管理服务器节点
                      </Link>
                    </Button>
                  )}
                  {source.kind !== "selfhosted" && (
                    <Button
                      variant="outline"
                      disabled={
                        source.status === "quarantined" ||
                        source.kind === "manual"
                      }
                      onClick={() =>
                        update("载入示例快照", (d) => {
                          const s = d.sources.find((x) => x.id === source.id)!;
                          s.status = "ready";
                          s.nodes = 8;
                        })
                      }
                    >
                      <RefreshCw size={15} />
                      载入示例快照
                    </Button>
                  )}
                  <Button asChild variant="outline">
                    <Link
                      to={
                        source.kind === "selfhosted"
                          ? "/machines/" + source.machineId + "?tab=usage"
                          : "/circle?tab=sharing"
                      }
                    >
                      <Users size={15} />
                      谁在使用
                    </Link>
                  </Button>
                </div>
              </>
            ) : (
              <p className="hint">
                你可以使用已授权的来源，不能替贡献者修改共享范围。
              </p>
            )}
            {source.owner === "you" && source.kind !== "selfhosted" && (
              <DistributionPreview key={source.id} source={source} />
            )}
            <p className="hint">
              {source.kind === "selfhosted"
                ? "此处管理分享范围；在线成员与流量请查看服务器使用情况。真实授权与用量上报尚未接入。"
                : "名额分配与真实抓取尚未接通，不能用原型保护真实账户。"}
            </p>
          </>
        )}
      </Modal>
    </>
  );
}
