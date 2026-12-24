import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs, isDeepStrictEqual } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { verifyRestore } from "./cloud-restore.mjs";
import { cloudBackup } from "./cloud-backup.mjs";
import { prepareUpdater } from "./install-updater.mjs";
import { runWizard } from "./web-installer.mjs";
import { createInstance } from "../skills/palsproxy-deploy/scripts/init-instance.mjs";
import { samePair } from "../packages/contracts/src/recommendations.ts";
import {
  validateInstance,
  validateInstallSecrets,
  inheritWorker,
  configureLogin,
  configureOrigin,
  checkDeploymentTarget,
  servingVersion,
} from "./worker-settings.mjs";
import { sha256 } from "./site-package-verify.mjs";
import { checkContents, downloadSite } from "./site-download.mjs";
import {
  connection,
  extractBackup,
  prepareLocalDatabase,
  readPrivate,
} from "./installer-database.mjs";

const help = `PalsProxy • Node 24 / gh / Wrangler / tar
  node installer.mjs web DIR  (local OAuth preview / 本机网页授权实验)
  node installer.mjs init DIR [github|password|both]
  node installer.mjs install DIR [--with-updater] [--apply DEPLOYMENT_SHA]
  node installer.mjs upgrade DIR [--with-updater] [--apply DEPLOYMENT_SHA]
  node installer.mjs cloud DIR [--apply PLAN_SHA256]  (manual / 人工确认)
  node installer.mjs rehearse DIR BACKUP.bin  (cloud restore test / 云备份恢复演练)
  node installer.mjs unpack DIR BACKUP.bin

--with-updater requires a separate PP_UPDATER_DEPLOY_TOKEN. Choose a schedule later in Version & updates.
可选 --with-updater 需要独立的 PP_UPDATER_DEPLOY_TOKEN。自动补丁默认关闭，所有者可在「版本与更新」开启。
Preview first. Confirm in the wizard or use --apply to write. Keep DIR private and backed up.
先预检，在向导中确认或追加 --apply 与预检给出的值。请加密备份私有目录。
web requires dedicated OAuth apps and a new directory / 网页实验需要专用 OAuth 应用和未创建的目录。
install requires a new Worker and empty project. Upgrade preserves login, domain and secrets.
新装需要空项目及未使用的 Worker。升级保留登录、域名及密钥，升级面板需 pg_dump 和 pg_restore。
https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md`;

function wrangler(tmp, args, token, account) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(PATH|HOME|XDG_CONFIG_HOME|TMPDIR|LANG|NODE_EXTRA_CA_CERTS)$/.test(
        name,
      ),
    ),
  );
  if (token) env.CLOUDFLARE_API_TOKEN = token;
  if (account) env.CLOUDFLARE_ACCOUNT_ID = account;
  return execFileSync("wrangler", args, {
    env: {
      ...env,
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_WRITE_LOGS: "false",
      CI: "true",
    },
    cwd: tmp,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 300000,
  });
}

export async function inspectSite(
  site,
  settings,
  token,
  install,
  request = fetch,
) {
  validateInstance(settings);
  const account = settings.CLOUDFLARE_ACCOUNT_ID;
  if (
    !/^[a-f0-9]{32}$/.test(account) ||
    !token ||
    (process.env.CLOUDFLARE_ACCOUNT_ID &&
      process.env.CLOUDFLARE_ACCOUNT_ID !== account)
  )
    throw Error("Check Cloudflare account");
  const config = structuredClone(site.template);
  config.account_id = account;
  await inheritWorker(
    config,
    { ...settings, CLOUDFLARE_API_TOKEN: token },
    request,
    install ? "install" : "upgrade",
  );
  const origin = configureOrigin(config);
  if (config.vars.SUPABASE_IDENTITY_FUNCTION !== "palsproxy_identity_v1")
    throw Error("Unsupported RPC");
  let live, worker;
  if (install) {
    configureLogin(config.vars, settings, false);
    for (const key of [
      "AGENT_ROLLOUT_ENABLED",
      "AGENT_NOTIFICATIONS_ENABLED",
      "SCRIPT_EXECUTION_ENABLED",
    ]) {
      const flag = settings["INSTANCE_" + key];
      if (flag === undefined) continue;
      if (!["true", "false"].includes(flag))
        throw Error("Invalid instance flag");
      config.vars[key] = flag;
    }
  } else {
    worker = await servingVersion(
      { ...settings, CLOUDFLARE_API_TOKEN: token },
      request,
    );
    if (!(await ready(origin, false, request))) throw Error("Site not ready");
    live = await checkDeploymentTarget(origin, site.lock, request, site.record);
    if (
      live.panel.agent_commit !== live.agent.commit ||
      live.panel.agent_version !== config.vars.BUNDLED_AGENT_VERSION
    )
      throw Error("Worker and installed Agent disagree");
    if (
      samePair(live, site.lock) &&
      live.panel.deployment_sha256 !== site.record.deployment_sha256
    )
      throw Error("Unknown deployment");
  }
  const agentOnly =
    !!live &&
    live.panel.commit === site.lock.panel.commit &&
    live.panel.version === site.lock.panel.version;
  if (
    agentOnly &&
    !samePair(live, site.lock) &&
    config.vars.AGENT_ROLLOUT_ENABLED !== "true"
  )
    throw Error("Agent rollout is disabled");
  config.vars.BUNDLED_AGENT_VERSION = site.lock.agent.version;
  return { config, live, worker, agentOnly };
}

async function ready(origin, install, request) {
  const status = await request(new URL("/api/v1/system/status", origin), {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  return status.ok && (await status.json()).initialized === !install;
}

async function healthy(site, settings, token, worker, install, request) {
  const origin = settings.INSTANCE_ORIGIN;
  const current = await servingVersion(
    { ...settings, CLOUDFLARE_API_TOKEN: token },
    request,
  );
  const live = await checkDeploymentTarget(
    origin,
    site.lock,
    request,
    site.record,
  );
  return (
    current !== worker &&
    samePair(live, site.lock) &&
    live.panel.deployment_sha256 === site.record.deployment_sha256 &&
    live.panel.deployment_commit === site.record.deployment_commit &&
    (await ready(origin, install, request)) &&
    current ===
      (await servingVersion(
        { ...settings, CLOUDFLARE_API_TOKEN: token },
        request,
      )) &&
    current
  );
}

export async function runSite({
  home,
  tmp,
  site,
  install,
  apply,
  token,
  request = fetch,
  run = wrangler,
  database = prepareLocalDatabase,
  webInstall,
  cloud = false,
  updaterToken,
  beforeDeploy,
  progress = console.log,
}) {
  const { dir, record } = site;
  if (cloud && (install || webInstall)) throw Error();
  const attach = updaterToken !== undefined;
  if (attach && (cloud || webInstall)) throw Error();
  if (!cloud && apply !== undefined && apply !== record.deployment_commit)
    throw Error("Recommendation changed");
  const settings =
    webInstall?.settings ??
    JSON.parse(readPrivate(join(home, "instance.json")));
  const inspect = () => inspectSite(site, settings, token, install, request);
  const state = await inspect();
  const { config, live, agentOnly } = state;
  console.log(
    install ? "Install / 新装" : "Upgrade / 升级",
    config.name,
    config.vars.APP_ORIGIN,
  );
  if (live)
    console.log("Current / 当前", live.panel.version, live.agent.version);
  console.log(
    "Target / 目标",
    record.panel.version,
    record.agent.version,
    record.deployment_commit,
  );
  const current = live && samePair(live, site.lock);
  if (current) {
    if (!attach) {
      console.log("Already current / 已是推荐版本");
      return;
    }
    if (live.panel.deployment_commit !== record.deployment_commit)
      throw Error("Unknown deployment");
  }
  let secrets;
  if (install) {
    progress("Check install.json / 核对首次安装密钥及登录方式");
    secrets =
      webInstall?.secrets ??
      JSON.parse(readPrivate(join(home, "install.json")));
    validateInstallSecrets(config.vars, secrets);
  }
  function verifyFiles() {
    site.recheck();
    if (!isDeepStrictEqual(checkContents(dir, record).manifest, site.manifest))
      throw Error("Package changed during installation");
  }
  async function recheck() {
    verifyFiles();
    const fresh = await inspect();
    if (!isDeepStrictEqual(fresh, state)) throw Error("Site changed");
  }
  const file = join(dir, "instance.jsonc");
  function deploy(write, keys = secrets) {
    const args = ["deploy", "--no-bundle", "--config", file];
    if (!write) args.push("--dry-run");
    writeFileSync(file, JSON.stringify(config), { mode: 0o600, flag: "wx" });
    const secretFile = join(tmp, "install.json");
    try {
      if (write && keys) {
        writeFileSync(secretFile, JSON.stringify(keys), {
          mode: 0o600,
          flag: "wx",
        });
        args.push("--secrets-file", secretFile);
      }
      run(tmp, args, token);
    } finally {
      if (args.includes("--secrets-file")) unlinkSync(secretFile);
      unlinkSync(file);
      // Wrangler writes its local cache next to the temporary config.
      rmSync(join(dir, ".wrangler"), { recursive: true, force: true });
    }
  }
  progress("Checking Wrangler / 检查 Wrangler " + site.manifest.wrangler);
  if (!run(tmp, ["--version"]).split(/\s+/).includes(site.manifest.wrangler))
    throw Error("Wrong Wrangler");
  deploy(false);
  const connect = attach
    ? await prepareUpdater({
        site,
        tmp,
        config,
        token,
        deployToken: updaterToken,
        request,
        run,
        progress,
        install,
      })
    : undefined;
  const version = () =>
    servingVersion({ ...settings, CLOUDFLARE_API_TOKEN: token }, request);
  async function verify(previous) {
    for (let i = 0; i < 6; i++) {
      if (i) await sleep(3000);
      const id = await healthy(
        site,
        settings,
        token,
        previous,
        install,
        request,
      ).catch(() => false);
      if (id) return id;
    }
    throw Error("Unverified deployment");
  }
  async function connectPanel(id) {
    verifyFiles();
    await connect(id, async (service, keys) => {
      verifyFiles();
      if ((await version()) !== id) throw Error("Site changed");
      config.services = [service];
      config.keep_vars = true;
      deploy(true, keys);
      await verify(id);
    });
  }
  if (current) {
    if (!apply)
      return console.log(
        "Connect updater only / 仅接入升级服务，确认后追加 --apply",
        record.deployment_commit,
      );
    await recheck();
    return connectPanel(state.worker);
  }
  const recovery = cloud
    ? cloudBackup({
        home,
        tmp,
        site,
        settings,
        state,
        apply,
        request,
        run,
        progress,
        deployToken: token,
      })
    : undefined;
  try {
    let final;
    if (!agentOnly) {
      progress(
        install
          ? "Check empty Supabase and first installation / 核对空库与新装配置"
          : "Check Supabase, backup and migration / 核对数据库、备份及迁移",
      );
      final = await database({
        cloud: recovery,
        home,
        tmp,
        site,
        source: webInstall
          ? undefined
          : connection(home, settings.INSTANCE_SUPABASE_URL),
        install,
        apply,
        recheck,
        progress,
        identity: sha256(
          JSON.stringify([
            settings,
            secrets?.DATA_ENCRYPTION_KEY,
            secrets?.SETUP_SECRET,
            record.deployment_sha256,
          ]),
        ),
      });
    } else console.log("Agent only / 仅更新 Agent，跳过数据库");
    if (!apply) {
      if (webInstall || cloud) return final;
      console.log(
        "Preview only / 仅预检。确认后在原命令追加 --apply",
        record.deployment_commit,
      );
      return;
    }
    await recovery?.confirm(final);
    progress("Recheck the package and live site / 重新核对版本与站点");
    await recheck();
    if (install) {
      progress(
        "Verify Supabase Data API and secret / 核对 Supabase Data API 和运行密钥",
      );
      const rpc = await request(
        new URL(
          "/rest/v1/rpc/palsproxy_identity_v1",
          settings.INSTANCE_SUPABASE_URL,
        ),
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          headers: {
            apikey: secrets.SUPABASE_SECRET_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            p_action: "routing_rules_read",
            p_input: {},
            p_request_id: null,
          }),
        },
      );
      if (!rpc.ok || !Number.isSafeInteger((await rpc.json())?.revision))
        throw Error("Data API not ready");
    }
    progress(
      "Publishing Worker. Verify live status before retrying / 开始发布，失败时先核实线上版本",
    );
    await beforeDeploy?.();
    try {
      deploy(true);
    } catch (error) {
      if (!cloud) throw error;
      // A timeout can occur after the provider accepts the upload. Only observe.
      console.warn(
        "Upload not acknowledged. Checking traffic without resending / 上传回执缺失，只核查流量，不重复发布",
      );
    }
    progress("Checking deployed site / 正在核实线上站点");
    const id = await verify(state.worker);
    if (install && existsSync(join(home, "install.pending")))
      unlinkSync(join(home, "install.pending"));
    if (connect) await connectPanel(id);
    console.log(
      install
        ? "Bind the owner with SETUP_SECRET / 请打开站点完成所有者绑定"
        : "Verified / 已验证线上版本，请检查登录和原订阅",
    );
  } finally {
    await recovery?.close();
  }
}

export async function main(argv = process.argv.slice(2), assets) {
  process.umask(0o077);
  let step = "Check arguments and private directory / 检查参数和私有目录";
  const progress = (message) => {
    step = message;
    console.log(message);
  };
  try {
    const {
      positionals,
      values: { apply, help: show, "with-updater": withUpdater },
    } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "with-updater": { type: "boolean" },
        help: { type: "boolean" },
        apply: { type: "string" },
      },
    });
    if (show || !argv.length) return console.log(help);
    const [mode, path, extra] = positionals;
    if (
      !path ||
      positionals.length > 3 ||
      ![
        "install",
        "upgrade",
        "init",
        "unpack",
        "rehearse",
        "web",
        "cloud",
      ].includes(mode)
    )
      throw Error();
    if (withUpdater && !["install", "upgrade"].includes(mode)) throw Error();
    const updaterToken = withUpdater
      ? process.env.PP_UPDATER_DEPLOY_TOKEN
      : undefined;
    delete process.env.PP_UPDATER_DEPLOY_TOKEN;
    if (withUpdater && !updaterToken)
      throw Error("Separate updater token required");
    const home = resolve(path);
    if (mode === "init" && apply === undefined)
      return createInstance(home, extra);
    if (mode === "web") {
      if (existsSync(home) || apply !== undefined || process.env.CI)
        throw Error();
    } else {
      const s = lstatSync(home);
      if (!s.isDirectory() || s.mode & 0o077) throw Error();
    }
    if (["rehearse", "unpack"].includes(mode) && apply === undefined) {
      progress(
        "Check backup, key, digest and restore tools / 检查恢复点、密钥、摘要和恢复工具",
      );
      return await extractBackup(
        home,
        extra,
        mode === "rehearse" ? verifyRestore : undefined,
      );
    }
    if (
      extra !== undefined ||
      !["install", "upgrade", "web", "cloud"].includes(mode) ||
      process.env.WORKERS_CI_BRANCH ||
      (apply !== undefined &&
        !(mode === "cloud" ? /^[a-f0-9]{64}$/ : /^[a-f0-9]{40}$/).test(apply))
    )
      throw Error();
    if (process.versions.node.split(".")[0] !== "24")
      throw Error("Use Node.js 24");
    const tmp = mkdtempSync(join(tmpdir(), "pp-install-"));
    try {
      progress(
        "Check gh login, recommended Release and attestation / 核对 gh 登录、官方发布包和来源证明",
      );
      const site = downloadSite(tmp);
      if (mode === "web") {
        progress(
          "Check local OAuth configuration, approved SQL and port / 检查本地授权配置、已核验的安装 SQL 和端口",
        );
        return await runWizard({
          site,
          tmp,
          home,
          assets,
          inspectSite,
          runSite,
        });
      }
      progress(
        "Check Cloudflare, instance.json and site version / 核对 Cloudflare、站点配置与线上版本",
      );
      if (mode === "cloud" && !process.env.CLOUDFLARE_API_TOKEN) throw Error();
      const token =
        process.env.CLOUDFLARE_API_TOKEN ||
        JSON.parse(wrangler(tmp, ["auth", "token", "--json"])).token;
      await runSite({
        home,
        tmp,
        site,
        install: mode === "install",
        cloud: mode === "cloud",
        updaterToken,
        apply,
        token,
        progress,
      });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  } catch (error) {
    // Never forward raw CLI, network or database errors. They can contain credentials.
    const reason = [
      [
        "Separate updater token",
        "Provide a separate PP_UPDATER_DEPLOY_TOKEN / 需要单独的升级令牌，不能复用安装凭据",
      ],
      [
        "Updater occupied",
        "Updater name in use / 升级服务名已占用，未覆盖，请核对原绑定和流量",
      ],
      [
        "Incompatible updater target",
        "Check existing deployment settings / 请核对目标账号、已有升级绑定或发布通道",
      ],
      [
        "Updater unverified",
        "Verify both Workers / 请核实两个 Worker 的绑定、密钥名称和流量，勿直接重发",
      ],
      [
        "Unverified deployment",
        "Unknown cutover / 切流结果待核实，请检查服务版本、流量和数据库，禁止直接重发",
      ],
      [
        "No reviewed cloud path",
        "No approved cloud upgrade / 当前组合未通过云端升级验收",
      ],
      [
        "Cloud approval changed",
        "Plan changed / 站点、版本或恢复配置变化，请重新预检",
      ],
      ["Another cloud upgrade", "Cloud task active / 已有任务占用该数据库"],
      [
        "Expected a private R2",
        "Private bucket required / 需要关闭公开访问且未绑定域名的独立 R2 桶",
      ],
      [
        "The recommended stable package",
        "No official package yet / 还没有可验证的正式安装包，请保留当前站点",
      ],
      [
        "The recommendation",
        "Recommendation unavailable / 推荐已暂停或改变，请重新预检",
      ],
      ["Recommendation changed", "Approval expired / 推荐已更新，请重新预检"],
      [
        "Worker already exists",
        "Worker exists / 已有同名 Worker，请核对后用 upgrade 接管",
      ],
      [
        "This project already",
        "Existing site data / 数据库已有站点，请保留原密钥并核对项目",
      ],
      [
        "Unknown deployment",
        "Check the deployment manifest / 线上部署与推荐清单不匹配，请核对版本来源",
      ],
      ["Site changed", "Site changed / 站点已变化，请停止其他部署再预检"],
      ["Site not ready", "Check owner setup / 请核对站点状态与所有者绑定"],
      [
        "Migration ledger",
        "Unknown migration history / 迁移记录不匹配，请检查项目和升级起点",
      ],
      [
        "Unconfirmed traffic",
        "Split traffic / 请先确认站点由单一版本承载全部流量",
      ],
      ["Live panel", "Unsupported upgrade / 请核对运行版本及允许的升级起点"],
      [
        "Expected a private",
        "Private files required / 请检查配置文件权限 0600",
      ],
      ["Use Node.js 24", "Use Node.js 24 / 需要 Node.js 24"],
    ].find(([prefix]) => error?.message?.startsWith(prefix))?.[1];
    console.error(
      "Stopped / 操作停止。" +
        (reason ?? step) +
        "\nSee --help. Check live state before retrying. / 请先核对现状，再重试。",
    );
    process.exitCode = 1;
  }
}
