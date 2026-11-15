import { HelpTip } from "../../components/help-tip";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { useDemo } from "../../demo/context";
import { targets, recipes, visibleSource, demoNodes } from "../../demo/store";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Checkbox } from "../../components/ui/checkbox";
import { SelectField } from "../../components/fields";
import { SourceModal } from "../sources/source-dialog";
import type { SubscriptionDraft } from "./model";
export function SubscriptionEditor({
  value,
  onChange,
}: {
  value: SubscriptionDraft;
  onChange: (draft: SubscriptionDraft) => void;
}) {
  const { data, update } = useDemo();
  const [add, setAdd] = useState(false);
  const [q, setQ] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [nodeSearch, setNodeSearch] = useState("");
  const sources = data.sources.filter((s) => visibleSource(s, data));
  const nodes = demoNodes(
    sources.filter((s) => value.sources.includes(s.id)),
    value.recipe,
  );
  return (
    <div className="subscription-editor">
      <div className="editor-basics">
        <div>
          <Label htmlFor="subscription-name">订阅名称</Label>
          <Input
            id="subscription-name"
            maxLength={80}
            value={value.name}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
          />
        </div>
        <div>
          <div className="help-label">
            <Label>客户端格式</Label>
            <HelpTip label="客户端格式">
              选择你使用的客户端支持的配置格式；同一组节点在不同客户端中的配置结构可能不同。
            </HelpTip>
          </div>
          <SelectField
            aria-label="客户端格式"
            value={value.target}
            onChange={(e) => onChange({ ...value, target: e.target.value })}
          >
            {targets.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </SelectField>
        </div>
      </div>
      <div className="section-heading">
        <div>
          <h2>选择节点来源</h2>
          <p>自己的和朋友分享的来源，可以一起使用。</p>
        </div>
        <Button type="button" variant="outline" onClick={() => setAdd(true)}>
          <Plus size={16} />
          添加来源
        </Button>
      </div>
      <Input
        aria-label="筛选可用来源"
        placeholder="搜索来源名称"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="editor-source-list">
        {sources
          .filter((s) => s.name.toLowerCase().includes(q.toLowerCase()))
          .map((s) => (
            <Label
              key={s.id}
              className={`source-choice ${value.sources.includes(s.id) ? "selected" : ""}`}
            >
              <Checkbox
                checked={value.sources.includes(s.id)}
                disabled={s.status !== "ready" && !value.sources.includes(s.id)}
                onCheckedChange={(v) =>
                  onChange({
                    ...value,
                    sources:
                      v === true
                        ? [...value.sources, s.id]
                        : value.sources.filter((id) => id !== s.id),
                  })
                }
              />
              <span>
                <strong>{s.name}</strong>
                <small>
                  {s.owner === "you" ? "我添加的" : "朋友分享"} ·{" "}
                  {s.status === "ready" ? `${s.nodes} 个节点` : "尚无可用快照"}
                </small>
              </span>
            </Label>
          ))}
      </div>
      {sources
        .filter(
          (s) =>
            s.owner === "you" &&
            s.status === "pending" &&
            s.kind !== "selfhosted",
        )
        .map((s) => (
          <div className="row between mb-4" key={s.id}>
            <p className="hint">{s.name}：等待同步</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                update("载入示例快照", (d) => {
                  const item = d.sources.find((x) => x.id === s.id)!;
                  item.status = "ready";
                  item.nodes = 8;
                });
                onChange({
                  ...value,
                  sources: [...new Set([...value.sources, s.id])],
                });
              }}
            >
              载入示例并选择
            </Button>
          </div>
        ))}
      {!sources.length && (
        <p className="hint">暂无可用来源。先添加一个来源，或查看朋友圈。</p>
      )}
      <div className="editor-basics">
        <div>
          <div className="help-label">
            <Label>节点选择</Label>
            <HelpTip label="节点选择">
              自动跟随会采用来源当前可用的节点；指定节点只保留你选中的项。指定节点消失后需重新选择，演示不会自动抓取上游。
            </HelpTip>
          </div>
          <SelectField
            aria-label="节点选择"
            value={value.selectionMode ?? "follow"}
            onChange={(e) =>
              onChange({
                ...value,
                selectionMode: e.target.value as "follow" | "fixed",
                nodeIds:
                  e.target.value === "fixed" ? nodes.map((n) => n.id) : [],
              })
            }
          >
            <option value="follow">自动跟随来源 · 全部节点</option>
            <option value="fixed">只使用指定节点</option>
          </SelectField>
        </div>
        <div className="hint">
          自动跟随会纳入新增节点；指定节点消失时需要重新选择。演示不自动抓取上游。
        </div>
      </div>
      {value.selectionMode === "fixed" && (
        <div className="node-picker">
          <Input
            aria-label="筛选指定节点"
            placeholder="搜索候选节点"
            value={nodeSearch}
            onChange={(e) => setNodeSearch(e.target.value)}
          />
          {nodes
            .filter((n) => (n.name + n.sourceName).includes(nodeSearch))
            .map((n) => (
              <Label key={n.id} className="node-option">
                <Checkbox
                  checked={value.nodeIds?.includes(n.id) ?? false}
                  onCheckedChange={(v) =>
                    onChange({
                      ...value,
                      nodeIds:
                        v === true
                          ? [...(value.nodeIds ?? []), n.id]
                          : (value.nodeIds ?? []).filter((id) => id !== n.id),
                    })
                  }
                />
                <span>
                  {n.name}
                  <small>
                    {n.protocol} · {n.sourceName}
                  </small>
                </span>
              </Label>
            ))}
        </div>
      )}
      <div className="section-heading">
        <div>
          <h3>内置合并</h3>
          <p>无需编写代码。默认按所选来源生成节点摘要。</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}
        >
          高级选项 {advanced ? "−" : "+"}
        </Button>
      </div>
      {advanced && (
        <>
          <div className="help-label">
            <Label>内置处理方式</Label>
            <HelpTip label="内置处理方式">
              在选择的节点上执行内置筛选。普通合并无需自定义代码；演示中的轻量出行仅保留前
              4 个候选节点。
            </HelpTip>
          </div>
          <SelectField
            aria-label="内置处理方式"
            value={value.recipe}
            onChange={(e) => onChange({ ...value, recipe: e.target.value })}
          >
            {recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </SelectField>
          <p className="hint">
            轻量出行示例只保留前 4
            个候选节点。自定义模板/脚本的真实上传与执行尚未接入。
            <Link to="/recipes">查看模板与脚本</Link>
          </p>
        </>
      )}
      <SourceModal open={add} onOpenChange={setAdd} />
    </div>
  );
}
