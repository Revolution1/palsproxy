import {isNodeListTarget} from "@palsproxy/contracts";
import {listOption} from "./list-compatibility.ts";
import { mihomoXHTTPExtra, mihomoXHTTPPath } from "./xhttp-extra.ts";
import { RenderError } from "./render-error.ts";
import { effectiveH2Hosts } from "@palsproxy/contracts";
import type { ManualNode, SubscriptionTarget } from "@palsproxy/contracts";

type TLSNode = Extract<ManualNode, { protocol: "trojan" | "vmess" | "vless" }>;

/** Connection options that cannot be represented at all in this target. */
export function incompatibleNodeOption(target: SubscriptionTarget, node: ManualNode) {
  if (isNodeListTarget(target)) return listOption(target,node);
  if (target === "surge-mac") target = "surge";
  if (target === "surge" && (("ech_config_list" in node && node.ech_config_list) || ("ech_dns" in node && node.ech_dns)))
    return "ECH";
  if (target === "surge" && node.protocol === "vless") {
    if (node.multiplex) return "multiplex";
    if (!node.udp || node.network === "h2" ||
        (node.network === "grpc" && node.security === "none"))
      return "transport";
    if (node.xhttp_extra?.downloadSettings) return "XHTTP";
    // Surge separates header pairs with pipes even inside a quoted argument.
    if (node.sni?.toLowerCase() === "off" || node.ws_host?.includes("|") ||
        node.httpupgrade_host?.includes("|")) return "value";
    for (const [key, val] of Object.entries(node.xhttp_extra?.headers ?? {}))
      if (key.includes("|") || /[|"\\\t]/.test(val)) return "value";
    return;
  }
  if ("network" in node && node.network === "xhttp" && (target !== "clash-meta" || node.protocol !== "vless"))
    return "XHTTP";
}

/** Explicit client projections; protocol transports never pass arbitrary fields through. */
export function mihomoTransport(node: ManualNode) {
  if (
    node.protocol !== "trojan" &&
    node.protocol !== "vmess" &&
    node.protocol !== "vless"
  )
    return {};
  switch (node.network) {
    case "h2":
      if (node.protocol === "vless" && (node.udp || node.multiplex))
        throw new RenderError("mihomo_h2_vless_unavailable");
      if (node.protocol === "trojan")
        throw new RenderError("mihomo_unsupported_transport");
      return {
        network: "h2",
        "h2-opts": {
          path: node.h2_path ?? "/",
          ...(effectiveH2Hosts(node).length
            ? { host: effectiveH2Hosts(node) }
            : {}),
        },
      };
    case "xhttp":
      if (incompatibleNodeOption("clash-meta", node))
        throw new RenderError("mihomo_unsupported_transport");
      return {
        network: "xhttp",
        "xhttp-opts": {
          path: mihomoXHTTPPath(node.xhttp_path ?? "/", node.xhttp_extra),
          host: node.xhttp_host ?? "",
          mode: node.xhttp_mode ?? "auto",
          ...mihomoXHTTPExtra(node.xhttp_extra),
        },
      };
    case "httpupgrade":
      return {
        network: "ws",
        "ws-opts": {
          "v2ray-http-upgrade": true,
          path: node.httpupgrade_path ?? "/",
          headers: node.httpupgrade_host ? { Host: node.httpupgrade_host } : {},
        },
      };
    case "grpc":
      return {
        network: "grpc",
        "grpc-opts": {
          "grpc-service-name": node.grpc_service_name ?? "GunService",
        },
      };
    case "ws":
      return {
        network: "ws",
        "ws-opts": {
          path: node.ws_path ?? "/",
          headers: node.ws_host ? { Host: node.ws_host } : {},
        },
      };
    default:
      return { network: "tcp" };
  }
}

export function singBoxTransport(node: TLSNode) {
  if (incompatibleNodeOption("sing-box", node))
    throw new RenderError("sing_box_unsupported_transport");
  switch (node.network) {
    case "h2":
      if (
        (node.protocol === "vmess" && node.tls === false) ||
        (node.protocol === "vless" && node.security === "none")
      )
        throw new RenderError("sing_box_unsupported_transport");
      return {
        transport: {
          type: "http",
          path: node.h2_path ?? "/",
          ...(effectiveH2Hosts(node).length
            ? { host: effectiveH2Hosts(node) }
            : {}),
        },
      };
    case "httpupgrade":
      return {
        transport: {
          type: "httpupgrade",
          path: node.httpupgrade_path ?? "/",
          ...(node.httpupgrade_host ? { host: node.httpupgrade_host } : {}),
        },
      };
    case "grpc": {
      const service = node.grpc_service_name ?? "GunService";
      if (
        service.startsWith("/") &&
        (service.split("/").length !== 3 || !service.endsWith("/Tun"))
      )
        throw new RenderError("sing_box_unsupported_transport");
      return {
        transport: {
          type: "grpc",
          service_name: service.startsWith("/")
            ? service.slice(1, -4)
            : service,
        },
      };
    }
    case "ws":
      if (
        node.ws_path &&
        new URL(node.ws_path, "https://transport.invalid").search
      )
        throw new RenderError("sing_box_unsupported_transport");
      return {
        transport: {
          type: "ws",
          path: node.ws_path ?? "/",
          ...(node.ws_host ? { headers: { Host: node.ws_host } } : {}),
        },
      };
    default:
      return {};
  }
}
