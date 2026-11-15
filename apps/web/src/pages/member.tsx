import {
  ReadonlyCode,
  scriptSample,
  templateSample,
} from "../features/subscriptions/code-samples";
import Subscriptions from "../features/subscriptions/list";
import CreateSubscription from "../features/subscriptions/create";
import Library from "../features/sources/library";
import Circle from "../features/circle/circle";
import { SelectField } from "../components/fields";
import { Input } from "../components/ui/input";

import { Label } from "../components/ui/label";

import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Plus, Check, Copy, Terminal } from "lucide-react";
import { useDemo } from "../demo/context";
import { Button } from "../components/ui/button";
import {
  Badge,
  Empty,
  Heading,
  Modal,
  copyText,
} from "../components/ui/common";
export default function MemberPages() {
  const { pathname } = useLocation();
  if (pathname === "/subscriptions/new") return <CreateSubscription />;
  if (pathname === "/circle" || pathname === "/sharing") return <Circle />;
  if (pathname === "/subscriptions") return <Subscriptions />;
  if (pathname === "/sources" || pathname.startsWith("/sources/"))
    return <Library />;
  if (pathname === "/pools")
    return (
      <Empty title="来源集合 · 高级工具">
        <p>多份来源的可复用选择；集合管理尚未接入。普通订阅可直接选择来源。</p>
        <Button asChild>
          <Link to="/sources">打开来源库</Link>
        </Button>
      </Empty>
    );
  if (pathname === "/recipes") return <Recipes />;
  if (pathname === "/automation") return <Automation />;
  if (pathname === "/activity") return <Activity />;
  if (pathname === "/settings/account") return <Account />;
  return (
    <Empty title="没有找到这个页面">
      <Button asChild>
        <Link to="/subscriptions">返回我的订阅</Link>
      </Button>
    </Empty>
  );
}
function Recipes() {
  const [kind, setKind] = useState<"template" | "script">("template");
  return (
    <>
      <Heading
        title="模板与脚本"
        help="模板定义最终配置结构，脚本负责筛选或加工节点。普通合并不需要代码；网站只读展示，计划通过 API 上传，当前尚未接通。"
        description="模板定义配置结构，脚本处理节点。默认使用内置合并，无需上传代码。"
        action={
          <Button asChild variant="outline">
            <Link to="/automation">API 上传说明</Link>
          </Button>
        }
      />
      <div className="row mb-6">
        <Button
          variant={kind === "template" ? "default" : "outline"}
          onClick={() => setKind("template")}
        >
          配置模板
        </Button>
        <Button
          variant={kind === "script" ? "default" : "outline"}
          onClick={() => setKind("script")}
        >
          处理脚本
        </Button>
      </div>
      <section className="panel">
        <h2>
          {kind === "template" ? "Clash 配置结构示例" : "节点筛选脚本示例"}
        </h2>
        <p className="hint">
          {kind === "template"
            ? "这是 YAML 配置结构，不是可执行脚本。"
            : "这是 JavaScript 逻辑示例，不是已上传或正在运行的脚本。"}
        </p>
        <ReadonlyCode
          language={kind === "template" ? "YAML" : "JavaScript"}
          code={kind === "template" ? templateSample : scriptSample}
        />
        <p className="hint">
          在本地编写和调试，通过 API
          上传。网页只读展示；真实上传、隔离执行器和自定义版本绑定尚未接入。
        </p>
        <Button asChild variant="outline">
          <Link to="/subscriptions">返回我的订阅</Link>
        </Button>
      </section>
    </>
  );
}
function Automation() {
  const { data, update, notify } = useDemo();
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const id = crypto.randomUUID();
    update("创建演示 API Key", (d) =>
      d.keys.push({
        id,
        name: String(f.get("name")),
        scope: String(f.get("scope")),
        active: true,
      }),
    );
    setSecret(`DEMO_NOT_A_REAL_KEY_${id}`);
    setOpen(false);
  }
  return (
    <>
      <Heading
        eyebrow="BUILT FOR YOU & YOUR AGENT"
        title="API 与自动化"
        help="计划让本地工具和 coding agent 用 API Key 操作与你相同的资源。密钥应只授予必要权限；当前 Key 和业务操作都是演示。"
        description="让 coding agent 帮你维护订阅，权限始终由你掌握。"
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus size={16} />
            创建演示 Key
          </Button>
        }
      />
      <div className="callout">
        <strong>业务 API 尚未接通</strong>
        <p>
          目前仅有
          /api/health。以下密钥和接入流程都是界面演示，不可用于认证；skill
          草案尚无可调用的业务接口。
        </p>
      </div>
      <div className="two-columns">
        <section className="panel">
          <Terminal size={24} />
          <h2>本地工作流</h2>
          <ol className="steps">
            <li>在本地编辑并测试模板</li>
            <li>配置实例地址与最小权限 API Key</li>
            <li>通过 API 上传一个不可变版本</li>
            <li>绑定版本后试运行，或保存并更新订阅</li>
          </ol>
          <pre className="code-view">
            PALSPROXY_URL=https://example.invalid{"\n"}
            PALSPROXY_API_KEY=&lt;本地安全配置&gt;
          </pre>
        </section>
        <section className="panel">
          <h2>权限按任务分配</h2>
          <p>编辑草稿不包含发布或秘密导出权限。</p>
          {[
            "只读诊断 · 查看状态和错误",
            "编辑草稿 · 修改自己的方案",
            "构建与发布 · 显式授权上线",
          ].map((t) => (
            <p className="row" key={t}>
              <Check size={16} />
              {t}
            </p>
          ))}
          <p className="hint">
            正式权限还会与账户角色、资源范围和共享授权取交集。
          </p>
        </section>
      </div>
      <h2 className="section-title">我的 API Key</h2>
      <div className="panel">
        {data.keys.map((k) => (
          <div className="list-row" key={k.id}>
            <div>
              <strong>{k.name}</strong>
              <small>
                {k.scope} · {k.id.slice(0, 12)}
              </small>
            </div>
            <Badge tone={k.active ? "green" : "neutral"}>
              {k.active ? "有效 · 演示" : "已撤销"}
            </Badge>
            <Button
              disabled={!k.active}
              variant="secondary"
              onClick={() =>
                update("撤销演示 API Key", (d) => {
                  d.keys.find((x) => x.id === k.id)!.active = false;
                })
              }
            >
              撤销
            </Button>
          </div>
        ))}
      </div>
      <Modal
        title="创建演示 API Key"
        description="不签发真实凭证，默认仅编辑草稿。"
        open={open}
        onOpenChange={setOpen}
      >
        <form onSubmit={create}>
          <Label>
            名称
            <Input name="name" required maxLength={80} />
          </Label>
          <Label>
            权限预设
            <SelectField name="scope" defaultValue="编辑草稿">
              <option>只读诊断</option>
              <option>编辑草稿</option>
              <option>构建与发布</option>
            </SelectField>
          </Label>
          <Button>创建</Button>
        </form>
      </Modal>
      <Modal
        title="演示密钥 · 仅显示一次"
        description="关闭后无法再次取得。这个值不能访问任何 API。"
        open={!!secret}
        onOpenChange={(v) => !v && setSecret("")}
      >
        <pre className="code-view">{secret}</pre>
        <Button onClick={() => copyText(secret, notify)}>
          <Copy size={16} />
          复制演示值
        </Button>
      </Modal>
    </>
  );
}
function Activity() {
  const { data } = useDemo();
  return (
    <>
      <Heading
        eyebrow="ACTIVITY"
        title="活动记录"
        description="来源、构建和发布的变化，都有迹可循。"
      />
      <div className="panel">
        {data.events.map((e) => (
          <div className="timeline-row" key={e.id}>
            <span className="timeline-dot" />
            <div>
              <strong>{e.action}</strong>
              <small>{e.time} · 本地演示</small>
            </div>
            <Badge>已记录</Badge>
          </div>
        ))}
      </div>
    </>
  );
}
function Account() {
  const { role } = useDemo();
  return (
    <>
      <Heading
        title="账户设置"
        description="演示账户；登录、会话与身份验证尚未实现。"
      />
      <div className="panel">
        <div className="row">
          <span className="avatar large">A</span>
          <div>
            <h2>Alex</h2>
            <p>alex@example.invalid</p>
          </div>
        </div>
        <Badge>{role === "owner" ? "站点所有者" : "普通成员视角"}</Badge>
        <p>真实账户的邮箱变更与凭证管理将要求身份验证。</p>
      </div>
    </>
  );
}
