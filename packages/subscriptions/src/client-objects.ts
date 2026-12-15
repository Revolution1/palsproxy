import type { ManualNode } from "@palsproxy/contracts";
import { mihomoProxy } from "./render.ts";
import { RenderError } from "./render-error.ts";

function egern(n: ManualNode, name: string) {
  const address = { name, server: n.server, port: n.port };
  const base = { ...address, udp_relay: n.udp };
  const tls = {
    sni: "sni" in n ? n.sni : undefined,
    skip_tls_verify: "skip_cert_verify" in n && !!n.skip_cert_verify,
    reality:
      "security" in n && n.security === "reality"
        ? { public_key: n.reality_public_key, short_id: n.reality_short_id }
        : undefined,
  };
  switch (n.protocol) {
    case "ss":
      return {
        shadowsocks: {
          ...base,
          method:
            n.cipher === "chacha20-ietf-poly1305"
              ? "chacha20-poly1305"
              : n.cipher,
          password: n.password,
          ...(n.plugin?.type === "obfs"
            ? {
                obfs: n.plugin.mode,
                obfs_host: n.plugin.host ?? "www.bing.com",
              }
            : {}),
        },
      };
    case "http":
    case "socks": {
      const type =
        n.protocol === "http"
          ? n.tls
            ? "https"
            : "http"
          : n.tls
            ? "socks5_tls"
            : "socks5";
      return {
        [type]: {
          ...(n.protocol === "socks" ? base : address),
          ...(n.username ? { username: n.username, password: n.password } : {}),
          ...(n.tls ? tls : {}),
        },
      };
    }
    case "trojan":
    case "vmess":
    case "vless": {
      const ws =
        n.network === "ws"
          ? {
              path: n.ws_path ?? "/",
              ...(n.protocol === "trojan"
                ? { host: n.ws_host }
                : { headers: n.ws_host ? { Host: n.ws_host } : undefined }),
            }
          : undefined;
      if (n.protocol === "trojan")
        return {
          trojan: { ...base, ...tls, password: n.password, websocket: ws },
        };
      const secure =
        n.protocol === "vmess" ? n.tls !== false : n.security !== "none";
      const transport = ws
        ? { [secure ? "wss" : "ws"]: { ...ws, ...(secure ? tls : {}) } }
        : n.network === "grpc"
          ? {
              grpc: {
                service_name: n.grpc_service_name ?? "GunService",
                ...tls,
              },
            }
          : secure
            ? { tls }
            : { tcp: {} };
      return {
        [n.protocol]: {
          ...base,
          user_id: n.password,
          transport,
          ...(n.protocol === "vmess"
            ? { security: n.security, legacy: false }
            : { flow: n.flow || undefined }),
        },
      };
    }
    case "anytls":
      return { anytls: { ...base, ...tls, password: n.password, tfo: n.tfo } };
    case "tuic":
      return {
        tuic: {
          ...address,
          ...tls,
          uuid: n.uuid,
          password: n.password,
          alpn: n.alpn.length ? n.alpn : ["h3"],
        },
      };
    case "hysteria2":
      return {
        hysteria2: {
          ...base,
          ...tls,
          auth: n.password,
          port_hopping: n.ports,
          port_hopping_interval: n.hop_interval,
          ...(n.obfs_enabled
            ? { obfs: "salamander", obfs_password: n.obfs_password }
            : {}),
        },
      };
    default:
      throw new RenderError("unsupported_protocol");
  }
}

export function clientObject(
  target: "egern" | "stash" | "shadowrocket" | "json",
  n: ManualNode,
  name: string,
) {
  if (target === "egern") return egern(n, name);
  if (n.protocol === "naive")
    return {
      type: "naive",
      name,
      server: n.server,
      port: n.port,
      username: n.username,
      password: n.password,
      sni: n.sni,
      quic: n.quic,
      "udp-over-tcp": n.udp,
    };
  const proxy: Record<string, unknown> = mihomoProxy(n, name);
  if (target === "stash" && n.protocol === "vless" && proxy.servername) {
    proxy.sni = proxy.servername;
    delete proxy.servername;
  }
  return proxy;
}
