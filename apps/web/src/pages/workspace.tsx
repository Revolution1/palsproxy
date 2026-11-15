import { RecordPanel } from "../features/resource-records/record-panel";
import { HelpTip } from "../components/help-tip";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Copy, Link2, RefreshCw } from "lucide-react";
import { useDemo } from "../demo/context";
import { visibleSource, type Profile } from "../demo/store";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  Heading,
  Empty,
  Modal,
  copyText,
  Badge,
} from "../components/ui/common";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs";
import { SubscriptionEditor } from "../features/subscriptions/editor";
import {
  prepareDemoSubscription,
  demoEndpoint,
  type SubscriptionDraft,
} from "../features/subscriptions/model";
import { Nodes } from "../features/subscriptions/nodes";
import {
  ReadonlyCode,
  scriptSample,
  templateSample,
  OutputPreview,
} from "../features/subscriptions/code-samples";
export default function Workspace() {
  const { id } = useParams();
  const { data } = useDemo();
  const profile = data.profiles.find((p) => p.id === id);
  return profile ? (
    <SubscriptionDetail key={profile.id} profile={profile} />
  ) : (
    <Empty title="订阅不存在">
      <Link to="/subscriptions">返回我的订阅</Link>
    </Empty>
  );
}
function SubscriptionDetail({ profile: p }: { profile: Profile }) {
  const { data, update, notify } = useDemo();
  const [search, setSearch] = useSearchParams();
  const requested = search.get("tab") ?? "overview";
  const tab =
    (
      {
        endpoints: "overview",
        test: "advanced",
        code: "advanced",
        nodes: "inputs",
      } as Record<string, string>
    )[requested] ?? requested;
  const [draft, setDraft] = useState<SubscriptionDraft>({
    name: p.name,
    target: p.target,
    sources: p.sources,
    recipe: p.recipe,
    selectionMode: p.selectionMode ?? "follow",
    nodeIds: p.nodeIds ?? [],
  });
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{
    count: number;
    signature: string;
  }>();
  const [output, setOutput] = useState(false);
  const [confirm, setConfirm] = useState<"reset" | "pause" | null>(null);
  const dirty =
    JSON.stringify(draft) !==
    JSON.stringify({
      name: p.name,
      target: p.target,
      sources: p.sources,
      recipe: p.recipe,
      selectionMode: p.selectionMode ?? "follow",
      nodeIds: p.nodeIds ?? [],
    });
  const signature = JSON.stringify({
    draft,
    sources: data.sources,
    groups: data.groups,
  });
  const canCopy =
    !!p.endpoint &&
    !p.paused &&
    p.sources.every((id) => {
      const s = data.sources.find((s) => s.id === id);
      return s?.status === "ready" && visibleSource(s, data);
    });
  function save() {
    try {
      const nodes = prepareDemoSubscription(draft, data);
      update(`${p.name} · 保存并更新订阅`, (d) => {
        const item = d.profiles.find((x) => x.id === p.id)!;
        Object.assign(item, draft, {
          name: draft.name.trim(),
          revision: item.revision + 1,
          releasedRevision: item.revision + 1,
          testedRevision: item.revision + 1,
          releasedNodes: nodes,
          testedNodes: nodes,
          endpoint: item.endpoint ?? demoEndpoint(item.id),
        });
      });
      setDraft({ ...draft, name: draft.name.trim() });
      setError("");
      setPreview(undefined);
      setSearch({ tab: "overview" });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function run() {
    try {
      const nodes = prepareDemoSubscription(draft, data);
      setPreview({ count: nodes.length, signature });
      setError("");
    } catch (e) {
      setError((e as Error).message);
      setPreview(undefined);
    }
  }
  return (
    <>
      <Link className="back-link" to="/subscriptions">
        <ArrowLeft size={16} />
        我的订阅
      </Link>
      <Heading
        title={p.name}
        description={`${p.target} · ${p.sources.length} 个来源 · ${p.paused ? "已暂停" : "示例配置已生成"}`}
        action={
          <Button
            disabled={!canCopy}
            onClick={() => copyText(p.endpoint!, notify)}
          >
            <Copy size={16} />
            复制链接
          </Button>
        }
      />
      {search.get("created") && (
        <div className="definition-strip">
          <Link2 size={20} />
          <p>
            <strong>订阅已创建，默认链接已准备好。</strong>{" "}
            这是不可连接的演示地址，请点击复制体验流程。
          </p>
        </div>
      )}
      <Tabs
        value={tab}
        onValueChange={(v) => setSearch({ tab: v })}
        className="mb-6"
      >
        <TabsList className="max-w-full overflow-x-auto justify-start">
          {[
            ["overview", "概览"],
            ["inputs", "来源与节点"],
            ["advanced", "高级设置"],
            ["history", "更新记录"],
          ].map(([v, label]) => (
            <TabsTrigger key={v} value={v}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {dirty && (
        <p className="hint mb-4">
          有未应用的修改，当前链接仍使用已保存配置。切换页签会保留本次编辑。
        </p>
      )}
      {error && (
        <p role="alert" className="error mb-4">
          {error}
        </p>
      )}
      {tab === "overview" && (
        <>
          <section className="panel link-panel">
            <div className="section-heading">
              <div>
                <h2>
                  订阅链接
                  <HelpTip label="订阅链接">
                    复制给客户端导入。保存订阅配置通常不改变此链接；重置链接会替换入口，但不能撤回已经下载的节点凭证。
                  </HelpTip>
                </h2>
                <p>复制到客户端使用；修改订阅后，无需更换链接。</p>
              </div>
              <Badge>{p.paused ? "已暂停" : "默认链接 · 演示"}</Badge>
            </div>
            <div className="link-copy">
              <Input
                aria-label="默认订阅链接"
                readOnly
                value={p.endpoint ?? "尚未生成"}
              />
              <Button
                disabled={!canCopy}
                onClick={() => copyText(p.endpoint!, notify)}
              >
                <Copy size={16} />
                复制链接
              </Button>
            </div>
            <div className="row mt-4">
              <Button variant="outline" onClick={() => setConfirm("reset")}>
                重置链接
              </Button>
              <Button variant="ghost" onClick={() => setConfirm("pause")}>
                {p.paused ? "恢复订阅" : "暂停订阅"}
              </Button>
            </div>
            <p className="hint">
              demo.invalid
              是演示地址，不能实际连接。链接标签不是设备身份；当前只演示一个默认入口。
            </p>
            {!canCopy && !p.paused && (
              <p role="alert">
                来源尚未可用或授权已改变，请修改来源后重新保存。
              </p>
            )}
          </section>
          <RecordPanel
            value={p.record}
            caption="这份订阅默认链接的手动记录，不累加来源成本、不统计链接实际流量，也不改变链接。"
            onSave={(record) =>
              update("保存订阅链接成本与流量记录", (d) => {
                d.profiles.find((item) => item.id === p.id)!.record = record;
              })
            }
          />
          <div className="overview-grid">
            <section className="panel">
              <div className="section-heading">
                <h2>来源与节点</h2>
                <Button
                  variant="ghost"
                  onClick={() => setSearch({ tab: "inputs" })}
                >
                  修改来源
                </Button>
              </div>
              {p.sources.map((id) => (
                <p key={id}>
                  {data.sources.find((s) => s.id === id)?.name ?? "来源已移除"}
                </p>
              ))}
              <p className="hint">
                基础配置 {p.releasedNodes?.length ?? 0} 个节点 ·{" "}
                {p.selectionMode === "fixed" ? "指定节点" : "自动跟随来源"}
              </p>
            </section>
            <section className="panel">
              <div className="section-heading">
                <h2>配置方式</h2>
                <Button
                  variant="ghost"
                  onClick={() => setSearch({ tab: "advanced" })}
                >
                  高级设置
                </Button>
              </div>
              <p>
                内置合并 · {p.recipe === "minimal-v1" ? "轻量出行" : "日常均衡"}
              </p>
              <p className="hint">没有使用自定义处理脚本。</p>
              <Button variant="outline" onClick={() => setOutput(true)}>
                查看生成结果
              </Button>
            </section>
          </div>
        </>
      )}
      {tab === "inputs" && (
        <>
          <section className="panel mb-6">
            <SubscriptionEditor value={draft} onChange={setDraft} />
            <div className="form-actions">
              <Button
                variant="outline"
                onClick={() => {
                  setDraft({
                    name: p.name,
                    target: p.target,
                    sources: p.sources,
                    recipe: p.recipe,
                    selectionMode: p.selectionMode ?? "follow",
                    nodeIds: p.nodeIds ?? [],
                  });
                  setError("");
                }}
              >
                放弃修改
              </Button>
              <Button onClick={save}>
                <RefreshCw size={16} />
                保存并更新
              </Button>
            </div>
          </section>
          <Nodes profile={p} />
        </>
      )}
      {tab === "advanced" && (
        <>
          <section className="panel mb-6">
            <h2>
              自定义处理
              <HelpTip label="自定义处理">
                配置模板决定输出结构，处理脚本改变节点列表。代码计划通过 API
                上传、在本地调试；网页只读查看，当前未接通真实上传与执行。
              </HelpTip>
            </h2>
            <p className="hint">
              当前订阅使用内置合并。模板定义配置结构，脚本处理节点，生成结果是另一个对象。
            </p>
            <div className="overview-grid">
              <div>
                <h3>配置模板 · YAML 示例</h3>
                <ReadonlyCode language="YAML" code={templateSample} />
              </div>
              <div>
                <h3>处理脚本 · 未绑定</h3>
                <ReadonlyCode language="JavaScript" code={scriptSample} />
              </div>
            </div>
            <Button asChild variant="outline">
              <Link to="/recipes">模板与脚本</Link>
            </Button>
            <p className="hint">
              示例不执行。代码在本地编写并通过 API 上传，真实执行器尚未接入。
            </p>
          </section>
          <section className="panel">
            <div className="section-heading">
              <div>
                <h2>
                  仅试运行
                  <HelpTip label="仅试运行">
                    检查当前选择并预览结果，不替换已保存的配置和链接。这里运行的是演示规则，尚未执行真实用户脚本。
                  </HelpTip>
                </h2>
                <p>检查当前编辑的来源与节点选择，不改变使用中的配置。</p>
              </div>
              <Button variant="outline" onClick={run}>
                试运行当前配置
              </Button>
            </div>
            {preview && (
              <p role="status">
                {preview.signature === signature
                  ? `演示检查通过：${preview.count} 个节点摘要，未应用到订阅。`
                  : "配置或来源已改变，请重新试运行。"}
              </p>
            )}
            <div className="form-actions">
              <Button variant="outline" onClick={() => setOutput(true)}>
                查看当前生成结果
              </Button>
              <Button onClick={save}>保存并更新</Button>
            </div>
          </section>
        </>
      )}
      {tab === "history" && (
        <section className="panel">
          <h2>更新记录</h2>
          <p className="hint">
            当前演示版本 v{p.releasedRevision ?? p.revision}
            。历史恢复和真实自动同步尚未接入。
          </p>
          <ul className="update-list">
            {data.events
              .filter((e) => e.action.includes(p.name))
              .slice(0, 10)
              .map((e) => (
                <li key={e.id}>
                  <strong>{e.action}</strong>
                  <small>{e.time}</small>
                </li>
              ))}
          </ul>
        </section>
      )}
      <Modal
        title="生成结果 · 节点摘要"
        description="用于观察输出；不是模板或处理脚本。"
        open={output}
        onOpenChange={setOutput}
        className="sm:max-w-[720px]"
      >
        <OutputPreview profile={p} />
      </Modal>
      <Modal
        title={
          confirm === "reset"
            ? "重置订阅链接"
            : p.paused
              ? "恢复订阅"
              : "暂停订阅"
        }
        description={
          confirm === "reset"
            ? "旧演示地址将被替换。真实服务中，重置不会撤回已下载的节点凭证。"
            : "操作影响此订阅的全部链接，不影响来源或其他人的订阅。"
        }
        open={!!confirm}
        onOpenChange={(v) => !v && setConfirm(null)}
      >
        <div className="form-actions">
          <Button variant="outline" onClick={() => setConfirm(null)}>
            取消
          </Button>
          <Button
            onClick={() => {
              update(
                confirm === "reset"
                  ? "重置订阅链接"
                  : p.paused
                    ? "恢复订阅"
                    : "暂停订阅",
                (d) => {
                  const item = d.profiles.find((x) => x.id === p.id)!;
                  if (confirm === "reset")
                    item.endpoint = demoEndpoint(item.id);
                  else item.paused = !item.paused;
                },
              );
              setConfirm(null);
            }}
          >
            确认
          </Button>
        </div>
      </Modal>
    </>
  );
}
