import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import { CertificateWorkflowRunner } from "../../src/services/certificate-workflow-runner.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fixture } from "../fixtures/certificate-task.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
const issuer = {
  CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
  CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000009",
  CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "issuer-test-token-".repeat(4),
  CERTIFICATE_ISSUER_ACCOUNT_URL:
    "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
};
for (const environment of ["staging", "production"])
for (const lang of ["zh-CN", "en"])
  test(`automatic certificate request and recovery (${environment}, ${lang})`, async (t) => {
    const x = await fixture(t, true, { issuer: {...issuer,CERTIFICATE_ISSUER_ENVIRONMENT:environment,CERTIFICATE_ISSUER_ACCOUNT_URL: environment === "production" ? "https://acme-v02.api.letsencrypt.org/acme/acct/1" : issuer.CERTIFICATE_ISSUER_ACCOUNT_URL} }),
      en = lang === "en",
      origin = x.f.env.APP_ORIGIN!;
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, x.f, origin, lang),
      page = await context.newPage(),
      errors: string[] = [];
    page.on("pageerror", (error: Error) => errors.push(error.message));
    await page.goto(
      origin +
        `/#/machines/${x.machine}/nodes/${x.node.node_id}?tab=connection`,
    );
    await activateWithKeyboard(page
      .getByRole("button", {
        name: environment === "production" ? (en ? "Automatically manage trusted certificate" : "自动管理正式证书") : (en ? "Automatically manage test certificate" : "自动管理测试证书"),
        exact: true,
      }));
    await activateWithKeyboard(page
      .getByLabel(
        en ? "DNS access for the exact TLS name" : "精确域名的 DNS 授权",
        { exact: true },
      ));
    await activateWithKeyboard(page
      .getByRole("option", {
        name: "Certificates · example.invalid",
        exact: true,
      }));
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.waitForFunction(() => window.scrollY === 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `automatic-certificate-form-${environment}-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    const response = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/certificate-tasks/automatic") &&
        r.request().method() === "POST",
    );
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en
          ? "Confirm automatic certificate management"
          : "确认自动管理证书",
        exact: true,
      }));
    const result = await response;
    assert.equal(result.status(), 201);
    assert.equal(result.request().postDataJSON().environment,environment);
    assert.equal(result.request().postDataJSON().renew_after_install, true);
    const { workflow } = await result.json();
    assert.equal(await x.f.db.prepare('SELECT environment FROM certificate_tasks WHERE id=?').bind(workflow.request_id).first('environment'),environment);
    const region = page.getByRole("region", {
      name: en ? "Automatic certificate task" : "自动证书任务",
      exact: true,
    });
    await region
      .getByText(en ? "In progress" : "进行中", { exact: true })
      .waitFor();
    await region.getByText(environment === "production" ? (en ? "Production CA" : "正式 CA") : (en ? "Test CA" : "测试 CA"),{exact:true}).waitFor();
    await page.reload();
    await region
      .getByText(en ? "In progress" : "进行中", { exact: true })
      .waitFor();
    assert.equal(
      (await x.f.db
        .prepare("SELECT count(*) AS n FROM certificate_workflows")
        .first<{ n: number }>())!.n,
      1,
    );
    await x.f.db
      .prepare(
        "UPDATE certificate_workflows SET state='attention',last_error='stage_budget_exhausted' WHERE request_id=?",
      )
      .bind(workflow.request_id)
      .run();
    await page.reload();
    const resumed = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/workflow/resume") && r.request().method() === "POST",
    );
    await activateWithKeyboard(region
      .getByRole("button", {
        name: en
          ? "Continue original task after fixing the issue"
          : "修复问题后继续原任务",
        exact: true,
      }));
    assert.equal((await resumed).status(), 200);
    await region
      .getByText(en ? "In progress" : "进行中", { exact: true })
      .waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo(0, 0);
    });
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `automatic-certificate-${environment}-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await activateWithKeyboard(region
      .getByRole("button", {
        name: en ? "Stop certificate task" : "停止证书任务",
        exact: true,
      }));
    const dialog = page.getByRole("dialog");
    const stopped = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/workflow/cancel") && r.request().method() === "POST",
    );
    await activateWithKeyboard(dialog
      .getByRole("button", {
        name: en ? "Confirm stop and cleanup" : "确认停止并清理",
        exact: true,
      }));
    assert.equal((await stopped).status(), 200);
    await region
      .getByText(en ? "Stopping" : "正在停止", { exact: true })
      .waitFor();
    await new CertificateWorkflowRunner(x.f.env).runPending();
    await page.reload();
    await region
      .getByText(en ? "Cancelled" : "已取消", { exact: true })
      .waitFor();
    await page
      .getByRole("button", {
        name: environment === "production" ? (en ? "Automatically manage trusted certificate" : "自动管理正式证书") : (en ? "Automatically manage test certificate" : "自动管理测试证书"),
        exact: true,
      })
      .waitFor();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.waitForFunction(() => window.scrollY === 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `certificate-cancelled-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);await context.close();
  });
