import { RenderError } from "@palsproxy/subscriptions/render";
import { AppError } from "./errors.ts";

/** Publish only allowlisted compatibility reasons; never expose renderer inputs. */
export function clientCompatibilityError(error: unknown): AppError | undefined {
  if (
    error instanceof RenderError &&
    error.code === "mihomo_h2_vless_unavailable"
  )
    return new AppError(
      error.code,
      409,
      "Mihomo 无法使用启用 UDP 或连接复用的 VLESS HTTP/2，请使用 sing-box TLS 或其他传输。",
    );
  return undefined;
}
