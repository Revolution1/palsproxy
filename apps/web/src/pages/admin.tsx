import { SelectField, CheckField } from "../components/fields";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Label } from "../components/ui/label";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../components/ui/table";
import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Users,
  Server,
  Activity,
  ArrowRight,
  Plus,
  Search,
  ShieldCheck,
  Save,
  Radio,
  CheckCircle2,
} from "lucide-react";
import { useDemo } from "../demo/context";
import { Button } from "../components/ui/button";
import { Badge, Heading, Modal, Empty } from "../components/ui/common";
export default function AdminPages() {
  const { pathname } = useLocation();
  switch (pathname) {
    case "/admin":
      return <Overview />;
    case "/admin/users":
      return <Members />;
    case "/admin/invitations":
      return <Invitations />;
    case "/admin/site":
      return <Site />;
    case "/admin/access":
      return <Policy key="access" kind="access" />;
    case "/admin/limits":
      return <Policy key="limits" kind="limits" />;
    case "/admin/resources":
      return <Resources />;
    case "/admin/operations":
      return <Operations />;
    case "/admin/notices":
      return <Notices />;
    case "/admin/audit":
      return <Audit />;
    default:
      return (
        <Empty title="管理页面不存在">
          <Link to="/admin">返回概览</Link>
        </Empty>
      );
  }
}
function Overview() {
  const { data } = useDemo();
  return (
    <>
      <Heading
        eyebrow="ADMINISTRATION"
        title="管理概览"
        description="照看这个小圈子，让分享有序发生。"
        action={<Badge tone="green">所有者视角</Badge>}
      />
      <div className="admin-stats">
        {[
          [
            Users,
            "有效成员",
            data.members.filter((m) => m.active).length,
            "/admin/users",
          ],
          [Radio, "资源来源", data.sources.length, "/admin/resources"],
          [Server, "已接入机器", 0, "/admin/operations"],
          [Activity, "本次操作", data.events.length, "/admin/audit"],
        ].map(([Icon, title, n, to]) => {
          const I = Icon as typeof Users;
          return (
            <Link
              className="panel stat-card"
              to={String(to)}
              key={String(title)}
            >
              <I size={21} />
              <span>{String(title)}</span>
              <strong>{String(n)}</strong>
              <ArrowRight size={17} />
            </Link>
          );
        })}
      </div>
      <div className="two-columns">
        <section className="panel">
          <div className="section-heading">
            <h2>需要关注</h2>
            <Badge tone="amber">
              {data.sources.filter((s) => s.status !== "ready").length} 个来源
            </Badge>
          </div>
          {data.sources
            .filter((s) => s.status !== "ready")
            .map((s) => (
              <div className="list-row" key={s.id}>
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {s.status === "pending" ? "等待首次检查" : "已隔离"}
                  </small>
                </div>
                <Button variant="ghost" asChild>
                  <Link to="/admin/resources">
                    处理
                    <ArrowRight size={15} />
                  </Link>
                </Button>
              </div>
            ))}
          {!data.sources.some((s) => s.status !== "ready") && (
            <p>目前没有需要处理的示例来源。</p>
          )}
        </section>
        <section className="panel">
          <h2>管理入口</h2>
          {[
            ["/admin/users", "照看成员", "邀请朋友、管理状态与角色"],
            ["/admin/site", "设置站点", "名称、介绍与展示信息"],
            ["/admin/access", "访问策略", "邀请制与凭证有效期"],
          ].map(([to, t, d]) => (
            <Link className="list-row linked" key={to} to={to}>
              <div>
                <strong>{t}</strong>
                <small>{d}</small>
              </div>
              <ArrowRight size={17} />
            </Link>
          ))}
        </section>
      </div>
      <div className="callout">
        <ShieldCheck size={21} />
        <div>
          <strong>管理权限不等于私人内容读取权限。</strong>
          <p>
            后台只展示账户与资源元数据，不提供查看他人订阅密钥、私有配置或冒充登录的功能。
          </p>
        </div>
      </div>
    </>
  );
}
function Members() {
  const { data, update } = useDemo();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<string>();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const member = data.members.find((m) => m.id === selected);
  const shown = data.members.filter(
    (m) =>
      (m.name + " " + m.email).toLowerCase().includes(q.toLowerCase()) &&
      (filter === "all" || (filter === "active" ? m.active : !m.active)),
  );
  return (
    <>
      <Heading
        eyebrow="MEMBERS"
        title="用户管理"
        description="管理成员资格和权限，不接触成员的私人配置。"
        action={
          <Button asChild>
            <Link to="/admin/invitations">
              <Plus size={17} />
              邀请用户
            </Link>
          </Button>
        }
      />
      <div className="toolbar">
        <Label className="search">
          <Search size={17} />
          <Input
            aria-label="搜索用户"
            placeholder="搜索昵称或邮箱…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Label>
        <SelectField
          aria-label="筛选用户状态"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">全部状态</option>
          <option value="active">正常</option>
          <option value="disabled">已停用</option>
        </SelectField>
      </div>
      <div className="panel table-wrap">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>用户</TableHead>
              <TableHead>角色</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>加入时间</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((m) => (
              <TableRow key={m.id}>
                <TableCell>
                  <span className="table-name">
                    <span className="avatar">{m.name[0]}</span>
                    <span>
                      <strong>
                        {m.name}
                        {m.id === "you" ? "（你）" : ""}
                      </strong>
                      <small>{m.email}</small>
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  {m.role === "owner"
                    ? "所有者"
                    : m.role === "admin"
                      ? "管理员"
                      : "成员"}
                </TableCell>
                <TableCell>
                  <Badge tone={m.active ? "green" : "neutral"}>
                    {m.active ? "正常" : "已停用"}
                  </Badge>
                </TableCell>
                <TableCell>
                  2026-10-20 <small>示例日期</small>
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSelected(m.id);
                      setConfirm(false);
                      setReason("");
                    }}
                  >
                    详情
                    <ArrowRight size={15} />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!shown.length && <Empty title="没有匹配的用户" />}
      </div>
      <Modal
        title={`${member?.name ?? ""} · 用户详情`}
        description="仅展示账户元数据。全部操作仅用于演示。"
        open={!!member}
        onOpenChange={(v) => !v && setSelected(undefined)}
      >
        {member && (
          <>
            <div className="detail-list">
              <div>
                <span>邮箱</span>
                <strong>{member.email}</strong>
              </div>
              <div>
                <span>账户状态</span>
                <Badge tone={member.active ? "green" : "neutral"}>
                  {member.active ? "正常" : "已停用"}
                </Badge>
              </div>
              <div>
                <span>凭证状态</span>
                <strong>
                  {member.credentialsRevoked ? "演示凭证已撤销" : "演示凭证"}
                </strong>
              </div>
            </div>
            <Label>
              角色
              <SelectField
                disabled={member.role === "owner"}
                value={member.role}
                onChange={(e) =>
                  update("调整成员角色", (d) => {
                    d.members.find((m) => m.id === member.id)!.role = e.target
                      .value as "admin" | "member";
                  })
                }
              >
                {member.role === "owner" && (
                  <option value="owner">所有者</option>
                )}
                <option value="member">普通成员</option>
                <option value="admin">管理员</option>
              </SelectField>
            </Label>
            {member.role === "owner" ? (
              <p className="hint">当前是唯一所有者，不能停用或降级。</p>
            ) : (
              <>
                <div className="form-actions">
                  <Button
                    variant="secondary"
                    disabled={member.credentialsRevoked}
                    onClick={() =>
                      update("撤销成员演示凭证", (d) => {
                        d.members.find(
                          (m) => m.id === member.id,
                        )!.credentialsRevoked = true;
                      })
                    }
                  >
                    撤销凭证
                  </Button>
                  <Button
                    variant={member.active ? "destructive" : "default"}
                    onClick={() =>
                      member.active
                        ? setConfirm(true)
                        : update("恢复成员资格", (d) => {
                            d.members.find((m) => m.id === member.id)!.active =
                              true;
                          })
                    }
                  >
                    {member.active ? "停用用户" : "恢复用户"}
                  </Button>
                </div>
                {confirm && (
                  <form
                    className="danger-zone"
                    onSubmit={(e) => {
                      e.preventDefault();
                      update(`停用 ${member.name}：${reason}`, (d) => {
                        const m = d.members.find((x) => x.id === member.id)!;
                        m.active = false;
                        m.credentialsRevoked = true;
                      });
                      setConfirm(false);
                    }}
                  >
                    <p>
                      正式停用将使登录、Key、订阅入口及贡献来源不可用。恢复资格不会恢复已撤销凭证。
                    </p>
                    <Label>
                      停用原因
                      <Input
                        required
                        maxLength={120}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </Label>
                    <Button variant="destructive">确认停用（演示）</Button>
                  </form>
                )}
              </>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
function Invitations() {
  const { data, update } = useDemo();
  const [open, setOpen] = useState(false);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    update("创建邀请记录（未发送）", (d) =>
      d.invitations.unshift({
        id: crypto.randomUUID(),
        email: String(f.get("email")),
        active: true,
      }),
    );
    setOpen(false);
  }
  return (
    <>
      <Heading
        eyebrow="INVITATIONS"
        title="邀请管理"
        description="通过邀请加入朋友圈，默认不开放公开注册。"
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus size={17} />
            创建邀请
          </Button>
        }
      />
      <div className="panel">
        {data.invitations.map((i) => (
          <div className="list-row" key={i.id}>
            <div>
              <strong>{i.email}</strong>
              <small>普通成员 · 7 天有效期 · 示例</small>
            </div>
            <Badge tone={i.active ? "amber" : "neutral"}>
              {i.active ? "待接受 · 未发送" : "已撤销"}
            </Badge>
            <Button
              variant="secondary"
              disabled={!i.active}
              onClick={() =>
                update("撤销邀请", (d) => {
                  d.invitations.find((x) => x.id === i.id)!.active = false;
                })
              }
            >
              撤销
            </Button>
          </div>
        ))}
      </div>
      <Modal
        title="邀请一位朋友"
        description="只创建本地演示记录，不发送邮件或真实邀请。"
        open={open}
        onOpenChange={setOpen}
      >
        <form onSubmit={submit}>
          <Label>
            朋友的邮箱
            <Input
              type="email"
              required
              name="email"
              placeholder="pal@example.invalid"
            />
          </Label>
          <p className="hint">默认授予普通成员角色。</p>
          <Button>创建演示邀请</Button>
        </form>
      </Modal>
    </>
  );
}
function Site() {
  const { data, update } = useDemo();
  const [draft, setDraft] = useState(data.site);
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.site);
  function save(e: FormEvent) {
    e.preventDefault();
    update("保存站点演示设置", (d) => {
      d.site = { ...draft };
    });
  }
  return (
    <>
      <Heading
        eyebrow="SITE SETTINGS"
        title="站点设置"
        description="让这个空间拥有你们自己的名字。"
      />
      <form onSubmit={save}>
        <div className="workspace-grid">
          <section className="panel">
            <h2>基本信息</h2>
            <Label>
              站点名称
              <Input
                required
                maxLength={40}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Label>
            <Label>
              站点介绍
              <Textarea
                required
                maxLength={200}
                rows={3}
                value={draft.description}
                onChange={(e) =>
                  setDraft({ ...draft, description: e.target.value })
                }
              />
            </Label>
            <Label>
              帮助链接
              <Input
                type="url"
                placeholder="https://example.invalid/help"
                value={draft.help}
                onChange={(e) => setDraft({ ...draft, help: e.target.value })}
              />
            </Label>
            <div className="two-columns">
              <Label>
                默认语言
                <SelectField
                  value={draft.language}
                  onChange={(e) =>
                    setDraft({ ...draft, language: e.target.value })
                  }
                >
                  <option>简体中文</option>
                  <option>English</option>
                </SelectField>
              </Label>
              <Label>
                默认时区
                <SelectField
                  value={draft.timezone}
                  onChange={(e) =>
                    setDraft({ ...draft, timezone: e.target.value })
                  }
                >
                  <option>Asia/Shanghai</option>
                  <option>UTC</option>
                </SelectField>
              </Label>
            </div>
            <p className="hint">
              此原型仅保存字段；语言切换和时区格式化尚未接入。
            </p>
          </section>
          <aside className="panel site-preview">
            <span className="eyebrow">展示预览</span>
            <span className="preview-logo">p.</span>
            <h2>{draft.name || "站点名称"}</h2>
            <p>{draft.description}</p>
            <span className="badge green">仅限受邀朋友</span>
          </aside>
        </div>
        <div className="save-bar">
          <span>{dirty ? "有尚未保存的修改" : "设置已同步到当前演示会话"}</span>
          <div className="row">
            <Button
              variant="secondary"
              type="button"
              disabled={!dirty}
              onClick={() => setDraft(data.site)}
            >
              取消修改
            </Button>
            <Button disabled={!dirty}>
              <Save size={16} />
              保存设置
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}
function Policy({ kind }: { kind: "access" | "limits" }) {
  const { update } = useDemo();
  const [saved, setSaved] = useState(false);
  const access = kind === "access";
  return (
    <>
      <Heading
        eyebrow="OWNER SETTINGS"
        title={access ? "注册与访问" : "用量与限制"}
        description={
          access
            ? "让每一次加入和访问都有明确的边界。"
            : "设置合理的资源上限，照顾整个朋友圈的使用体验。"
        }
      />
      <form
        className="panel narrow"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(true);
          update(`保存${access ? "访问" : "额度"}策略演示`, () => {});
        }}
        onChange={() => setSaved(false)}
      >
        {access ? (
          <>
            <div className="list-row">
              <div>
                <strong>公开注册</strong>
                <small>第一版仅支持邀请加入</small>
              </div>
              <Badge>关闭</Badge>
            </div>
            <Label>
              邀请有效期（天）
              <Input type="number" min="1" max="30" defaultValue="7" required />
            </Label>
            <Label>
              成员上限
              <Input
                type="number"
                min="1"
                max="1000"
                defaultValue="30"
                required
              />
            </Label>
            <Label>
              会话最长有效期（天）
              <Input
                type="number"
                min="1"
                max="90"
                defaultValue="30"
                required
              />
            </Label>
            <Label>
              API Key 最长有效期（天）
              <Input
                type="number"
                min="1"
                max="365"
                defaultValue="90"
                required
              />
            </Label>
            <Label className="checkbox-label">
              <CheckField />
              允许普通成员创建邀请
            </Label>
          </>
        ) : (
          <>
            <Label>
              每人来源数量上限
              <Input type="number" min="1" defaultValue="20" required />
            </Label>
            <Label>
              每人订阅方案上限
              <Input type="number" min="1" defaultValue="10" required />
            </Label>
            <Label>
              最小刷新间隔（分钟）
              <Input type="number" min="5" defaultValue="60" required />
            </Label>
            <Label>
              站点并发构建数
              <Input type="number" min="1" max="20" defaultValue="2" required />
            </Label>
            <Label>
              每日构建预算（次）
              <Input type="number" min="1" defaultValue="200" required />
            </Label>
            <p className="hint">
              正式降低配额不会删除已有资源，只会限制新增与后续任务。
            </p>
          </>
        )}
        <p className="hint">
          此表单只演示校验与提交反馈，策略不会实际执行，也不会跨页面保存。
        </p>
        <Button>
          <Save size={16} />
          保存演示策略
        </Button>
        {saved && (
          <p role="status" className="success-text">
            已记录演示操作，未修改服务端策略。
          </p>
        )}
      </form>
    </>
  );
}
function Resources() {
  const { data, update } = useDemo();
  return (
    <>
      <Heading
        eyebrow="RESOURCE GOVERNANCE"
        title="资源治理"
        description="管理资源可用性，保留私人内容边界。"
      />
      <div className="panel table-wrap">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>来源</TableHead>
              <TableHead>共享范围</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.sources.map((s) => (
              <TableRow key={s.id}>
                <TableCell>
                  <strong>{s.name}</strong>
                  <small>仅资源元数据</small>
                </TableCell>
                <TableCell>
                  {s.sharing === "private" ? "私有" : "朋友圈"}
                </TableCell>
                <TableCell>
                  <Badge tone={s.status === "ready" ? "green" : "amber"}>
                    {s.status === "ready"
                      ? "可用"
                      : s.status === "pending"
                        ? "待检查"
                        : "已隔离"}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      update(
                        s.status === "quarantined"
                          ? "解除来源隔离（需重新检查）"
                          : "隔离来源",
                        (d) => {
                          d.sources.find((x) => x.id === s.id)!.status =
                            s.status === "quarantined"
                              ? "pending"
                              : "quarantined";
                          for (const p of d.profiles) {
                            if (p.sources.includes(s.id)) {
                              delete p.testedRevision;
                              delete p.releasedRevision;
                              delete p.endpoint;
                            }
                          }
                        },
                      )
                    }
                  >
                    {s.status === "quarantined" ? "解除隔离" : "隔离"}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="callout">
        隔离会清除依赖方案的演示测试、发布和入口状态。解除隔离后需重新检查、测试和发布。
      </div>
    </>
  );
}
function Operations() {
  return (
    <>
      <Heading
        eyebrow="OPERATIONS"
        title="运行与任务"
        description="查看后台任务与服务组件的状态。"
      />
      <div className="two-columns">
        <section className="panel">
          <h2>组件状态</h2>
          {["来源抓取器", "隔离执行器", "构建队列", "节点 Agent"].map((t) => (
            <div className="list-row" key={t}>
              <strong>{t}</strong>
              <Badge>尚未实现</Badge>
            </div>
          ))}
        </section>
        <Empty title="没有真实运行任务">
          <p>演示操作在浏览器内完成，不会提交后台任务。</p>
          <Button variant="secondary" asChild>
            <Link to="/activity">查看演示活动</Link>
          </Button>
        </Empty>
      </div>
    </>
  );
}
function Notices() {
  const { data, update } = useDemo();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Heading
        eyebrow="ANNOUNCEMENTS"
        title="通知与公告"
        description="把需要知道的事，告诉圈子里的朋友。"
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus size={16} />
            新建公告
          </Button>
        }
      />
      <div className="panel">
        {data.notices.map((n) => (
          <div className="list-row" key={n.id}>
            <div>
              <strong>{n.title}</strong>
              <small>仅演示元数据，未发送任何通知</small>
            </div>
            <Badge tone={n.published ? "green" : "neutral"}>
              {n.published ? "已发布 · 演示" : "草稿"}
            </Badge>
            <Button
              variant="secondary"
              onClick={() =>
                update(n.published ? "撤下演示公告" : "发布演示公告", (d) => {
                  d.notices.find((x) => x.id === n.id)!.published =
                    !n.published;
                })
              }
            >
              {n.published ? "撤下" : "发布"}
            </Button>
          </div>
        ))}
      </div>
      <Modal
        title="新建公告草稿"
        description="本轮只演示公告标题与状态管理，不发送消息。"
        open={open}
        onOpenChange={setOpen}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            update("保存公告草稿", (d) =>
              d.notices.unshift({
                id: crypto.randomUUID(),
                title: String(f.get("title")),
                published: false,
              }),
            );
            setOpen(false);
          }}
        >
          <Label>
            公告标题
            <Input name="title" required maxLength={100} />
          </Label>
          <Button>保存草稿</Button>
        </form>
      </Modal>
    </>
  );
}
function Audit() {
  const { data } = useDemo();
  const [q, setQ] = useState("");
  const events = data.events.filter((e) => e.action.includes(q));
  return (
    <>
      <Heading
        eyebrow="AUDIT LOG"
        title="审计日志"
        description="当前会话的操作记录。正式审计将在服务端持久化并保护完整性。"
      />
      <div className="toolbar">
        <Label className="search">
          <Search size={17} />
          <Input
            aria-label="搜索审计记录"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="筛选操作…"
          />
        </Label>
        <Badge>{events.length} 条演示记录</Badge>
      </div>
      <div className="panel">
        {events.map((e) => (
          <div className="timeline-row" key={e.id}>
            <CheckCircle2 size={18} />
            <div>
              <strong>{e.action}</strong>
              <small>Alex · {e.time}</small>
            </div>
            <Badge>本地演示</Badge>
          </div>
        ))}
        {!events.length && <Empty title="没有匹配的记录" />}
      </div>
    </>
  );
}
