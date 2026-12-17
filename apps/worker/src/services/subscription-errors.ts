import { RenderError } from "@palsproxy/subscriptions/render";
import type { IncompatibleNodes } from "@palsproxy/contracts";
import { AppError } from "./errors.ts";

export const groupErrors = {
  sing_box_unsupported_fallback:
    "sing-box 不支持故障转移组，请改用手动选择或自动测速。",
  sing_box_unsupported_load_balance:
    "sing-box 不支持负载均衡组，请改用手动选择或自动测速。",
  surge_unsupported_strategy: "Surge 负载均衡请使用一致性哈希。",
  surge_conflicting_test_urls:
    "Surge 使用全局测速地址，请统一各策略组的测速地址。",
};
const compatibilityMessages = new Map([
  ...Object.entries(groupErrors),
  ["dns_address", "检查 DNS 地址和端口，请勿包含凭据、查询参数或出口标记。"],
  ["dns_reference", "指定的 DNS 服务器组不存在，请重新选择。"],
  ["dns_duplicate", "同一解析条件只能出现一次。"],
  ["dns_system", "系统解析只能在独立的直连组中使用。"],
  ["dns_bootstrap", "DNS 地址含域名，请在常规设置中填写引导 DNS 的 IP。"],
  ["dns_cycle", "为避免解析回环，请将「节点域名解析」设为直连的服务器组。"],
  ["dns_h3", "使用「遵循分流规则」时，请关闭优先 HTTP/3。"],
  ["dns_mode", "请先移除 Fake-IP 地址段及例外，或启用 Fake-IP。"],
  ["dns_fallback", "请为备用 DNS 选择与默认 DNS 不同的组。"],
  ["dns_range", "Fake-IP 的 IPv4 网段应至少包含 16 个地址。"],
  ["dns_group", "DNS 使用的策略组已失效。请编辑服务器组并重新选择查询出口。"],
  ["dns_fake_target", "本导出格式未支持 Fake-IP，请改用 redir-host。"],
  ["dns_geosite_target", "本格式无法导出 GeoSite 解析规则，请改用域名条件。"],
  [
    "dns_mihomo",
    "直连专用解析、遵循分流、备用 DNS、Hosts 和高级选项目前仅导出到 Mihomo。",
  ],
  [
    "dns_single",
    "当前 sing-box 导出每组只支持一个地址，引导 DNS 也只支持一个 IP。",
  ],
  [
    "dns_surge",
    "Surge 导出支持直连 IP、系统解析或 DoH 及按域名分流。请移除节点专用解析、引导、列表和 IPv6 覆盖。",
  ],
  ["dns_group_name", "DNS 查询出口的组名不能含 #、&、% 或 +。"],
  ["dns_condition", "每条解析规则只能指定一个条件。"],
  ["dns_yaml", "DNS 格式无效。请检查字段、地址、组名和数量。"],
  ["dns_limit", "DNS 配置超出大小限制。"],

  [
    "owner_route_constraints_too_large",
    "节点用途限制超出配置容量。请减少订阅所含线路后重试。",
  ],
  [
    "mihomo_h2_vless_unavailable",
    "Mihomo 无法使用启用 UDP 或连接复用的 VLESS HTTP/2，请使用 sing-box TLS 或其他传输。",
  ],
  [
    "surge_unsupported_settings",
    "Surge 需要连续两个监听端口，且不支持 silent 或 error 日志级别。请检查模板设置。",
  ],
  [
    "surge_unsupported_transport",
    "当前有节点的传输或连接选项无法转换为 Surge 配置。",
  ],
  ["surge_unsupported_cipher", "当前有节点使用 Surge 不支持的加密方式。"],
  [
    "sing_box_unsupported_geoip",
    "sing-box 不支持 GEOIP 规则。请使用默认分流或将模板中的 GEOIP 改为域名或网段。",
  ],
  [
    "sing_box_unsupported_transport",
    "当前有节点的传输或连接选项无法转换为 sing-box 配置。",
  ],
  [
    "sing_box_unsupported_encryption",
    "当前有节点使用 sing-box 不支持的 VLESS 加密方式。",
  ],
]);

/** Publish only allowlisted compatibility reasons; never expose renderer inputs. */
export function clientCompatibilityError(error: unknown): AppError | undefined {
  if (!(error instanceof RenderError)) return undefined;
  const message = compatibilityMessages.get(error.code);
  return message ? new AppError(error.code, 409, message) : undefined;
}

/** Only the authenticated preview may attach excluded names, after its final access check. */
export class SubscriptionPreviewFormatError extends AppError {
  readonly incompatible: IncompatibleNodes;
  constructor(failure: AppError, incompatible: IncompatibleNodes) {
    super(failure.code, failure.status, failure.message);
    this.incompatible = incompatible;
  }
}
