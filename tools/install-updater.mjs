import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "./site-package-verify.mjs";
import { readWorker, servingVersion } from "./worker-settings.mjs";

// Both services must exist before the reciprocal binding can be published.
// The panel stays usable without updates if provisioning is interrupted.
export async function prepareUpdater({
  site,
  tmp,
  config,
  token,
  deployToken,
  request,
  run,
  progress,
  install,
}) {
  const { name: panel, account_id: account } = config;
  const name = panel + "-updater";
  if (!deployToken || /\s/.test(deployToken) || token === deployToken)
    throw Error("Separate updater token required");
  const bindings = async (worker, auth = token) => {
    const result = await readWorker(
      account,
      auth,
      request,
      "scripts/" + worker + "/settings",
      true,
    );
    if (result && !Array.isArray(result.bindings))
      throw Error("Invalid bindings");
    return result?.bindings;
  };
  async function available(fresh) {
    if (await bindings(name)) throw Error("Updater occupied");
    const current = await bindings(panel, deployToken);
    if (
      fresh !== !current ||
      current?.some((b) =>
        [
          "SITE_UPDATER",
          "SITE_UPGRADE_HOOK",
          "SITE_UPGRADE_TOKEN",
          "PP_UPSTREAM_CHANNEL",
        ].includes(b.name),
      )
    )
      throw Error("Incompatible updater target");
  }
  const version = (worker, auth = token) =>
    servingVersion(
      {
        INSTANCE_NAME: worker,
        CLOUDFLARE_ACCOUNT_ID: account,
        CLOUDFLARE_API_TOKEN: auth,
      },
      request,
    );
  const src = join(site.dir, "updater");
  const script = readFileSync(join(src, "worker.mjs"));
  if (sha256(script) !== site.manifest.files["updater/worker.mjs"]?.sha256)
    throw Error("Unsupported updater package");
  const template = JSON.parse(
    readFileSync(join(src, "wrangler.jsonc"), "utf8"),
  );
  if (
    template.main !== "worker.mjs" ||
    template.workers_dev !== false ||
    template.preview_urls !== false ||
    template.routes ||
    template.route
  )
    throw Error("Unsupported updater package");
  const updater = {
    ...template,
    name,
    account_id: account,
    services: [{ binding: "PANEL", service: panel }],
    vars: {
      ACCOUNT_ID: account,
      PANEL_NAME: panel,
      PANEL_ORIGIN: config.vars.APP_ORIGIN,
    },
  };
  function publish(secrets) {
    const work = mkdtempSync(join(tmp, "updater-"));
    try {
      writeFileSync(join(work, "worker.mjs"), script, { mode: 0o600 });
      const file = join(work, "wrangler.jsonc");
      writeFileSync(file, JSON.stringify(updater), { mode: 0o600 });
      const args = ["deploy", "--config", file];
      if (secrets) {
        const key = join(work, "secrets.json");
        writeFileSync(key, JSON.stringify(secrets), {
          mode: 0o600,
          flag: "wx",
        });
        args.push("--secrets-file", key);
      } else args.push("--dry-run");
      run(work, args, token);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  progress("Check private updater / 预检独立升级服务 " + name);
  await available(install);
  publish();
  return async (expected, bind) => {
    progress("Check panel and updater / 核对面板和升级服务");
    await available(false);
    const unchanged = async () => {
      if ((await version(panel, deployToken)) !== expected)
        throw Error("Site changed");
    };
    await unchanged();
    const SITE_UPGRADE_TOKEN = randomBytes(32).toString("hex");
    progress(
      "Creating private updater / 创建独立升级服务，若中断请核对 " + name,
    );
    publish({ SITE_UPGRADE_TOKEN, DEPLOY_TOKEN: deployToken });
    const id = await version(name);
    const remote = await bindings(name);
    const secret = (list, key) =>
      list?.some((b) => b.name === key && b.type === "secret_text");
    const service = (list, key, target) =>
      list?.some(
        (b) => b.name === key && b.type === "service" && b.service === target,
      );
    if (
      !service(remote, "PANEL", panel) ||
      !secret(remote, "DEPLOY_TOKEN") ||
      !secret(remote, "SITE_UPGRADE_TOKEN")
    )
      throw Error("Updater unverified");
    progress(
      "Binding updater / 正在连接面板和升级服务，若中断请先核对两端绑定和流量",
    );
    await unchanged();
    await bind(
      { binding: "SITE_UPDATER", service: name },
      { SITE_UPGRADE_TOKEN },
    );
    const connected = await bindings(panel);
    if (
      !service(connected, "SITE_UPDATER", name) ||
      ![
        "SITE_UPGRADE_TOKEN",
        "DATA_ENCRYPTION_KEY",
        "SUPABASE_SECRET_KEY",
      ].every((k) => secret(connected, k)) ||
      (await version(name)) !== id
    )
      throw Error("Updater unverified");
    progress(
      "Connected. Automatic patches are off by default / 已连接，请由所有者在「版本与更新」选择是否开启自动补丁",
    );
  };
}
