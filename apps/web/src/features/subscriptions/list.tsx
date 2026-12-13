import { RecordSummary } from "../resource-records/record-panel";
import { HelpTip } from "../../components/help-tip";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Copy, ArrowRight } from "lucide-react";
import { useDemo } from "../../demo/context";
import { visibleSource } from "../../demo/store";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Badge, Heading, Empty, copyText } from "../../components/ui/common";
export default function Subscriptions() {
  const { data, notify } = useDemo();
  const [q, setQ] = useState("");
  const items = data.profiles.filter((p) => p.name.includes(q));
  return (
    <>
      <Heading
        title="我的订阅"
        help="订阅把你选中的来源组合成客户端配置。一个订阅有一个默认链接，修改后仍可使用原链接。当前链接仅供演示。"
        description="选择来源，创建订阅，把链接添加到客户端。"
        action={
          <Button asChild>
            <Link to="/subscriptions/new">
              <Plus size={16} />
              创建订阅
            </Link>
          </Button>
        }
      />
      <div className="toolbar">
        <Input
          className="max-w-sm"
          aria-label="搜索订阅"
          placeholder="搜索订阅名称"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button variant="ghost" asChild>
          <Link to="/sources">
            浏览可用来源
            <ArrowRight size={16} />
          </Link>
        </Button>
      </div>
      <div className="subscription-grid">
        {items.map((p) => {
          const available =
            !!p.endpoint &&
            !p.paused &&
            p.sources.every((id) => {
              const s = data.sources.find((s) => s.id === id);
              return s && visibleSource(s, data) && s.status === "ready";
            });
          return (
            <article className="panel subscription-card" key={p.id}>
              <div className="row between">
                <h2>{p.name}</h2>
                <Badge>
                  {p.paused ? "已暂停" : available ? "可用 · 演示" : "需要检查"}
                </Badge>
              </div>
              <p>
                {p.target} · {p.sources.length} 个来源
              </p>
              <div className="subscription-summary">
                <div>
                  <strong>{p.releasedNodes?.length ?? 0}</strong>
                  <span>
                    基础配置节点
                    <HelpTip label="基础配置节点">
                      上次保存生成的节点数量。它不是实时在线数；实际分发还需要检查来源权限与限制，当前只展示演示摘要。
                    </HelpTip>
                  </span>
                </div>
                <div>
                  <strong>{p.endpoint ? 1 : 0}</strong>
                  <span>
                    订阅链接
                    <HelpTip label="订阅链接">
                      这是交给客户端导入的入口，不是设备数量。多个客户端可以请求同一个链接；演示地址不可实际连接。
                    </HelpTip>
                  </span>
                </div>
              </div>
              {p.record && <RecordSummary value={p.record} />}
              <div className="row card-actions">
                <Button
                  disabled={!available}
                  onClick={() => copyText(p.endpoint!, notify)}
                >
                  <Copy size={16} />
                  复制链接
                </Button>
                <Button variant="outline" asChild>
                  <Link to={`/profiles/${p.id}`}>查看订阅</Link>
                </Button>
              </div>
            </article>
          );
        })}
      </div>
      {!items.length && (
        <Empty title={q ? "没有匹配的订阅" : "创建你的第一份订阅"}>
          <Button asChild>
            <Link to="/subscriptions/new">选择来源并创建</Link>
          </Button>
        </Empty>
      )}
      <p className="hint mt-6">
        默认使用内置合并，不需要写代码。演示链接使用
        demo.invalid，不可实际连接。
      </p>
    </>
  );
}
