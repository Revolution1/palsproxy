import { createSocket } from "node:dgram";
import { spawn } from "node:child_process";
import { connect, createServer, isIPv4 } from "node:net";
import { randomBytes, X509Certificate } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { parse, stringify } from "yaml";
import assert from "node:assert/strict";
// The built-in LAN rule would bypass the proxy for the local echo server.
// Keep these loopback fixtures offline. No external GeoIP or rule downloads.
export function proxyTestEcho(text: string, singBox=false) {
  if (singBox) {
    const config = JSON.parse(text);
    const target = config.outbounds.find((entry: { server?:string }) => entry.server);
    assert(target?.tag);
    config.route.rules.unshift({ip_cidr:["127.0.0.1/32"],action:"route",outbound:target.tag});
    return JSON.stringify(config);
  }
  const config = parse(text);
  assert.equal(config.proxies.length,1);
  config.rules = ["MATCH," + config.proxies[0].name];
  delete config["rule-providers"];
  delete config.dns;
  return stringify(config);
}

async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
export async function startProxyClient(
  executable: string,
  directory: string,
  subscription: string,
  initialCA?: Buffer,
  target: "mihomo" | "sing-box" = "mihomo",
) {
  await mkdir(directory, { mode: 0o700 });
  const port = await freePort(),
    controller = await freePort(),
    secret = randomBytes(32).toString("hex"),
    path = join(
      directory,
      target === "sing-box" ? "config.json" : "config.yaml",
    );
  async function save(text: string, ca?: Buffer) {
    if (target === "sing-box") {
      const config = JSON.parse(text);
      assert(config.outbounds.some((node: any) => node.server));
      for (const node of config.outbounds) {
        assert.notEqual(node.tls?.insecure, true);
        if (ca && node.tls) node.tls.certificate = [ca.toString("utf8")];
        if (
          ca &&
          node.type === "shadowsocks" &&
          node.plugin === "v2ray-plugin"
        ) {
          const certificate = ca
            .toString("utf8")
            .replace(
              /-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s/g,
              "",
            );
          node.plugin_opts += ";certRaw=" + certificate; // isolated test trust, never product output
        }
      }
      config.inbounds = [
        {
          type: "mixed",
          tag: "mixed-in",
          listen: "127.0.0.1",
          listen_port: port,
        },
      ];
      config.experimental = {
        clash_api: { external_controller: "127.0.0.1:" + controller, secret },
      };
      await writeFile(path, JSON.stringify(config), { mode: 0o600 });
      return;
    }
    const config = parse(text);
    const packetEncoding = process.env.PALSPROXY_TEST_PACKET_ENCODING;
    if (packetEncoding !== undefined) {
      assert(["xudp", "packetaddr"].includes(packetEncoding));
      for (const proxy of config.proxies)
        if (proxy.type === "vless" && proxy.network === "h2")
          proxy["packet-encoding"] = packetEncoding;
    }
    assert(config.proxies.length > 0);
    assert(
      config.proxies.every(
        (proxy: Record<string, unknown>) => proxy["skip-cert-verify"] !== true,
      ),
    );
    // Keep generated proxies, groups and rules. Only add isolated local listeners and test trust roots.
    config["mixed-port"] = port;
    config["bind-address"] = "127.0.0.1";
    config["allow-lan"] = false;
    config["external-controller"] = "127.0.0.1:" + controller;
    config.secret = secret;
    // v1.19.33's upstream RawTLS field intentionally uses this spelling.
    if (ca) {
      config.tls = { "custom-certifactes": [ca.toString("utf8")] };
      // Restls caches its certificate pool at construction; isolate test trust
      // with the known certificate pin and explicit hostname verification.
      for (const proxy of config.proxies) {
        if (proxy.type === "ss" && proxy.plugin === "restls") {
          proxy["plugin-opts"].fingerprint = new X509Certificate(
            ca,
          ).fingerprint256
            .replaceAll(":", "")
            .toLowerCase();
          proxy["plugin-opts"]["name-cert-verify"] = proxy["plugin-opts"].host;
        }
      }
      for (const proxy of config.proxies)
        if (
          ((proxy.type === "http" || proxy.type === "socks5") && proxy.tls) ||
          proxy.type === "hysteria" ||
          proxy.type === "hysteria2" ||
          proxy.type === "tuic"
        )
          proxy.fingerprint = new X509Certificate(ca).fingerprint256
            .replaceAll(":", "")
            .toLowerCase();
    }
    await writeFile(path, stringify(config), { mode: 0o600 });
  }
  await save(subscription, initialCA);
  const launch = () =>
    spawn(
      executable,
      target === "sing-box"
        ? ["run", "-D", directory, "-c", path]
        : ["-d", directory, "-f", path],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
  let child = launch();
  let diagnostic = "",
    failed = false;
  function observe() {
    for (const stream of [child.stdout, child.stderr])
      stream?.on("data", (chunk) => {
        diagnostic = (diagnostic + String(chunk)).slice(-8000);
      });
    return new Promise<number | null>((resolve) => {
      child.once("exit", resolve);
      child.once("error", () => {
        failed = true;
        resolve(null);
      });
    });
  }
  let exited = observe();
  async function close() {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null)
      return;
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
  async function api(route: string, options: RequestInit = {}) {
    return fetch("http://127.0.0.1:" + controller + route, {
      ...options,
      headers: {
        Authorization: "Bearer " + secret,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(3000),
    });
  }
  async function waitReady() {
    let ready = false;
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (failed || child.exitCode !== null)
        throw Error("Mihomo exited during startup");
      try {
        if ((await api("/version")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await pause(100);
    }
    assert(ready, "Proxy controller did not become ready");
  }
  try {
    await waitReady();
  } catch (error) {
    await close();
    throw error;
  }
  return {
    redactedLog: () =>
      diagnostic.replace(/[A-Za-z0-9_+\/=:.\-]{20,}/g, "[redacted]"),
    diagnostics: () => ({
      certificate: /x509|certificate|unknown authority/i.test(diagnostic),
      unknownAuthority: /unknown authority/i.test(diagnostic),
      nameMismatch: /valid for|IP SAN|doesn.t contain|not valid for/i.test(
        diagnostic,
      ),
      expired: /expired|not yet valid/i.test(diagnostic),
      authentication: /407|need auth/i.test(diagnostic),
      handshake: /handshake/i.test(diagnostic),
      refused: /refused/i.test(diagnostic),
      networkDenied:
        /operation not permitted|permission denied|network is unreachable|no route to host/i.test(
          diagnostic,
        ),
      networkTimeout:
        /i\/o timeout|context deadline exceeded|connect.*timed out/i.test(
          diagnostic,
        ),
      proxyConfiguration:
        /proxy.*not found|no such proxy|unsupported.*proxy/i.test(diagnostic),
      eof: /EOF/i.test(diagnostic),
      httpStatuses: [
        ...new Set(
          [
            ...diagnostic.matchAll(
              /unexpected HTTP response status:\s*(\d{3})/gi,
            ),
          ].map((match) => Number(match[1])),
        ),
      ],
    }),
    close,
    async reload(text: string, ca?: Buffer) {
      if (target === "sing-box") {
        // sing-box's Clash API PUT /configs is a no-op; restart the isolated test process.
        await close();
        await save(text, ca);
        failed = false;
        diagnostic = "";
        child = launch();
        exited = observe();
        try {
          await waitReady();
        } catch (error) {
          await close();
          throw error;
        }
        return;
      }
      await save(text, ca);
      assert.equal(
        (
          await api("/configs?force=true", {
            method: "PUT",
            body: JSON.stringify({ path }),
          })
        ).status,
        204,
      );
      diagnostic = "";
    },
    transferUDP(
      targetPort: number,
      payload: Buffer,
      targetAddress = "127.0.0.1",
    ) {
      assert(isIPv4(targetAddress));
      return new Promise<Buffer>((resolve, reject) => {
        const tcp = connect({ host: "127.0.0.1", port }),
          udp = createSocket("udp4");
        let stage = 0,
          buffer = Buffer.alloc(0),
          finished = false,
          relayPort = 0;
        let retry: ReturnType<typeof setInterval> | undefined;
        const timer = setTimeout(
          () => finish(Error("Mihomo UDP timed out")),
          4000,
        );
        const finish = (error?: Error, value?: Buffer) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          clearInterval(retry);
          tcp.destroy();
          udp.close();
          if (error) reject(error);
          else resolve(value!);
        };
        udp.on("error", (error) => finish(error));
        tcp.on("error", (error) => finish(error));
        tcp.on("end", () => finish(Error("Mihomo UDP association closed")));
        udp.on("message", (data, info) => {
          if (info.address !== "127.0.0.1" || info.port !== relayPort) return;
          if (data.length < 10 || data[2] !== 0 || data[3] !== 1)
            return finish(Error("Unexpected SOCKS UDP response"));
          finish(undefined, data.subarray(10));
        });
        udp.bind(0, "127.0.0.1", () => tcp.write(Buffer.from([5, 1, 0])));
        tcp.on("data", (data) => {
          buffer = Buffer.concat([
            buffer,
            typeof data === "string" ? Buffer.from(data) : data,
          ]);
          if (stage === 0 && buffer.length >= 2) {
            if (buffer[0] !== 5 || buffer[1] !== 0)
              return finish(Error("SOCKS authentication failed"));
            buffer = buffer.subarray(2);
            stage = 1;
            tcp.write(Buffer.from([5, 3, 0, 1, 0, 0, 0, 0, 0, 0]));
          }
          if (stage === 1 && buffer.length >= 10) {
            if (buffer[0] !== 5 || buffer[1] !== 0 || buffer[3] !== 1)
              return finish(Error("SOCKS UDP association failed"));
            relayPort = buffer.readUInt16BE(8);
            stage = 2;
            const packet = Buffer.concat([
              Buffer.from([
                0,
                0,
                0,
                1,
                ...targetAddress.split(".").map(Number),
                targetPort >> 8,
                targetPort & 255,
              ]),
              payload,
            ]);
            const send = () => udp.send(packet, relayPort, "127.0.0.1");
            send();
            let remaining = 7;
            retry = setInterval(() => {
              if (finished || remaining-- <= 0) {
                clearInterval(retry);
                return;
              }
              send();
            }, 250);
          }
        });
      });
    },
    transfer(
      targetPort: number,
      payload: Buffer,
      until?: () => boolean,
      timeoutMs = 4000,
    ) {
      return new Promise<Buffer>((resolve, reject) => {
        const socket = connect({ host: "127.0.0.1", port });
        let headers = true,
          buffer = Buffer.alloc(0),
          finished = false;
        let next: ReturnType<typeof setTimeout> | undefined;
        const deadline = setTimeout(
          () => finish(Error("Mihomo stream condition timed out")),
          until ? 30000 : Math.max(8000, timeoutMs),
        );
        const finish = (error?: Error) => {
          if (finished) return;
          finished = true;
          clearTimeout(deadline);
          clearTimeout(next);
          socket.destroy();
          if (error) reject(error);
          else resolve(buffer);
        };
        socket.setTimeout(timeoutMs, () =>
          finish(Error("Mihomo transfer timed out")),
        );
        socket.once("error", (error) => finish(error));
        socket.once("end", () => {
          if (!finished) finish(Error("Mihomo tunnel closed"));
        });
        socket.once("connect", () =>
          socket.write(
            `CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\n\r\n`,
          ),
        );
        socket.on("data", (data) => {
          buffer = Buffer.concat([
            buffer,
            typeof data === "string" ? Buffer.from(data) : data,
          ]);
          if (buffer.length > payload.length + 16384)
            return finish(Error("Mihomo response too large"));
          if (headers) {
            const boundary = buffer.indexOf("\r\n\r\n");
            if (boundary < 0) return;
            if (
              !/^HTTP\/1\.[01] 200\b/.test(
                buffer.subarray(0, boundary).toString(),
              )
            )
              return finish(Error("Mihomo rejected CONNECT"));
            headers = false;
            buffer = buffer.subarray(boundary + 4);
            socket.write(payload);
          }
          if (!headers && buffer.length >= payload.length) {
            if (until && !buffer.equals(payload))
              return finish(Error("Mihomo stream content changed"));
            if (until && !until()) {
              buffer = Buffer.alloc(0);
              next = setTimeout(() => socket.write(payload), 500);
            } else finish();
          }
        });
      });
    },
  };
}

// Keep the existing fixture entry point for the Mihomo protocol matrix.
export { startProxyClient as startMihomo };
export function startSingBox(
  executable: string,
  directory: string,
  subscription: string,
  ca?: Buffer,
) {
  return startProxyClient(executable, directory, subscription, ca, "sing-box");
}
