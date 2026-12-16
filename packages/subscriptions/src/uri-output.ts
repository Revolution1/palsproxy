import { effectiveH2Hosts, type ManualNode } from "@palsproxy/contracts";
import { singBoxPlugin } from "./shadowsocks-plugin.ts";
import { RenderError } from "./render-error.ts";

export function base64Text(text: string) {
  const bytes = new TextEncoder().encode(text);
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
export function bracket(host: string) {
  return host.includes(":") ? "[" + host + "]" : host;
}

function transport(
  n: Extract<ManualNode, { protocol: "trojan" | "vmess" | "vless" }>,
) {
  switch (n.network) {
    case "ws":
      return { host: n.ws_host, path: n.ws_path ?? "/" };
    case "grpc":
      return { path: n.grpc_service_name ?? "GunService" };
    case "httpupgrade":
      return { host: n.httpupgrade_host, path: n.httpupgrade_path ?? "/" };
    case "h2":
      return {
        host: effectiveH2Hosts(n).join(",") || undefined,
        path: n.h2_path ?? "/",
      };
    case "xhttp":
      return {
        host: n.xhttp_host,
        path: n.xhttp_path ?? "/",
        mode: n.xhttp_mode ?? "auto",
        extra: JSON.stringify(n.xhttp_extra),
      };
    default:
      return {};
  }
}

export function nodeURI(n: ManualNode, name: string) {
  const host = bracket(n.server) + ":" + n.port;
  const enc = encodeURIComponent;
  const user = enc(n.password);
  const alpn = "alpn" in n ? n.alpn.join(",") || undefined : undefined;
  const tls = {
    sni: "sni" in n ? n.sni : undefined,
    alpn,
    fp: "client_fingerprint" in n ? n.client_fingerprint : undefined,
    allowInsecure:
      "skip_cert_verify" in n && n.skip_cert_verify ? 1 : undefined,
    udp: n.udp ? undefined : 0,
  };
  function uri(
    scheme: string,
    auth: string,
    query: Record<string, string | number | boolean | undefined> = {},
  ) {
    const params = Object.entries(query)
      .flatMap(([key, v]) => (v === undefined ? [] : [key + "=" + enc(v)]))
      .join("&");
    return (
      scheme +
      "://" +
      (auth ? auth + "@" : "") +
      host +
      (params ? (scheme === "ss" ? "/?" : "?") + params : "") +
      "#" +
      enc(name)
    );
  }
  switch (n.protocol) {
    case "ss": {
      let plugin;
      if (n.plugin) {
        if (n.plugin.type !== "obfs" && n.plugin.type !== "v2ray-plugin")
          throw new RenderError("unsupported_plugin");
        const p = singBoxPlugin(n.plugin, n.server);
        plugin = p.plugin + ";" + p.plugin_opts;
      }
      const auth = n.cipher.startsWith("2022-")
        ? n.cipher + ":" + user
        : base64Text(n.cipher + ":" + n.password)
            .replaceAll("+", "-")
            .replaceAll("/", "_")
            .replaceAll("=", "");
      return uri("ss", auth, { plugin });
    }
    case "vmess":
      return (
        "vmess://" +
        base64Text(
          JSON.stringify({
            v: "2",
            ps: name,
            add: n.server,
            port: String(n.port),
            id: n.password,
            aid: "0",
            scy: n.security,
            net: n.network ?? "tcp",
            type: "none",
            ...transport(n),
            tls: n.tls === false ? "" : "tls",
            sni: n.sni,
            alpn,
            ech: n.ech_config_list,
          }),
        )
      );
    case "trojan":
    case "vless": {
      const { path, ...rest } = transport(n);
      return uri(n.protocol, user, {
        ...tls,
        security: n.security ?? "tls",
        type: n.network ?? "tcp",
        ...rest,
        ...(n.network === "grpc" ? { serviceName: path } : { path }),
        pbk: n.reality_public_key,
        sid: n.reality_short_id,
        ech: n.ech_config_list,
        ...(n.protocol === "vless"
          ? { encryption: n.encryption ?? "none", flow: n.flow || undefined }
          : {}),
      });
    }
    case "anytls":
      return uri(n.protocol, user, {
        ...tls,
        tfo: n.tfo,
        "idle-session-check-interval": n.idle_session_check_interval,
        "idle-session-timeout": n.idle_session_timeout,
        "min-idle-session": n.min_idle_session,
      });
    case "tuic":
      return uri(n.protocol, n.uuid + ":" + user, {
        sni: n.sni,
        alpn,
        congestion_control: n.congestion_control,
        udp_relay_mode: n.udp_relay_mode,
      });
    case "hysteria2":
      return uri(n.protocol, user, {
        sni: n.sni,
        alpn,
        mport: n.ports,
        ...(n.obfs_enabled
          ? { obfs: "salamander", "obfs-password": n.obfs_password }
          : {}),
      });
    case "hysteria":
      return uri(n.protocol, "", {
        auth: n.password,
        sni: n.sni,
        alpn,
        mport: n.ports,
        upmbps: n.up_mbps,
        downmbps: n.down_mbps,
        ...(n.obfs_enabled
          ? { obfs: "xplus", obfsParam: n.obfs_password }
          : {}),
      });
    case "socks":
    case "http":
      return uri(
        n.protocol === "socks" ? "socks5" : n.tls ? "https" : "http",
        n.username ? enc(n.username) + ":" + user : "",
      );
    case "naive":
      return uri("naive+https", enc(n.username) + ":" + user, {
        sni: n.sni,
        quic: n.quic,
        "udp-over-tcp": n.udp,
      });
    default:
      throw new RenderError("unsupported_protocol");
  }
}
