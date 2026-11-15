import {sourceShadowsocksCipherSchema,shadowsocksKeySize} from "@palsproxy/contracts";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { createSocket } from "node:dgram";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { stringify } from "yaml";
import { circleFixture } from "../fixtures/circle.ts";
import { startMihomo } from "./mihomo-client.ts";

test(
  "SS and SOCKS source matrix transfers TCP and UDP through real generated Mihomo subscriptions",
  { timeout: 120000 },
  async (t) => {
    const executable = process.env.PALSPROXY_MIHOMO_BIN;
    assert(executable, "Set PALSPROXY_MIHOMO_BIN to a verified Mihomo binary");
    const dir = await mkdtemp(join(tmpdir(), "palsproxy-ss-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const f = await circleFixture(t, {
      runtime: true,
      origin: "http://127.0.0.1:8788",
      ipMode: "local",
    });
    const echo = createServer((socket) => socket.pipe(socket));
    await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise<void>((resolve) => echo.close(() => resolve())));
    const echoPort = (echo.address() as { port: number }).port;
    const udp = createSocket("udp4");
    udp.on("message", (data, peer) => udp.send(data, peer.port, peer.address));
    await new Promise<void>((resolve) => udp.bind(0, "127.0.0.1", resolve));
    t.after(() => udp.close());
    const udpPort = udp.address().port;
    for (const cipher of [...sourceShadowsocksCipherSchema.options,"socks"]) {
      const reservation = createServer();
      await new Promise<void>((resolve) =>
        reservation.listen(0, "127.0.0.1", resolve),
      );
      const port = (reservation.address() as { port: number }).port;
      await new Promise<void>((resolve) => reservation.close(() => resolve()));
      const password = shadowsocksKeySize(cipher)?randomBytes(shadowsocksKeySize(cipher)).toString("base64"): " test:" + randomBytes(24).toString("hex") + "#\n密码 ";
      const server = await startMihomo(
        executable,
        join(dir, cipher + "-server"),
        stringify({
          proxies: [{ name: "direct", type: "direct" }],
          rules: ["MATCH,DIRECT"],
          listeners: [
            {
              name: "ss-in",
              type: cipher==="socks"?"socks":"shadowsocks",
              listen: "127.0.0.1",
              port,
              ...(cipher==="socks"?{users:[{username:"fixture-user",password}]}:{cipher,password}),
              udp: true,
            },
          ],
        }),
      );
      t.after(() => server.close());
      const node = {
        name: cipher,
        protocol: cipher==="socks"?"socks":"ss",
        server: "127.0.0.1",
        port,
        ...(cipher==="socks"?{username:"fixture-user",tls:false}:{cipher}),
        password,
        udp: true,
      };
      const created = await f.request("/sources", "alice", "POST", {
        name: cipher,
        kind: "manual",
        nodes: [node],
      });
      assert.equal(created.status, 201);
      const source = await created.json();
      const subscription = await f.request("/subscriptions", "alice", "POST", {
        name: cipher,
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      });
      assert.equal(subscription.status, 201);
      const sub = await subscription.json();
      const link = await (
        await f.request("/subscriptions/" + sub.id + "/link", "alice")
      ).json();
      const path = new URL(link.url).pathname.replace("/api/v1", "");
      const download = async () => {
        const response = await f.request(path, "unknown");
        assert.equal(response.status, 200);
        return response.text();
      };
      const client = await startMihomo(
        executable,
        join(dir, cipher + "-client"),
        await download(),
      );
      t.after(() => client.close());
      const payload = randomBytes(16384);
      assert.deepEqual(await client.transfer(echoPort, payload), payload);
      const datagram = randomBytes(512);
      t.diagnostic(cipher + " UDP transfer after current configuration");
      assert.deepEqual(await client.transferUDP(udpPort, datagram), datagram);
      assert.equal(
        (
          await f.request(
            "/sources/" + source.id + "/nodes",
            "alice",
            "PUT",
            { nodes: [{ ...node, password: shadowsocksKeySize(cipher)?randomBytes(shadowsocksKeySize(cipher)).toString("base64"):"synthetic-wrong-password" }] },
            { "If-Match": '"1"' },
          )
        ).status,
        200,
      );
      await client.reload(await download());
      await assert.rejects(client.transfer(echoPort, Buffer.from("rejected")));
      await assert.rejects(
        client.transferUDP(udpPort, Buffer.from("rejected")),
      );
      assert.equal(
        (
          await f.request(
            "/sources/" + source.id + "/nodes",
            "alice",
            "PUT",
            { nodes: [node] },
            { "If-Match": '"2"' },
          )
        ).status,
        200,
      );
      await client.reload(await download());
      assert.deepEqual(await client.transfer(echoPort, payload), payload);
      assert.deepEqual(await client.transferUDP(udpPort, datagram), datagram);
      await client.close();
      await server.close();
      t.diagnostic(
        cipher +
          " TCP, UDP, wrong-password rejection and refreshed configuration passed",
      );
    }
  },
);
