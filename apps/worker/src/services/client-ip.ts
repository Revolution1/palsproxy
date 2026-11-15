import ipaddr from "ipaddr.js";
import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
// Reject ports, zones, lists, abbreviated or octal IPv4; normalize mapped IPv6.
export function canonicalIP(value: string | undefined): string | null {
  if (
    !value ||
    value.includes("%") ||
    !(z.ipv4().safeParse(value).success || z.ipv6().safeParse(value).success)
  )
    return null;
  try {
    return ipaddr.process(value).toString();
  } catch {
    return null;
  }
}
export function distributionClientIP(
  request: Request,
  env: Bindings,
): string | null {
  if (env.DISTRIBUTION_IP_MODE === "local") {
    try {
      const origin = new URL(env.APP_ORIGIN ?? "");
      if (
        ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname) &&
        origin.protocol === "http:"
      )
        return "127.0.0.1";
    } catch {}
    return null;
  }
  if (
    env.DISTRIBUTION_IP_MODE !== "cloudflare" ||
    !("cf" in request) ||
    !request.cf
  )
    return null;
  // Direct Cloudflare ingress only; Worker subrequests and Pseudo IPv4 overwrite require separate verification.
  if (request.headers.has("CF-Worker")) return null;
  const ip = canonicalIP(request.headers.get("CF-Connecting-IP") ?? undefined);
  if (
    ip === "2a06:98c0:3600::103" ||
    (ip &&
      ipaddr.parse(ip).kind() === "ipv4" &&
      Number(ip.split(".")[0]) >= 240)
  )
    return null;
  return ip;
}
