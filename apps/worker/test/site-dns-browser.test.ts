import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
test(
  "automatic node domain renders in both languages and screen sizes",
  { skip: !process.env.PALSPROXY_PLAYWRIGHT_MODULE, timeout: 90000 },
  async (t) => {
    const instance = crypto.randomUUID();
    const f = await circleFixture(t, {
      origin: "http://127.0.0.1:18789",
      siteDNS: {
        SITE_DNS_ENABLED: "true",
        SITE_DNS_INSTANCE_ID: instance,
        SITE_DNS_ZONE_ID: "a".repeat(32),
        SITE_DNS_ZONE_NAME: "example.com",
        SITE_DNS_TEMPLATE: "*.nodes.example.com",
        SITE_DNS_TOKEN: "synthetic-site-token",
      },
    });
    const p: Principal = {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 100,
    };
    const machine = crypto.randomUUID();
    await new MachineRepository(f.db).create(p, machine, {
      name: "automatic DNS",
    });
    await f.db
      .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
      .bind(machine)
      .run();
    const input = {
      name: "Trojan automatic DNS",
      settings: {
        protocol: "trojan",
        listen: "0.0.0.0",
        port: 443,
        server: "8.8.8.8",
        server_port: 443,
        server_name: "before.example.com",
        certificate_ref: "main",
      },
    };
    const headers = {
      "If-Match": '"1"',
      "Idempotency-Key": crypto.randomUUID(),
    };
    const created = await f.request(
      `/machines/${machine}/nodes`,
      "alice",
      "POST",
      input,
      headers,
    );
    assert.equal(created.status, 201);
    const body = (await created.json()) as any;
    assert.match(body.settings.server, /^[a-f0-9]{20}\.nodes\.example\.com$/);
    assert.equal(body.settings.server_name, body.settings.server);
    assert.equal(JSON.stringify(body).includes("synthetic-site-token"), false);
    assert.equal(
      await f.db
        .prepare("SELECT ipv4 FROM node_dns_expectations WHERE node_id=?")
        .bind(body.node_id)
        .first("ipv4"),
      '["8.8.8.8"]',
    );
    const replay = await f.request(
      `/machines/${machine}/nodes`,
      "alice",
      "POST",
      input,
      headers,
    );
    assert.equal(replay.status, 201);
    assert.deepEqual(await replay.json(), body);
    const detail = await f.request(
      `/machines/${machine}/nodes/${body.node_id}`,
      "alice",
    );
    assert.equal(detail.status, 200);
    const safe = (await detail.json()) as any;
    assert.equal(safe.node.site_dns.name, body.settings.server);
    assert.equal(
      (await f.request(`/machines/${machine}/nodes/${body.node_id}`, "bob"))
        .status,
      404,
    );
    const { chromium } = createRequire(import.meta.url)(
      process.env.PALSPROXY_PLAYWRIGHT_MODULE!,
    );
    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.PALSPROXY_CHROME_BIN,
    });
    t.after(() => browser.close());
    const origin = "http://127.0.0.1:18789",
      assets = resolve("apps/web/dist");
    await mkdir("work/site-dns/screenshots", { recursive: true });
    for (const language of ["zh-CN", "en"])
      for (const width of [390, 1440]) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
        });
        await context.addInitScript(
          (lang: string) => localStorage.setItem("palsproxy.language", lang),
          language,
        );
        const [name, value] = f.cookies.alice.split("=");
        await context.addCookies([
          { name, value, url: origin, httpOnly: true, sameSite: "Lax" },
        ]);
        await context.route(origin + "/**", async (route: any) => {
          const request = route.request(),
            url = new URL(request.url());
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
              (url.pathname.startsWith("/assets/") ||
              url.pathname.startsWith("/brand/")
                ? decodeURIComponent(url.pathname)
                : "/index.html"),
          );
          assert(path.startsWith(assets + sep));
          await route.fulfill({
            contentType: path.endsWith(".js")
              ? "text/javascript"
              : path.endsWith(".css")
                ? "text/css"
                : path.endsWith(".svg")
                  ? "image/svg+xml"
                  : "text/html",
            body: await readFile(path),
          });
        });
        const page = await context.newPage(),
          errors: string[] = [];
        page.on("pageerror", (error: Error) => errors.push(error.message));
        await page.goto(
          `${origin}/#/machines/${machine}/nodes/${body.node_id}?tab=connection`,
        );
        await page
          .getByRole("heading", {
            name: language === "en" ? "Automatic node domain" : "自动节点域名",
            exact: true,
          })
          .waitFor({ timeout: 10000 })
          .catch(async (error: Error) => {
            await page.screenshot({
              path: "work/site-dns/screenshots/failure.png",
              fullPage: true,
            });
            console.log(
              (await page.locator("body").innerText()).slice(0, 2000),
            );
            console.log(errors);
            throw error;
          });
        assert(
          (await page
            .getByText(body.settings.server, { exact: true })
            .count()) > 0,
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          ),
          false,
        );
        await page.screenshot({
          path: `work/site-dns/screenshots/${language}-${width}.png`,
          fullPage: true,
        });
        await page.goto(`${origin}/#/machines/${machine}?tab=nodes`);
        await page.getByRole('button',{name:language==='en'?'Add proxy endpoint':'新增代理入口',exact:true}).click();
        const dialog=page.getByRole('dialog');
        await dialog.locator('#node-name').fill(`Browser Trojan ${language} ${width}`);
        await dialog.locator('#node-server').fill('1.1.1.1');
        const port=10000+(language==='en'?2000:0)+width;
        await dialog.locator('#node-port').fill(String(port));
        await dialog.locator('#node-server_port').fill(String(port));
        assert.equal(await dialog.locator('#node-server_name').count(),0);
        assert((await dialog.innerText()).includes('*.nodes.example.com'));
        const submitted=page.waitForResponse((response:any)=>response.request().method()==='POST'&&response.url().endsWith(`/machines/${machine}/nodes`));
        await dialog.getByRole('button',{name:language==='en'?'Save':'保存',exact:true}).click();
        const saved=await submitted;assert.equal(saved.status(),201);
        const newNode=await saved.json();
        assert.match(newNode.settings.server,/^[a-f0-9]{20}\.nodes\.example\.com$/);
        assert.equal(newNode.settings.server_name,newNode.settings.server);
        await dialog.waitFor({state:'hidden'});
        assert.deepEqual(errors, []);
        await context.close();
      }
  },
);
