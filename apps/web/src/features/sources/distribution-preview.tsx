import { useState } from "react";
import {
  admitDistribution,
  type IpLease,
} from "../../../../../packages/subscriptions/src/distribution";
import type { Source } from "../../demo/store";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
export function DistributionPreview({ source }: { source: Source }) {
  const [leases, setLeases] = useState<IpLease[]>([]);
  const [ip, setIp] = useState("192.0.2.1");
  const [now, setNow] = useState(0);
  const [message, setMessage] = useState("选择示例 IP，模拟获取一次下游订阅。");
  if (!source.distribution)
    return <p className="hint">未启用订阅分发 IP 限制。</p>;
  const policy = source.distribution;
  const active = leases.filter(
    (l) => l.lastIssuedAt > now - policy.windowHours * 3600000,
  );
  return (
    <section className="panel p-3 mt-4">
      <h3>分发规则试验 · 虚构 IP</h3>
      <p className="hint">
        窗口 {policy.windowHours} 小时，最多 {policy.maxIps} 个 IP。当前{" "}
        {active.length} / {policy.maxIps}，模拟时间 +{now / 3600000} 小时。
      </p>
      <SelectField
        aria-label="模拟请求 IP"
        value={ip}
        onChange={(e) => setIp(e.target.value)}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <option key={i} value={`192.0.2.${i + 1}`}>
            192.0.2.{i + 1}
          </option>
        ))}
      </SelectField>
      <div className="form-actions">
        <Button
          variant="outline"
          onClick={() => {
            const r = admitDistribution(policy, leases, ip, now);
            setLeases(r.leases);
            setMessage(
              r.allowed
                ? `包含此源 · ${source.nodes} 个节点摘要`
                : "剔除此源 · 本次不分发；其余来源需继续校验。若没有剩余节点，则拒绝返回配置。",
            );
          }}
        >
          模拟获取订阅
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setNow(now + policy.windowHours * 3600000);
            setMessage("窗口已前进；旧分发记录到期不代表旧客户端已经断开。");
          }}
        >
          前进一个窗口
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setLeases([]);
            setNow(0);
            setMessage("试验已重置，不影响真实数据。");
          }}
        >
          重置试验
        </Button>
      </div>
      <p role="status">{message}</p>
      <p className="hint">
        仅试验分发规则，不生成真实配置、不读取你的 IP，也不统计实际代理连接。
      </p>
    </section>
  );
}
