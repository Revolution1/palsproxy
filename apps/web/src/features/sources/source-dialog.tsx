import { HelpTip } from "../../components/help-tip";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useDemo } from "../../demo/context";
import type { Source } from "../../demo/store";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Checkbox } from "../../components/ui/checkbox";
import { SelectField } from "../../components/fields";
const protocols = [
  "VLESS",
  "VMess",
  "Trojan",
  "Shadowsocks",
  "Hysteria",
  "Hysteria2",
  "TUIC",
  "AnyTLS",
  "SOCKS",
  "HTTP",
  "Naive",
  "Mieru",
];
export function SourceModal({
  open,
  onOpenChange,
  source,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  source?: Source;
}) {
  return (
    <Modal
      className="sm:max-w-[680px]"
      title={source ? "编辑节点来源" : "添加节点来源"}
      description="订阅导入或手动录入节点；设置分享范围与订阅分发限制。当前仅为演示，不保存地址或凭证。"
      open={open}
      onOpenChange={onOpenChange}
    >
      {open && <SourceForm source={source} close={() => onOpenChange(false)} />}
    </Modal>
  );
}
function SourceForm({ source, close }: { source?: Source; close: () => void }) {
  const { data, update } = useDemo();
  const [kind, setKind] = useState(source?.kind ?? "subscription");
  const [sharing, setSharing] = useState(source?.sharing ?? "private");
  const [groups, setGroups] = useState(source?.groupIds ?? []);
  const [limited, setLimited] = useState(!!source?.distribution);
  const [nodes, setNodes] = useState(
    source?.manualNodes ?? [{ name: "", protocol: "VLESS", region: "自定义" }],
  );
  const [error, setError] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (sharing === "groups" && !groups.length) {
      setError("请至少选择一个分组。");
      return;
    }
    if (source && source.owner !== "you") {
      setError("只有来源所有者可以编辑。");
      return;
    }
    const distribution = limited
      ? {
          maxIps: Number(f.get("maxIps")),
          windowHours: Number(f.get("windowHours")),
        }
      : undefined;
    if (
      distribution &&
      (!Number.isInteger(distribution.maxIps) ||
        distribution.maxIps < 1 ||
        distribution.maxIps > 1000 ||
        !Number.isInteger(distribution.windowHours) ||
        distribution.windowHours < 1 ||
        distribution.windowHours > 168)
    ) {
      setError("请填写有效的 IP 上限和时间窗口。");
      return;
    }
    update(source ? "更新节点来源" : "添加节点来源", (d) => {
      const next: Source = {
        ...source,
        id: source?.id ?? crypto.randomUUID(),
        name: String(f.get("name")).trim(),
        owner: "you",
        kind,
        sharing,
        groupIds: sharing === "groups" ? groups : [],
        distribution,
        manualNodes:
          kind === "manual"
            ? nodes.map((n) => ({ ...n, name: n.name.trim() }))
            : source?.kind === "selfhosted"
              ? source.manualNodes
              : undefined,
        nodes: kind === "manual" ? nodes.length : (source?.nodes ?? 0),
        status: kind === "manual" ? "ready" : (source?.status ?? "pending"),
      };
      if (source)
        d.sources[d.sources.findIndex((s) => s.id === source.id)] = next;
      else d.sources.push(next);
    });
    close();
  }
  return (
    <form onSubmit={submit} className="source-editor">
      <Label htmlFor="source-name">来源名称</Label>
      <Input
        id="source-name"
        name="name"
        defaultValue={source?.name}
        required
        maxLength={80}
        pattern=".*\S.*"
        placeholder="例如：我的备用线路"
      />
      <Label className="mt-4">来源类型</Label>
      <SelectField
        aria-label="来源类型"
        value={kind}
        disabled={!!source}
        onChange={(e) => setKind(e.target.value as typeof kind)}
      >
        <option value="subscription">订阅地址导入</option>
        <option value="manual">手动添加节点</option>
        {kind === "selfhosted" && (
          <option value="selfhosted">自建服务器节点</option>
        )}
      </SelectField>
      {kind === "subscription" ? (
        <>
          <Label className="mt-4" htmlFor="source-url">
            上游订阅地址（演示不保存）
          </Label>
          <Input
            id="source-url"
            type="url"
            required={!source}
            pattern="https?://.*"
            placeholder={
              source
                ? "留空保留；演示不更新真实地址"
                : "https://example.invalid/sub/demo"
            }
          />
        </>
      ) : kind === "selfhosted" ? (
        <div className="infra-callout">
          <p>节点由 Agent 配置管理，此处只修改来源名称、分享范围与分发限制。</p>
          <Button asChild variant="outline">
            <Link
              to={"/machines/" + source?.machineId + "?tab=nodes"}
              onClick={close}
            >
              管理服务器节点
            </Link>
          </Button>
        </div>
      ) : (
        <>
          <p className="hint">
            按节点填写协议、地址、端口和认证信息。此原型只保留名称、协议、地区摘要；TLS、传输、Reality
            等协议配置与真实连接验证待接入。
          </p>
          {nodes.map((node, i) => (
            <fieldset className="panel p-3 mb-3" key={i}>
              <legend>节点 {i + 1}</legend>
              <Label htmlFor={`node-name-${i}`}>节点名称</Label>
              <Input
                id={`node-name-${i}`}
                value={node.name}
                required
                pattern=".*\S.*"
                maxLength={80}
                onChange={(e) =>
                  setNodes(
                    nodes.map((n, j) =>
                      j === i ? { ...n, name: e.target.value } : n,
                    ),
                  )
                }
              />
              <Label className="mt-3">协议</Label>
              <SelectField
                aria-label={`节点 ${i + 1} 协议`}
                value={node.protocol}
                onChange={(e) =>
                  setNodes(
                    nodes.map((n, j) =>
                      j === i ? { ...n, protocol: e.target.value } : n,
                    ),
                  )
                }
              >
                {protocols.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </SelectField>
              <Label className="mt-3" htmlFor={`node-host-${i}`}>
                服务器地址（不保存）
              </Label>
              <Input
                id={`node-host-${i}`}
                required={!source}
                placeholder="node.example.invalid"
              />
              <Label className="mt-3" htmlFor={`node-port-${i}`}>
                端口（不保存）
              </Label>
              <Input
                id={`node-port-${i}`}
                type="number"
                min={1}
                max={65535}
                defaultValue={443}
                required
              />
              <Label className="mt-3" htmlFor={`node-secret-${i}`}>
                认证信息 / UUID / 密码（不保存）
              </Label>
              <Input
                id={`node-secret-${i}`}
                type="password"
                autoComplete="new-password"
                required={!source}
                placeholder={source ? "演示不保留凭证" : "请使用虚构数据演示"}
              />
              <Button
                type="button"
                variant="ghost"
                disabled={nodes.length === 1}
                onClick={() => setNodes(nodes.filter((_, j) => j !== i))}
              >
                移除此节点
              </Button>
            </fieldset>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setNodes([
                ...nodes,
                { name: "", protocol: "VLESS", region: "自定义" },
              ])
            }
          >
            再添加一个节点
          </Button>
        </>
      )}
      <div className="help-label mt-4">
        <Label>分享给谁</Label>
        <HelpTip label="分享范围">
          仅自己不会出现在朋友的可用来源中；朋友圈或指定分组决定谁能选择这个来源，不会替对方自动创建订阅。
        </HelpTip>
      </div>
      <SelectField
        aria-label="分享给谁"
        value={sharing}
        onChange={(e) => setSharing(e.target.value as typeof sharing)}
      >
        <option value="private">仅自己</option>
        <option value="circle">整个朋友圈</option>
        <option value="groups">指定朋友圈分组</option>
      </SelectField>
      {sharing === "groups" && (
        <div className="my-3">
          {data.groups.map((g) => (
            <Label key={g.id} className="flex gap-2 my-2">
              <Checkbox
                checked={groups.includes(g.id)}
                onCheckedChange={(v) =>
                  setGroups(
                    v === true
                      ? [...groups, g.id]
                      : groups.filter((id) => id !== g.id),
                  )
                }
              />
              {g.name} · {g.members.length} 位成员
            </Label>
          ))}
          <p className="hint">
            演示按当前组成员过滤可用来源。生产环境新增组成员须经来源所有者确认授权。
          </p>
        </div>
      )}
      <Label className="flex gap-2 mt-4">
        <Checkbox
          checked={limited}
          onCheckedChange={(v) => setLimited(v === true)}
        />
        启用订阅分发 IP 限制
      </Label>
      {limited && (
        <div className="grid grid-cols-2 gap-3 my-3">
          <div>
            <div className="help-label">
              <Label htmlFor="max-ips">最多不同 IP</Label>
              <HelpTip label="最多不同 IP">
                按同一来源所有下游订阅合计不同请求
                IP，不是按单个链接计算。它不等于实际在线设备数，也不能保证不触发上游限制。
              </HelpTip>
            </div>
            <Input
              id="max-ips"
              name="maxIps"
              type="number"
              min={1}
              max={1000}
              step={1}
              defaultValue={source?.distribution?.maxIps ?? 5}
              required
            />
          </div>
          <div>
            <div className="help-label">
              <Label htmlFor="window-hours">滚动窗口（小时）</Label>
              <HelpTip label="滚动窗口">
                从最近一次请求向前统计这段时间内的 IP。已有 IP
                刷新会延长记录；窗口到期不代表代理已经断线。
              </HelpTip>
            </div>
            <Input
              id="window-hours"
              name="windowHours"
              type="number"
              min={1}
              max={168}
              step={1}
              defaultValue={source?.distribution?.windowHours ?? 6}
              required
            />
          </div>
        </div>
      )}
      <p className="hint">
        限制同一来源所有下游订阅的分发 IP；满额时新 IP 的结果剔除此源，已有 IP
        可刷新。不是节点在线 IP 统计，不能撤回已下载配置。真实限制服务尚未接入。
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="form-actions">
        <Button type="button" variant="outline" onClick={close}>
          取消
        </Button>
        <Button>保存来源</Button>
      </div>
    </form>
  );
}
