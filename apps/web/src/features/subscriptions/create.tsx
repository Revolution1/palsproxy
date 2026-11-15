import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Link2 } from "lucide-react";
import { useDemo } from "../../demo/context";
import { Button } from "../../components/ui/button";
import { Heading } from "../../components/ui/common";
import { SubscriptionEditor } from "./editor";
import {
  demoEndpoint,
  prepareDemoSubscription,
  type SubscriptionDraft,
} from "./model";
export default function CreateSubscription() {
  const { data, update } = useDemo();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const submitted = useRef(false);
  const [draft, setDraft] = useState<SubscriptionDraft>({
    name: "我的日常订阅",
    target: "Clash Meta",
    sources: params.get("source") ? [params.get("source")!] : [],
    recipe: "balanced-v1",
    selectionMode: "follow",
  });
  const [error, setError] = useState("");
  function create() {
    if (submitted.current) return;
    try {
      const nodes = prepareDemoSubscription(draft, data);
      submitted.current = true;
      const id = crypto.randomUUID();
      update("创建订阅与默认链接", (d) =>
        d.profiles.push({
          ...draft,
          name: draft.name.trim(),
          id,
          revision: 1,
          testedRevision: 1,
          releasedRevision: 1,
          testedNodes: nodes,
          releasedNodes: nodes,
          endpoint: demoEndpoint(id),
        }),
      );
      navigate(`/profiles/${id}?created=1`);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <Link className="back-link" to="/subscriptions">
        <ArrowLeft size={16} />
        我的订阅
      </Link>
      <Heading
        title="创建订阅"
        description="选好来源，创建后即可获得链接。无需单独测试、发布或登记设备。"
      />
      <div className="create-layout">
        <section className="panel">
          <SubscriptionEditor
            value={draft}
            onChange={(value) => {
              setDraft(value);
              setError("");
            }}
          />
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="form-actions">
            <Button variant="outline" asChild>
              <Link to="/subscriptions">取消</Link>
            </Button>
            <Button onClick={create}>
              <Link2 size={16} />
              创建订阅
            </Button>
          </div>
        </section>
        <aside className="panel create-summary">
          <h2>这份订阅</h2>
          <p>已选 {draft.sources.length} 个来源</p>
          <p>{draft.target}</p>
          <p>
            {draft.selectionMode === "fixed"
              ? `指定 ${draft.nodeIds?.length ?? 0} 个节点`
              : "自动跟随来源节点"}
          </p>
          <hr />
          <h3>创建后你会得到</h3>
          <p>一条默认订阅链接。之后修改配置，仍使用同一条链接。</p>
          <p className="hint">
            当前为交互演示：只生成虚构节点摘要与 demo.invalid
            地址，不能导入客户端使用。
          </p>
        </aside>
      </div>
    </>
  );
}
