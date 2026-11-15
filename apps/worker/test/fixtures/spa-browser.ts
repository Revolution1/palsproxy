import { setTimeout as pause } from "node:timers/promises";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, sep } from "node:path";
import assert from "node:assert/strict";
import type { circleFixture } from "./circle.ts";

const auditMode = process.env.PALSPROXY_UI_AUDIT === "1";
const auditRequests = new WeakMap<object, { completed: number }>();

export async function launchBrowser() {
  const { chromium } = createRequire(import.meta.url)(
    process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
  );
  return chromium.launch({
    headless: true,
    ...(process.env.PALSPROXY_CHROME_BIN
      ? { executablePath: process.env.PALSPROXY_CHROME_BIN }
      : {}),
  });
}
export async function spaContext(
  browser: any,
  f: Awaited<ReturnType<typeof circleFixture>>,
  origin: string,
  lang: string,
  who = "alice",
) {
  const context = await browser.newContext({
    ...(auditMode ? { reducedMotion: "reduce" } : {}),
    viewport:
      lang === "en"
        ? { width: 390, height: 844 }
        : { width: 1440, height: 1000 },
  });
  const audit = { completed: 0 };
  if (auditMode) auditRequests.set(context, audit);
  await context.addInitScript(
    (value: string) => localStorage.setItem("palsproxy.language", value),
    lang,
  );
  const [name, value] = f.cookies[who].split("=");
  await context.addCookies([
    { name, value, url: origin, httpOnly: true, sameSite: "Lax" },
  ]);
  const assets = fileURLToPath(new URL("../../../web/dist/", import.meta.url));
  await context.route(origin + "/**", async (route: any) => {
    const req = route.request(),
      url = new URL(req.url()),
      requestPage = req.frame().page();
    if (url.pathname.startsWith("/api/")) {
      try {
        const headers = await req.allHeaders();
        if (auditMode) await pause(200);
        const response = await f.dispatch(req.url(), {
          method: req.method(),
          headers,
          body: ["GET", "HEAD"].includes(req.method())
            ? undefined
            : (req.postData() ?? undefined),
        });
        const responseHeaders = Object.fromEntries(response.headers);
        const cookies = response.headers.getSetCookie();
        if (cookies.length) responseHeaders["set-cookie"] = cookies.join("\n");
        await route.fulfill({
          status: response.status,
          headers: responseHeaders,
          body: Buffer.from(await response.arrayBuffer()),
        });
        if (auditMode && !requestPage.isClosed() && !req.failure()) audit.completed++;
      } catch (error) {
        // React Query/navigation may cancel a browser request while the local
        // Worker is finishing it. Only confirmed browser aborts are ignorable.
        if (
          !requestPage.isClosed() &&
          !req.failure()?.errorText?.includes("ERR_ABORTED")
        )
          throw error;
      }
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
    await route.fulfill({
      contentType: path.endsWith(".gz")
        ? "application/gzip"
        : path.endsWith(".js")
          ? "text/javascript"
          : path.endsWith(".css")
            ? "text/css"
            : path.endsWith(".svg")
              ? "image/svg+xml"
              : path.endsWith(".png")
                ? "image/png"
                : "text/html",
      body: await readFile(path),
    });
  });
  return context;
}

/** Opt-in A8 assertions accompany the existing flow's resource/result assertions. */
export async function assertAuditSurface(page: any) {
  if (!auditMode) return;
  const result = await page.evaluate(() => ({
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    viewport: innerWidth,
    width: document.documentElement.scrollWidth,
    animated: document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running" &&
          Number(animation.effect?.getComputedTiming().duration) > 1,
      ).length,
  }));
  assert.equal(
    result.reducedMotion,
    true,
    "reduced-motion preference must be active",
  );
  assert(
    result.width <= result.viewport + 1,
    "task surface must fit its viewport",
  );
  assert.equal(
    result.animated,
    0,
    "reduced-motion task must not retain running animations",
  );
  assert(
    (auditRequests.get(page.context())?.completed ?? 0) > 0,
    "task must receive real delayed API responses",
  );
}

/** Match click's enabled-state waiting before exercising the actual keyboard handler. */
export async function activateWithKeyboard(
  locator: any,
  key: "Enter" | "Space" = "Enter",
) {
  const ready = locator.and(
    locator.page().locator(':not(:disabled):not([aria-disabled="true"])'),
  );
  await ready.waitFor({ state: "visible" });
  await ready.focus();
  await ready.press(key);
}
