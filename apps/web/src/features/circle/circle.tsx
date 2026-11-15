import { RecordSummary } from "../resource-records/record-panel";
import { HelpTip } from "../../components/help-tip";
import { visibleSource } from "../../demo/store";
import { useState } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import { Search, Users, ArrowUpRight, Plus } from "lucide-react";
import { useDemo } from "../../demo/context";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Checkbox } from "../../components/ui/checkbox";
import { Avatar, AvatarFallback } from "../../components/ui/avatar";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { SelectField } from "../../components/fields";
import { Heading, Badge, Modal, Empty } from "../../components/ui/common";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "../../components/ui/table";
const bios: Record<string, string> = {
  you: "把好用的连接整理好，和朋友一起分享。",
  sam: "喜欢旅行，主要分享亚洲线路。",
  lily: "日常办公、阅读和偶尔出门旅行。",
};
export default function Circle() {
  const { data, role, update } = useDemo();
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const tab =
    params.get("tab") ?? (pathname === "/sharing" ? "sharing" : "members");
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("all");
  const [person, setPerson] = useState<string>();
  const [editGroup, setEditGroup] = useState<string>();
  const [newGroup, setNewGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [stop, setStop] = useState<{ sourceId: string; memberId: string }>();
  const current = data.members.find((m) => m.id === person);
  const members = data.members.filter(
    (m) =>
      m.active &&
      m.name.toLowerCase().includes(q.toLowerCase()) &&
      (group === "all" ||
        data.groups.find((g) => g.id === group)?.members.includes(m.id)),
  );
  const shared = data.sources.filter(
    (s) => s.owner === "you" && s.sharing !== "private",
  );
  return (
    <>
      <Heading
        eyebrow="YOUR CIRCLE"
        title="朋友圈"
        help="查看有效成员的公开资料和对你可见的分享。分组用于选择分享对象；自己的私有来源不会因此公开。"
        description="认识圈子里的朋友，查看他们的分享，也看看谁在使用你的来源。"
        action={
          <Badge>
            <Users size={14} />
            {data.members.filter((m) => m.active).length} 位成员
          </Badge>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v })}>
        <TabsList>
          <TabsTrigger value="members">成员目录</TabsTrigger>
          <TabsTrigger value="groups">成员分组</TabsTrigger>
          <TabsTrigger value="sharing">我的分享</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "members" ? (
        <>
          <div className="toolbar mt-6">
            <div className="search">
              <Search size={16} />
              <Input
                aria-label="搜索圈内成员"
                placeholder="搜索昵称"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div className="w-44">
              <SelectField
                aria-label="按分组查看成员"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              >
                <option value="all">所有分组</option>
                {data.groups.map((g) => (
                  <option value={g.id} key={g.id}>
                    {g.name}
                  </option>
                ))}
              </SelectField>
            </div>
          </div>
          <div className="member-grid">
            {members.map((m) => {
              const visible = data.sources.filter(
                (s) => s.owner === m.id && visibleSource(s, data),
              );
              return (
                <article className="panel member-card" key={m.id}>
                  <div className="row between">
                    <Avatar className="size-12">
                      <AvatarFallback>{m.name[0]}</AvatarFallback>
                    </Avatar>
                    <Badge>{m.id === "you" ? "我" : "圈内成员"}</Badge>
                  </div>
                  <h2>{m.name}</h2>
                  <p>{bios[m.id] ?? "这位朋友还没有填写简介。"}</p>
                  <div className="row flex-wrap mt-4">
                    {data.groups
                      .filter((g) => g.members.includes(m.id))
                      .map((g) => (
                        <Badge key={g.id}>{g.name}</Badge>
                      ))}
                  </div>
                  <div className="card-footer">
                    <span>
                      {visible.filter((s) => s.sharing !== "private").length}{" "}
                      份可见分享
                    </span>
                    <Button variant="outline" onClick={() => setPerson(m.id)}>
                      查看成员
                      <ArrowUpRight size={15} />
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
          {!members.length && <Empty title="没有匹配的成员" />}
          <p className="hint mt-5">
            普通成员也可以查看圈内成员目录。这里只展示昵称、简介、分组和对你可见的分享。
          </p>
        </>
      ) : tab === "groups" ? (
        <>
          <div className="section-heading mt-6">
            <p>分组用来选择分享给谁，不是节点分组。</p>
            {role === "owner" && (
              <Button onClick={() => setNewGroup(true)}>
                <Plus size={15} />
                创建分组
              </Button>
            )}
          </div>
          <div className="member-grid">
            {data.groups.map((g) => (
              <article className="panel" key={g.id}>
                <Users size={24} />
                <h2 className="mt-4">{g.name}</h2>
                <p>
                  {g.members
                    .map((id) => data.members.find((m) => m.id === id)?.name)
                    .join("、")}
                </p>
                <div className="card-footer">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setGroup(g.id);
                      setParams({ tab: "members" });
                    }}
                  >
                    查看成员
                  </Button>
                  {role === "owner" && (
                    <Button variant="ghost" onClick={() => setEditGroup(g.id)}>
                      管理分组
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
          <p className="hint">
            新组员不会自动获得已有来源授权。组共享批准与真实授权尚未实现。
          </p>
        </>
      ) : (
        <>
          <div className="section-heading mt-6">
            <div>
              <h2>我分享的节点来源</h2>
              <p>展示示例授权与分发记录，不代表上游实时在线。</p>
            </div>
            <Button asChild variant="outline">
              <Link to="/sources">管理来源共享</Link>
            </Button>
          </div>
          {shared.map((s) => (
            <section className="panel mb-5" key={s.id}>
              <div className="section-heading">
                <h2>{s.name}</h2>
                <Badge tone="green">朋友圈可见</Badge>
              </div>
              <RecordSummary
                value={
                  s.kind === "selfhosted"
                    ? data.infrastructure.machines.find(
                        (m) => m.id === s.machineId,
                      )?.record
                    : s.record
                }
              />
              <Table className="responsive-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>使用成员</TableHead>
                    <TableHead>使用情况</TableHead>
                    <TableHead>
                      名额
                      <HelpTip label="分享名额">
                        演示中的已分配记录，不是实时在线设备数。撤销访问后，已下载的节点凭证可能仍被使用，因此不会直接视为名额已释放。
                      </HelpTip>
                    </TableHead>
                    <TableHead>
                      最近获取
                      <HelpTip label="最近获取">
                        最近一次取得包含此来源的订阅配置，不代表此刻在线。查看自建节点的真实连接应进入服务器使用情况；当前均为演示记录。
                      </HelpTip>
                    </TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.usage
                    .filter((u) => u.sourceId === s.id)
                    .map((u) => (
                      <TableRow key={u.memberId}>
                        <TableCell data-label="使用成员">
                          <Button
                            variant="link"
                            onClick={() => setPerson(u.memberId)}
                          >
                            {
                              data.members.find((m) => m.id === u.memberId)
                                ?.name
                            }
                          </Button>
                        </TableCell>
                        <TableCell data-label="使用情况">
                          <Badge
                            tone={
                              u.state === "distributed" ? "green" : "neutral"
                            }
                          >
                            {u.state === "distributed"
                              ? "已分发（示例）"
                              : u.state === "bound"
                                ? "已绑定，未分发"
                                : "已停止分享"}
                          </Badge>
                        </TableCell>
                        <TableCell data-label="设备名额">
                          {u.slots}{" "}
                          {u.state === "revoked" && u.slots > 0
                            ? "待释放"
                            : "已分配"}
                        </TableCell>
                        <TableCell data-label="最近获取">{u.last}</TableCell>
                        <TableCell data-label="操作">
                          <Button
                            variant="ghost"
                            disabled={u.state === "revoked"}
                            onClick={() =>
                              setStop({ sourceId: s.id, memberId: u.memberId })
                            }
                          >
                            停止分享
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
              <p className="hint">
                上游在线人数：未知。关闭入口不能收回已下载配置，暴露名额不会自动释放。
              </p>
            </section>
          ))}
          {!shared.length && (
            <Empty title="你还没有分享来源">
              <Link to="/sources">去来源库查看可分享的来源</Link>
            </Empty>
          )}
        </>
      )}
      <Modal
        title={current?.name ?? "成员资料"}
        description="圈内公开资料与对你可见的来源；不展示邮箱、私人配置或设备信息。"
        open={!!current}
        onOpenChange={(v) => !v && setPerson(undefined)}
      >
        {current && (
          <>
            <div className="row">
              <Avatar className="size-14">
                <AvatarFallback>{current.name[0]}</AvatarFallback>
              </Avatar>
              <div>
                <h2>{current.name}</h2>
                <p>{bios[current.id]}</p>
              </div>
            </div>
            <h3 className="mt-6">对你可见的分享</h3>
            {data.sources
              .filter(
                (s) =>
                  s.owner === current.id &&
                  s.sharing !== "private" &&
                  visibleSource(s, data),
              )
              .map((s) => (
                <div className="list-row" key={s.id}>
                  <div>
                    <strong>{s.name}</strong>
                    <small>{s.nodes} 个示例节点</small>
                  </div>
                  <Button asChild variant="outline">
                    <Link to={`/subscriptions/new?source=${s.id}`}>
                      用于订阅
                    </Link>
                  </Button>
                </div>
              ))}
            {!data.sources.some(
              (s) =>
                s.owner === current.id &&
                s.sharing !== "private" &&
                visibleSource(s, data),
            ) && <p className="hint">暂时没有对你可见的分享。</p>}
          </>
        )}
      </Modal>
      <Modal
        title="管理分组"
        description="只改变演示成员分组，不自动扩大任何来源授权。"
        open={!!editGroup}
        onOpenChange={(v) => !v && setEditGroup(undefined)}
      >
        {data.members
          .filter((m) => m.active)
          .map((m) => (
            <Label className="source-choice" key={m.id}>
              <Checkbox
                checked={
                  data.groups
                    .find((g) => g.id === editGroup)
                    ?.members.includes(m.id) ?? false
                }
                onCheckedChange={(v) =>
                  update("调整演示分组成员，来源授权不变", (d) => {
                    const g = d.groups.find((g) => g.id === editGroup)!;
                    g.members =
                      v === true
                        ? [...g.members, m.id]
                        : g.members.filter((x) => x !== m.id);
                  })
                }
              />
              {m.name}
            </Label>
          ))}
      </Modal>
      <Modal
        title="创建成员分组"
        description="例如家人、同事或旅行伙伴。"
        open={newGroup}
        onOpenChange={setNewGroup}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!groupName.trim()) return;
            update("创建成员分组", (d) =>
              d.groups.push({
                id: crypto.randomUUID(),
                name: groupName.trim(),
                members: [],
              }),
            );
            setGroupName("");
            setNewGroup(false);
          }}
        >
          <Label htmlFor="group-name">分组名称</Label>
          <Input
            id="group-name"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            required
            maxLength={40}
          />
          <Button className="mt-5">创建分组</Button>
        </form>
      </Modal>
      <Modal
        title="停止向这位成员分享？"
        description="演示将标记为停止分享，已暴露的名额保留为待释放。真实授权撤销尚未接入。"
        open={!!stop}
        onOpenChange={(v) => !v && setStop(undefined)}
      >
        <div className="form-actions">
          <Button variant="outline" onClick={() => setStop(undefined)}>
            取消
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              update("停止成员分享，暴露名额仍保留", (d) => {
                const u = d.usage.find(
                  (u) =>
                    u.sourceId === stop!.sourceId &&
                    u.memberId === stop!.memberId,
                )!;
                u.state = "revoked";
              });
              setStop(undefined);
            }}
          >
            确认停止（演示）
          </Button>
        </div>
      </Modal>
    </>
  );
}
