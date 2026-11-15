import {
  shadowsocksPluginSchema,
  type ShadowsocksPlugin,
  ssPluginPasswordSchema,
} from "@palsproxy/contracts";

/** Parse the bounded SIP003 option mapping, including escaped delimiters. */
type PluginFields = { plugin: ShadowsocksPlugin; plugin_password?: string };
export function parsePluginURI(value: string): PluginFields {
  if (value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value))
    throw Error("invalid plugin options");
  const separator = value.indexOf(";"),
    name = separator < 0 ? value : value.slice(0, separator),
    options = separator < 0 ? "" : value.slice(separator + 1);
  let key = "",
    text = "",
    isValue = false,
    escaped = false;
  const parts = new Map<string, string | true>();
  const finish = () => {
    if (!key || parts.has(key)) throw Error("invalid plugin options");
    parts.set(key, isValue ? text : true);
    key = "";
    text = "";
    isValue = false;
  };
  for (const char of options) {
    if (escaped) {
      if (isValue) text += char;
      else key += char;
      escaped = false;
    } else if (char === "\\") escaped = true;
    else if (char === ";") finish();
    else if (char === "=" && !isValue) isValue = true;
    else if (isValue) text += char;
    else key += char;
  }
  if (escaped) throw Error("invalid plugin options");
  if (key || isValue) finish();
  const type = name === "obfs-local" ? "obfs" : name;
  const allowed =
    type === "obfs"
      ? ["obfs", "mode", "obfs-host", "host"]
      : type === "v2ray-plugin"
        ? ["mode", "host", "path", "tls", "mux"]
        : type === "shadow-tls"
          ? ["host", "version", "password", "client-fingerprint"]
          : type === "restls"
            ? [
                "host",
                "password",
                "version-hint",
                "restls-script",
                "client-fingerprint",
              ]
            : [];
  if (
    !allowed.length ||
    [...parts.keys()].some((key) => !allowed.includes(key))
  )
    throw Error("unsupported plugin option");
  const string = (key: string) => {
    const v = parts.get(key);
    if (v === true) throw Error("invalid plugin value");
    return v;
  };
  const alias = (a: string, b: string) => {
    const av = string(a),
      bv = string(b);
    if (av !== undefined && bv !== undefined && av !== bv)
      throw Error("conflicting plugin options");
    return av ?? bv;
  };
  const boolean = (key: string) => {
    const v = parts.get(key);
    if (v === undefined) return false;
    if (v === true || v === "true" || v === "1") return true;
    if (key === "mux" && (v === "false" || v === "0")) return false;
    throw Error("invalid plugin flag");
  };
  const plugin = shadowsocksPluginSchema.parse(
    type === "shadow-tls"
      ? {
          type,
          host: string("host"),
          version: parts.has("version") ? Number(string("version")) : undefined,
          client_fingerprint: string("client-fingerprint"),
        }
      : type === "restls"
        ? {
            type,
            host: string("host"),
            version_hint: string("version-hint"),
            restls_script: string("restls-script"),
            client_fingerprint: string("client-fingerprint"),
          }
        : type === "obfs"
          ? {
              type,
              mode: alias("obfs", "mode"),
              host: alias("obfs-host", "host"),
            }
          : {
              type,
              mode: string("mode"),
              host: string("host"),
              path: string("path"),
              tls: boolean("tls"),
              mux: boolean("mux"),
            },
  );
  return {
    plugin,
    ...(type === "shadow-tls" || type === "restls"
      ? { plugin_password: ssPluginPasswordSchema.parse(string("password")) }
      : {}),
  };
}
export function pluginFromClash(
  name: unknown,
  raw: unknown,
  fingerprint?: unknown,
): PluginFields | undefined {
  if (name === undefined) {
    if (raw !== undefined || fingerprint !== undefined)
      throw Error("plugin options without plugin");
    return undefined;
  }
  if (
    typeof name !== "string" ||
    (raw !== undefined &&
      (typeof raw !== "object" || raw === null || Array.isArray(raw)))
  )
    throw Error("invalid plugin options");
  const opts = (raw ?? {}) as Record<string, unknown>;
  if (Object.hasOwn(opts, "type")) throw Error("invalid plugin options");
  if (name === "shadow-tls" || name === "restls") {
    const allowed =
      name === "shadow-tls"
        ? ["host", "version", "password"]
        : ["host", "password", "version-hint", "restls-script"];
    if (Object.keys(opts).some((key) => !allowed.includes(key)))
      throw Error("unsupported plugin option");
    const {
      password,
      "version-hint": version_hint,
      "restls-script": restls_script,
      ...rest
    } = opts;
    return {
      plugin: shadowsocksPluginSchema.parse({
        ...rest,
        type: name,
        ...(version_hint === undefined ? {} : { version_hint }),
        ...(restls_script === undefined ? {} : { restls_script }),
        ...(fingerprint === undefined
          ? {}
          : { client_fingerprint: fingerprint }),
      }),
      plugin_password: ssPluginPasswordSchema.parse(password),
    };
  }
  if (fingerprint !== undefined) throw Error("unsupported plugin fingerprint");
  if (name === "obfs" || name === "obfs-local")
    return { plugin: shadowsocksPluginSchema.parse({ type: "obfs", ...opts }) };
  if (name !== "v2ray-plugin") throw Error("unsupported plugin");
  const { headers, ...settings } = opts;
  if (headers !== undefined) {
    if (
      typeof headers !== "object" ||
      !headers ||
      Array.isArray(headers) ||
      Object.keys(headers).some((k) => k !== "Host") ||
      (headers as { Host?: unknown }).Host !== settings.host
    )
      throw Error("unsupported plugin headers");
  }
  return { plugin: shadowsocksPluginSchema.parse({ type: name, ...settings }) };
}
export function mihomoPlugin(
  plugin: ShadowsocksPlugin,
  server: string,
  password?: string,
) {
  if (plugin.type === "shadow-tls" || plugin.type === "restls")
    return {
      plugin: plugin.type,
      ...(plugin.client_fingerprint
        ? { "client-fingerprint": plugin.client_fingerprint }
        : {}),
      "plugin-opts": {
        host: plugin.host,
        password,
        ...(plugin.type === "shadow-tls"
          ? { version: plugin.version }
          : {
              "version-hint": plugin.version_hint,
              "restls-script": plugin.restls_script,
            }),
      },
    };
  const { type, ...options } = plugin;
  return {
    plugin: type,
    "plugin-opts": {
      ...options,
      host: plugin.host ?? (type === "obfs" ? "www.bing.com" : server),
    },
  };
}
const escape = (value: string) => value.replace(/[\\;=]/g, "\\$&");
export function singBoxPlugin(
  plugin: Extract<ShadowsocksPlugin, { type: "obfs" | "v2ray-plugin" }>,
  server: string,
) {
  return plugin.type === "obfs"
    ? {
        plugin: "obfs-local",
        plugin_opts: `obfs=${plugin.mode};obfs-host=${escape(plugin.host ?? "www.bing.com")}`,
      }
    : {
        plugin: "v2ray-plugin",
        plugin_opts: [
          "mode=websocket",
          `host=${escape(plugin.host ?? server)}`,
          `path=${escape(plugin.path)}`,
          `mux=${plugin.mux ? 1 : 0}`,
          ...(plugin.tls ? ["tls"] : []),
        ].join(";"),
      };
}
export function redactPlugin(plugin: ShadowsocksPlugin): ShadowsocksPlugin {
  return {
    ...plugin,
    host: "redacted.invalid",
    ...(plugin.type === "v2ray-plugin" ? { path: "/redacted" } : {}),
  };
}
