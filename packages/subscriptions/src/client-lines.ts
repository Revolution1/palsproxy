import type { ManualNode } from "@palsproxy/contracts";
import { RenderError } from "./render-error.ts";
import { bracket } from "./uri-output.ts";

type LineTarget = "quantumult-x" | "loon" | "surfboard";
export function lineValueUnsupported(target: LineTarget, n: ManualNode) {
  const invalid =
    target === "quantumult-x"
      ? /[,;#\u0000-\u001f\u007f\u0085\u2028\u2029]|^\s|\s$/u
      : /["\\\u0000-\u001f\u007f\u0085\u2028\u2029]/u;
  const fields = [
    n.password,
    "username" in n && n.username,
    "ws_path" in n && n.ws_path,
    "ws_host" in n && n.ws_host,
    n.protocol === "ss" && n.plugin?.type === "obfs" && n.plugin.host,
    "obfs_password" in n && n.obfs_password,
    "grpc_service_name" in n && n.grpc_service_name,
    ...("alpn" in n && target !== "quantumult-x" ? n.alpn : []),
  ];
  return (
    fields.some((v) => typeof v === "string" && invalid.test(v)) ||
    ("alpn" in n &&
      n.alpn.some((p) =>
        target === "quantumult-x"
          ? new TextEncoder().encode(p).length > 255
          : p.includes(","),
      )) ||
    (target === "surfboard" && "ws_host" in n && n.ws_host?.includes("|"))
  );
}

export function clientLine(target: LineTarget, n: ManualNode, name: string) {
  if (lineValueUnsupported(target, n))
    throw new RenderError("unsupported_value");
  const qx = target === "quantumult-x",
    loon = target === "loon";
  const tls =
    n.protocol === "ss"
      ? false
      : n.protocol === "vmess"
        ? n.tls !== false
        : n.protocol === "vless"
          ? n.security !== "none"
          : "tls" in n
            ? n.tls
            : true;
  const reality = "security" in n && n.security === "reality";
  const kind =
    n.protocol === "ss"
      ? loon || qx
        ? "shadowsocks"
        : "ss"
      : n.protocol === "socks"
        ? n.tls && target === "surfboard"
          ? "socks5-tls"
          : "socks5"
        : n.protocol === "http" && tls && !qx
          ? "https"
          : n.protocol === "tuic"
            ? "tuic-v5"
            : n.protocol;
  const fields = qx
    ? [kind + "=" + bracket(n.server) + ":" + n.port]
    : [name + "=" + kind, n.server, String(n.port)];
  const quoted = (v: string) => '"' + v + '"';
  const field = (v: string) => (!qx && /[,;#\s=]/.test(v) ? quoted(v) : v);
  const add = (key: string, v: string | number | boolean | undefined) => {
    if (v !== undefined) fields.push(key + "=" + field(String(v)));
  };
  switch (n.protocol) {
    case "ss":
      if (loon) fields.push(n.cipher, quoted(n.password));
      else {
        add(qx ? "method" : "encrypt-method", n.cipher);
        add("password", n.password);
      }
      if (n.plugin?.type === "obfs") {
        add(loon ? "obfs-name" : "obfs", n.plugin.mode);
        add("obfs-host", n.plugin.host ?? "www.bing.com");
      }
      break;
    case "http":
    case "socks":
      if (n.username) {
        if (!qx)
          fields.push(
            field(n.username),
            loon ? quoted(n.password) : field(n.password),
          );
        else {
          add("username", n.username);
          add("password", n.password);
        }
      }
      if ((qx || (loon && n.protocol === "socks")) && tls)
        add("over-tls", true);
      break;
    case "vmess":
    case "vless":
    case "trojan": {
      const cipher = n.protocol === "vmess" ? n.security : "none";
      if (loon) {
        if (n.protocol === "vmess")
          fields.push(
            cipher === "chacha20-poly1305" ? "chacha20-ietf-poly1305" : cipher,
          );
        fields.push(quoted(n.password));
        if (n.protocol !== "trojan" || n.network === "grpc")
          add("over-tls", tls);
      } else if (qx) {
        if (n.protocol !== "trojan")
          add("method", cipher === "none" ? "none" : "chacha20-poly1305");
        add("password", n.password);
        if (tls && n.network !== "ws") {
          if (n.protocol === "trojan") add("over-tls", true);
          else add("obfs", "over-tls");
        }
      } else {
        add(n.protocol === "trojan" ? "password" : "username", n.password);
        if (n.protocol === "vmess") {
          add("vmess-aead", true);
          if (n.security !== "auto")
            add(
              "encrypt-method",
              cipher === "chacha20-poly1305"
                ? "chacha20-ietf-poly1305"
                : cipher,
            );
        }
        if (!reality) add("tls", tls);
      }
      if (n.network === "ws") {
        if (qx) add("obfs", tls ? "wss" : "ws");
        else if (loon) add("transport", "ws");
        else add("ws", true);
        add(qx ? "obfs-uri" : loon ? "path" : "ws-path", n.ws_path ?? "/");
        if (n.ws_host)
          add(
            qx ? "obfs-host" : loon ? "host" : "ws-headers",
            qx || loon ? n.ws_host : "Host:" + n.ws_host,
          );
      } else if (n.network === "grpc") {
        if (loon) add("transport", "grpc");
        else add("grpc", true);
        add("grpc-service-name", n.grpc_service_name ?? "GunService");
      }
      if (n.protocol === "vless" && n.flow)
        add(qx ? "vless-flow" : "flow", n.flow);
      if (reality) {
        add(
          qx
            ? "reality-base64-pubkey"
            : loon
              ? "public-key"
              : "reality-public-key",
          n.reality_public_key,
        );
        add(
          qx ? "reality-hex-shortid" : loon ? "short-id" : "reality-short-id",
          n.reality_short_id,
        );
      }
      break;
    }
    case "anytls":
    case "hysteria2":
    case "tuic":
      if (loon) fields.push(quoted(n.password));
      else add("password", n.password);
      if (n.protocol === "anytls") {
        if (qx) add("over-tls", true);
        add(qx ? "fast-open" : "tfo", n.tfo);
        if (loon) add("idle-session-timeout", n.idle_session_timeout);
      }
      if (n.protocol === "tuic") add("uuid", n.uuid);
      if (n.protocol === "hysteria2") {
        if (n.ports) {
          const ports =
            target === "surfboard" ? n.ports.replaceAll(",", ";") : n.ports;
          fields.push(
            (loon ? "server-ports=" : "port-hopping=") +
              (qx ? ports : quoted(ports)),
          );
        }
        add(loon ? "hop-interval" : "port-hopping-interval", n.hop_interval);
        if (n.obfs_enabled) add("salamander-password", n.obfs_password);
      }
      break;
    default:
      throw new RenderError("unsupported_protocol");
  }
  if (tls) {
    const sni = "sni" in n ? n.sni : n.server;
    add(
      qx
        ? "tls-host"
        : loon &&
            !reality &&
            !("network" in n && n.network === "grpc") &&
            !["http", "socks"].includes(n.protocol)
          ? "tls-name"
          : "sni",
      sni,
    );
    const skip = "skip_cert_verify" in n && !!n.skip_cert_verify;
    if (!reality)
      add(qx ? "tls-verification" : "skip-cert-verify", qx ? !skip : skip);
    if ("alpn" in n && n.alpn.length) {
      if (qx)
        add(
          "tls-alpn",
          n.alpn
            .map((p) => {
              const bytes = new TextEncoder().encode(p);
              return [bytes.length, ...bytes]
                .map((b) => b.toString(16).padStart(2, "0"))
                .join("");
            })
            .join(""),
        );
      else add("alpn", n.alpn.join(","));
    }
  }
  if (n.protocol !== "http") add(loon ? "udp" : "udp-relay", n.udp);
  if (qx) fields.push("tag=" + name);
  return fields.join(",");
}
