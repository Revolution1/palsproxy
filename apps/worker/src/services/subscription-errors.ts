import { RenderError } from "@palsproxy/subscriptions/render";
import type { IncompatibleNodes } from "@palsproxy/contracts";
import { AppError } from "./errors.ts";

const compatibilityMessages = new Map([
  ["owner_route_constraints_too_large", "节点用途限制超出配置容量。请减少订阅所含线路后重试。"],
  ["mihomo_h2_vless_unavailable", "Mihomo 无法使用启用 UDP 或连接复用的 VLESS HTTP/2，请使用 sing-box TLS 或其他传输。"],
  ["surge_unsupported_settings", "Surge 需要连续两个监听端口，且不支持 silent 或 error 日志级别。请检查模板设置。"],
  ["surge_unsupported_transport", "当前有节点的传输或连接选项无法转换为 Surge 配置。"],
  ["surge_unsupported_cipher", "当前有节点使用 Surge 不支持的加密方式。"],
  ["sing_box_unsupported_geoip", "sing-box 不支持 GEOIP 规则。请使用默认分流或将模板中的 GEOIP 改为域名或网段。"],
  ["sing_box_unsupported_transport", "当前有节点的传输或连接选项无法转换为 sing-box 配置。"],
  ["sing_box_unsupported_encryption", "当前有节点使用 sing-box 不支持的 VLESS 加密方式。"],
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
