import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useDemo } from "../../demo/context";
import {
  addInfraEvent,
  validateNodeDraft,
  type Machine,
} from "../../demo/infrastructure";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";

export function ConnectMachine({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  return (
    <Modal
      title="接入服务器"
      description="先保存服务器信息，再体验 Agent 注册状态。演示不会签发真实令牌或安装任何软件。"
      open={open}
      onOpenChange={onOpenChange}
    >
      {open && <ConnectForm close={() => onOpenChange(false)} />}
    </Modal>
  );
}
function ConnectForm({ close }: { close: () => void }) {
  const { update } = useDemo(),
    navigate = useNavigate();
  const [name, setName] = useState(""),
    [region, setRegion] = useState("日本 · 东京");
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const id = crypto.randomUUID();
    update("创建待接入的示例服务器", (d) => {
      d.infrastructure.machines.push({
        id,
        name: name.trim(),
        region,
        state: "pending",
        address: "192.0.2.30",
        cpu: 0,
        memory: 0,
      });
      addInfraEvent(
        d.infrastructure,
        id,
        undefined,
        "登记服务器",
        "等待 Agent 注册 · 演示",
      );
    });
    close();
    navigate("/machines/" + id);
  }
  return (
    <form onSubmit={submit} className="infra-form">
      <Label htmlFor="machine-name">服务器名称</Label>
      <Input
        id="machine-name"
        required
        maxLength={80}
        pattern=".*\S.*"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="例如：我的香港服务器"
      />
      <Label>所在地区</Label>
      <SelectField
        aria-label="服务器地区"
        value={region}
        onChange={(e) => setRegion(e.target.value)}
      >
        <option>日本 · 东京</option>
        <option>香港</option>
        <option>新加坡</option>
        <option>其他地区</option>
      </SelectField>
      <p className="hint">
        真实版本将生成短期接入说明；此处只使用保留地址作为示例。
      </p>
      <div className="form-actions">
        <Button type="button" variant="outline" onClick={close}>
          取消
        </Button>
        <Button type="submit">保存并查看接入流程</Button>
      </div>
    </form>
  );
}
export function CreateNode({
  machine,
  open,
  onOpenChange,
}: {
  machine: Machine;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  return (
    <Modal
      title="创建自建节点"
      description="创建一个示例节点并加入这台服务器的来源，不连接真实服务器。"
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-[600px]"
    >
      {open && <NodeForm machine={machine} close={() => onOpenChange(false)} />}
    </Modal>
  );
}
function NodeForm({ machine, close }: { machine: Machine; close: () => void }) {
  const { data, update } = useDemo(),
    navigate = useNavigate();
  const [name, setName] = useState(""),
    [protocol, setProtocol] = useState("Trojan"),
    [port, setPort] = useState("9443"),
    [host, setHost] = useState("new.example.invalid"),
    [dnsMode, setDnsMode] = useState<"manual" | "cloudflare">("manual"),
    [error, setError] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    const message = validateNodeDraft(machine, data.infrastructure.nodes, {
      name,
      host,
      protocol,
      port: Number(port),
    });
    if (message) {
      setError(message);
      return;
    }
    const id = crypto.randomUUID();
    update("创建示例节点", (d) => {
      d.infrastructure.nodes.push({
        id,
        machineId: machine.id,
        name: name.trim(),
        protocol,
        port: Number(port),
        host,
        dnsMode,
        dns: "pending",
        certificate: "pending",
        certificateDays: 0,
        enabled: true,
        applied: false,
        external: "unknown",
        revision: 1,
      });
      addInfraEvent(
        d.infrastructure,
        machine.id,
        id,
        "创建节点",
        "等待域名、证书与配置检查 · 未实际执行",
      );
    });
    close();
    navigate(`/machines/${machine.id}/nodes/${id}?tab=connection`);
  }
  return (
    <form onSubmit={submit} className="infra-form">
      <Label htmlFor="node-name">节点名称</Label>
      <Input
        id="node-name"
        required
        maxLength={80}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setError("");
        }}
        placeholder="例如：香港日常"
      />
      <div className="infra-form-grid">
        <div>
          <Label>协议</Label>
          <SelectField
            aria-label="节点协议"
            value={protocol}
            onChange={(e) => setProtocol(e.target.value)}
          >
            <option>Trojan</option>
            <option>VLESS</option>
            <option>Hysteria2</option>
          </SelectField>
        </div>
        <div>
          <Label htmlFor="node-port">
            监听端口 · {protocol === "Hysteria2" ? "UDP" : "TCP"}
          </Label>
          <Input
            id="node-port"
            type="number"
            min={1}
            max={65535}
            required
            value={port}
            onChange={(e) => setPort(e.target.value)}
          />
        </div>
      </div>
      <p className="hint">
        仅展示 TLS
        直连配置样例，不表示这三个协议已集成。其他协议随后按能力开放。
      </p>
      <Label htmlFor="node-domain">连接域名</Label>
      <Input
        id="node-domain"
        value={host}
        required
        onChange={(e) => setHost(e.target.value.toLowerCase().trim())}
      />
      <Label>DNS 方式</Label>
      <SelectField
        aria-label="节点 DNS 方式"
        value={dnsMode}
        onChange={(e) => setDnsMode(e.target.value as typeof dnsMode)}
      >
        <option value="manual">手动解析 · 任意服务商</option>
        <option value="cloudflare">Cloudflare · 示例授权</option>
      </SelectField>
      <p className="hint">
        证书策略：
        {dnsMode === "cloudflare" ? "自动 DNS-01（演示）" : "外部证书（演示）"}
        。真实 DNS、证书签发和 Agent 应用尚未连接。
      </p>
      <div className="infra-callout">
        自动加入「
        {data.sources.find((s) => s.id === "hosted-" + machine.id)?.name ??
          machine.name + " · 自建节点"}
        」。
        {data.sources.find((s) => s.id === "hosted-" + machine.id)?.sharing ===
        "circle"
          ? "此来源已分享给朋友圈，新增节点检查通过后也会对圈内成员开放。"
          : data.sources.find((s) => s.id === "hosted-" + machine.id)
                ?.sharing === "groups"
            ? "此来源已分享给指定分组，新增节点检查通过后也会对这些分组开放。"
            : "当前仅自己可见，检查通过后可用于订阅。"}
      </div>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <div className="form-actions">
        <Button type="button" variant="outline" onClick={close}>
          取消
        </Button>
        <Button type="submit">创建示例节点</Button>
      </div>
    </form>
  );
}
