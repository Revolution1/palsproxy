import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, sep } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { type Request, Response } from "miniflare";
import { nodeDNSCheckSchema } from "@palsproxy/contracts";
import { circleFixture } from "../fixtures/circle.ts";

// Explicit opt-in: real resolver traffic, isolated D1, no preview or remote writes.
test(
  "Worker DNS API resolves real A/AAAA through an explicit local proxy",
  { skip: !process.env.PALSPROXY_TEST_DNS_PROXY },
  async (t) => {
    const proxy = new URL(process.env.PALSPROXY_TEST_DNS_PROXY!);
    assert.equal(proxy.protocol, "http:");
    assert(["127.0.0.1", "localhost", "[::1]"].includes(proxy.hostname));
    assert(!proxy.username && !proxy.password);
    const queried: string[] = [];
    const f = await circleFixture(t, {
      runtime: true,
      origin: "http://127.0.0.1:18789",
      outboundService: async (request: Request) => {
        const url = new URL(request.url);
        assert.equal(url.origin, "https://cloudflare-dns.com");
        assert.equal(url.pathname, "/dns-query");
        assert.equal(request.method, "GET");
        assert.equal(url.searchParams.get("name"), "example.com");
        assert(["A", "AAAA"].includes(url.searchParams.get("type")!));
        queried.push(url.searchParams.get("type")!);
        const { stdout } = await promisify(execFile)(
          "curl",
          [
            "--proxy",
            proxy.href,
            "--fail",
            "--silent",
            "--show-error",
            "--max-time",
            "4",
            "--max-filesize",
            "65536",
            "-H",
            "accept: application/dns-json",
            url.href,
          ],
          { timeout: 5000, maxBuffer: 65536 },
        );
        return new Response(stdout, {
          headers: { "Content-Type": "application/dns-json" },
        });
      },
    });
    const created = await f.request("/machines", "alice", "POST", {
      name: "Live DNS integration",
    });
    assert.equal(created.status, 201);
    const machine = await created.json();
    const enrollment = await f.request(
      "/machines/" + machine.id + "/enrollment",
      "alice",
      "POST",
      {},
      { "If-Match": '"' + machine.revision + '"' },
    );
    assert.equal(enrollment.status, 200);
    const token = (await enrollment.json()).token;
    const paired = await f.request(
      "/agent/enroll",
      "none",
      "POST",
      { machine_token: "pm_" + "a".repeat(64) },
      { Authorization: "Bearer " + token },
    );
    assert.equal(paired.status, 200);
    const current = await (
      await f.request("/machines/" + machine.id, "alice")
    ).json();
    const added = await f.request(
      "/machines/" + machine.id + "/nodes",
      "alice",
      "POST",
      {
        name: "DNS only",
        settings: {
          protocol: "trojan",
          listen: "127.0.0.1",
          port: 8443,
          server: "example.com",
          server_port: 443,
          server_name: "example.com",
          certificate_ref: "main",
        },
      },
      { "If-Match": '"' + current.revision + '"' },
    );
    assert.equal(added.status, 201);
    const node = await added.json();
    const checked = await f.request(
      "/machines/" + machine.id + "/nodes/" + node.node_id + "/dns-check",
      "alice",
      "POST",
      {},
    );
    assert.equal(checked.status, 200);
    assert.equal(checked.headers.get("cache-control"), "no-store");
    const result = nodeDNSCheckSchema.parse(await checked.json());
    assert.equal(result.mode, "dns");
    assert.equal(result.host, "example.com");
    assert.deepEqual(queried.sort(), ["A", "AAAA"]);
    assert.deepEqual(result.results.map((record) => record.type).sort(), [
      "A",
      "AAAA",
    ]);
    for (const record of result.results) {
      assert.equal(record.state, "resolved");
      assert.equal(record.error, null);
      assert(record.records.length > 0);
    }
    if (process.env.PALSPROXY_TEST_DNS_BROWSER === "1") {
      await verifyBrowser(f, machine.id);
      t.diagnostic(
        "Real DNS results rendered in Chinese and English mobile browser views.",
      );
    }
  },
);

async function verifyBrowser(
  f: Awaited<ReturnType<typeof circleFixture>>,
  machineId: string,
) {
  const { chromium } = createRequire(import.meta.url)(
    process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
  );
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PALSPROXY_CHROME_BIN
      ? { executablePath: process.env.PALSPROXY_CHROME_BIN }
      : {}),
  });
  const origin = "http://127.0.0.1:18789";
  const assets = fileURLToPath(new URL("../../../web/dist/", import.meta.url));
  try {
    for (const language of ["zh-CN", "en"]) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      await context.addInitScript(
        (lang: string) => localStorage.setItem("palsproxy.language", lang),
        language,
      );
      const [name, value] = f.cookies.alice.split("=");
      await context.addCookies([
        { name, value, url: origin, httpOnly: true, sameSite: "Lax" },
      ]);
      // Serve the built SPA and forward its API requests to this isolated real Worker.
      await context.route(origin + "/**", async (route: any) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname.startsWith("/api/")) {
          const response = await f.dispatch(request.url(), {
            method: request.method(),
            headers: await request.allHeaders(),
            body: ["GET", "HEAD"].includes(request.method())
              ? undefined
              : (request.postData() ?? undefined),
          });
          await route.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: Buffer.from(await response.arrayBuffer()),
          });
          return;
        }
        const path = resolve(
          assets,
          "." +
            (url.pathname === "/"
              ? "/index.html"
              : decodeURIComponent(url.pathname)),
        );
        assert(path.startsWith(assets.endsWith(sep) ? assets : assets + sep));
        const contentType = path.endsWith(".js")
          ? "text/javascript"
          : path.endsWith(".css")
            ? "text/css"
            : path.endsWith(".svg")
              ? "image/svg+xml"
              : path.endsWith(".png")
                ? "image/png"
                : "text/html";
        await route.fulfill({ contentType, body: await readFile(path) });
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error: Error) => errors.push(error.message));
      await page.goto(origin);
      await page
        .getByRole("button", {
          name: language === "en" ? "Open navigation" : "打开导航",
          exact: true,
        })
        .click();
      await page
        .getByRole("link", {
          name: language === "en" ? "My servers" : "自建服务器",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", { name: "Live DNS integration", exact: true })
        .click();
      await page
        .getByRole("tab", {
          name: language === "en" ? "Nodes & connection" : "节点与连接",
          exact: true,
        })
        .click();
      const checked = page.waitForResponse(
        (response: any) =>
          response.url().includes("/machines/" + machineId + "/nodes/") &&
          response.url().endsWith("/dns-check"),
      );
      await page
        .getByRole("button", {
          name: language === "en" ? "Check DNS" : "检查解析",
          exact: true,
        })
        .click();
      const response = await checked;
      assert.equal(response.status(), 200);
      const result = nodeDNSCheckSchema.parse(await response.json());
      for (const item of result.results) {
        assert.equal(item.state, "resolved");
        assert(item.records.length > 0);
        for (const record of item.records) {
          const text =
            record.address +
            " · " +
            (language === "en"
              ? "Record TTL: " +
                new Intl.NumberFormat(language).format(record.ttl) +
                " seconds"
              : "记录 TTL：" +
                new Intl.NumberFormat(language).format(record.ttl) +
                " 秒");
          await page.getByText(text, { exact: true }).waitFor();
        }
      }
      assert.equal(
        await page
          .getByRole("main")
          .evaluate(
            (element: HTMLElement) =>
              element.scrollWidth <= element.clientWidth + 1,
          ),
        true,
      );
      assert.deepEqual(errors, []);
      if (process.env.PALSPROXY_DNS_SCREENSHOT && language === "en") {
        await page
          .getByText("IPv6 · AAAA", { exact: true })
          .scrollIntoViewIfNeeded();
        await page.screenshot({
          path: process.env.PALSPROXY_DNS_SCREENSHOT,
          fullPage: true,
        });
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
