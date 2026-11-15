import { HelpTip } from "../../components/help-tip";
import { useState } from "react";
import { useDemo } from "../../demo/context";
import { addInfraEvent, type HostedNode } from "../../demo/infrastructure";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";

export function DomainInspector({ node }: { node: HostedNode }) {
  const { data, update } = useDemo();
  const machine = data.infrastructure.machines.find(
    (m) => m.id === node.machineId,
  )!;
  const [mode, setMode] = useState(node.dnsMode),
    [host, setHost] = useState(node.host),
    [error, setError] = useState("");
  function save() {
    if (
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+example\.invalid$/.test(
        host,
      )
    ) {
      setError("请使用 name.example.invalid 格式的演示域名。");
      return;
    }
    if (
      data.infrastructure.nodes.some((n) => n.id !== node.id && n.host === host)
    ) {
      setError("该域名已绑定其他节点。");
      return;
    }
    update("保存域名绑定演示", (d) => {
      const n = d.infrastructure.nodes.find((n) => n.id === node.id)!;
      Object.assign(n, {
        host,
        dnsMode: mode,
        dns: "pending",
        external: "unknown",
        certificate: "pending",
        certificateDays: 0,
        renewalFailed: false,
        applied: false,
        revision: n.revision + 1,
      });
      addInfraEvent(
        d.infrastructure,
        n.machineId,
        n.id,
        "域名绑定变更",
        "等待检查；该节点暂停进入可选来源",
      );
    });
    setError("");
  }
  function simulate(ok: boolean) {
    update(ok ? "载入节点检查成功示例" : "载入 DNS 异常示例", (d) => {
      const n = d.infrastructure.nodes.find((n) => n.id === node.id)!;
      if (ok) {
        Object.assign(n, {
          dns: "ready",
          certificate: "valid",
          certificateDays: 60,
          renewalFailed: false,
          applied: true,
          external: "passed",
        });
      } else {
        Object.assign(n, { dns: "mismatch", external: "failed" });
      }
      addInfraEvent(
        d.infrastructure,
        n.machineId,
        n.id,
        ok ? "域名、证书与协议检查" : "DNS 检查",
        ok
          ? "示例验证通过，无真实网络请求"
          : "示例 AAAA 不一致，节点从可选来源剔除",
      );
    });
  }
  return (
    <div className="infra-form">
      <div className="infra-callout">
        {node.dns === "mismatch"
          ? "AAAA 指向与预期不一致。示例修复：移除错误的 IPv6 记录，重新检查。"
          : node.certificate === "pending"
            ? "等待解析验证、证书部署与节点应用。"
            : node.renewalFailed
              ? "DNS 授权失效，自动续期失败。旧证书仍有效，需修复授权后重试。"
              : "当前解析与证书示例检查通过。"}
      </div>
      <div className="help-label">
        <Label htmlFor={"domain-" + node.id}>绑定域名</Label>
        <HelpTip label="绑定域名">
          这是客户端连接此节点的域名，需指向节点服务器，并与有效证书匹配。它与面板域名可以不同；演示只接受
          example.invalid。
        </HelpTip>
      </div>
      <Input
        id={"domain-" + node.id}
        value={host}
        onChange={(e) => setHost(e.target.value.toLowerCase().trim())}
      />
      <div className="help-label">
        <Label>解析方式</Label>
        <HelpTip label="解析方式">
          手动模式由你维护 DNS；Cloudflare
          模式计划由受限凭证管理记录。当前都仅模拟结果，未修改真实解析。直连节点使用
          DNS-only。
        </HelpTip>
      </div>
      <SelectField
        aria-label="解析方式"
        value={mode}
        onChange={(e) => setMode(e.target.value as typeof mode)}
      >
        <option value="manual">手动配置</option>
        <option value="cloudflare">Cloudflare 示例授权</option>
      </SelectField>
      <div className="infra-record">
        <strong>记录预览 · {host}</strong>
        <p>A → {machine.address}</p>
        <p>代理状态：DNS-only · IPv6：未配置，不创建 AAAA</p>
        <small>
          {mode === "manual"
            ? "正式版本由你在 DNS 服务商添加，面板只检查。"
            : "使用虚构授权展示流程；未保存 API Token，不修改任何 zone。"}
        </small>
      </div>
      <div className="detail-list">
        <div>
          <span>证书策略</span>
          <strong>
            {node.dnsMode === "cloudflare"
              ? "自动 DNS-01 · 示例"
              : "外部证书 · 示例"}
          </strong>
        </div>
        <div>
          <span>实际部署</span>
          <strong>
            {node.certificate === "pending"
              ? "待部署"
              : "示例证书已部署 · 剩余 " + node.certificateDays + " 天"}
          </strong>
        </div>
        <div>
          <span>配置版本</span>
          <strong>
            期望 v{node.revision} /{" "}
            {node.applied ? "已应用 v" + node.revision : "等待应用"}
          </strong>
        </div>
      </div>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <Button
        onClick={save}
        disabled={host === node.host && mode === node.dnsMode}
      >
        保存绑定演示
      </Button>
      <div className="infra-simulation">
        <strong>检查结果演示</strong>
        <p>切换结果观察健康状态和来源列表如何变化，不会执行真实检查。</p>
        <div className="row wrap">
          <Button
            variant="outline"
            disabled={machine.state !== "online"}
            onClick={() => simulate(true)}
          >
            载入检查成功示例
          </Button>
          <Button
            variant="outline"
            disabled={machine.state !== "online"}
            onClick={() => simulate(false)}
          >
            载入 DNS 异常示例
          </Button>
          <Button
            variant="outline"
            disabled={
              node.certificate === "pending" || machine.state !== "online"
            }
            onClick={() =>
              update("演示证书续期失败", (d) => {
                const n = d.infrastructure.nodes.find((n) => n.id === node.id)!;
                n.renewalFailed = true;
                n.certificate = "expiring";
                n.certificateDays = 6;
                addInfraEvent(
                  d.infrastructure,
                  n.machineId,
                  n.id,
                  "证书续期",
                  "示例 DNS 授权失效；保留仍有效的旧证书",
                );
              })
            }
          >
            演示续期失败
          </Button>
        </div>
        {machine.state !== "online" && <p>Agent 未在线，无法演示部署确认。</p>}
      </div>
    </div>
  );
}
