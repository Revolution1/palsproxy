// Standalone Skill bootstrap. Never execute a downloaded file here.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = "Revolution1/palsproxy";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function getInstaller(run = execFileSync) {
  const cwd = mkdtempSync(join(tmpdir(), "palsproxy-installer-"));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(PATH|HOME|XDG_CONFIG_HOME|GH_CONFIG_DIR|GH_TOKEN|GITHUB_TOKEN|TMPDIR|LANG|HTTPS?_PROXY|NO_PROXY|SSL_CERT_FILE)$/i.test(
        key,
      ),
    ),
  );
  let step = "Check gh auth and the recommendation / 请检查 gh 登录与推荐清单";
  try {
    const gh = (...args) =>
      run("gh", args, {
        cwd,
        stdio: "pipe",
        timeout: 180000,
        encoding: "utf8",
        env: { ...env, GH_HOST: "github.com", GH_PROMPT_DISABLED: "1" },
      });
    const raw = (file, ref) =>
      gh(
        "api",
        "repos/" + repo + "/contents/" + file + "?ref=" + ref,
        "-H",
        "Accept: application/vnd.github.raw+json",
      );
    const catalog = JSON.parse(raw("pp.recommended.json", "main"));
    step = "Recommendation unavailable or invalid / 推荐暂停、撤回或记录无效";
    const id = catalog.recommended;
    if (
      catalog.schema !== 1 ||
      typeof id !== "string" ||
      !/^[a-f0-9]{40}$/.test(id)
    )
      throw Error();
    const matches = catalog.deployments.filter(
      (d) => d.deployment_commit === id,
    );
    const r = matches[0];
    if (matches.length !== 1 || r.withdrawn != null) throw Error();
    step = "Check pinned versions and lock digest / 无法核实指定版本和清单摘要";
    const bytes = raw("pp.lock.json", id);
    const lock = JSON.parse(bytes);
    if (
      lock.schema !== 1 ||
      hash(bytes) !== r.deployment_sha256 ||
      !["panel", "agent"].every(
        (k) =>
          /^\d+\.\d+\.\d+$/.test(r[k].version) &&
          /^[a-f0-9]{40}$/.test(r[k].commit) &&
          lock[k].version === r[k].version &&
          lock[k].commit === r[k].commit &&
          lock.from[k].version === r.from[k].version &&
          lock.from[k].commit === r.from[k].commit,
      )
    )
      throw Error();
    const tag = "v" + r.panel.version;
    const base =
      "palsproxy-" +
      tag +
      "-agent-v" +
      r.agent.version +
      "-" +
      r.deployment_sha256;
    const name = base + "-installer.mjs";
    step = "Cannot read stable release / 无法读取推荐版本的发布信息";
    const release = JSON.parse(
      gh("api", "repos/" + repo + "/releases/tags/" + tag),
    );
    step =
      "Stable installer or package unavailable / 尚无对应的正式安装器或站点包，请保留现状";
    if (
      release.tag_name !== tag ||
      release.draft !== false ||
      release.prerelease !== false
    )
      throw Error();
    function digest(file) {
      const assets = release.assets.filter((a) => a.name === file);
      if (
        assets.length !== 1 ||
        assets[0].state !== "uploaded" ||
        !/^sha256:[a-f0-9]{64}$/.test(assets[0].digest)
      )
        throw Error();
      return assets[0].digest.slice(7);
    }
    digest(base + ".tar.gz");
    const expected = digest(name);
    step =
      "Installer verification failed / 安装器下载、摘要或 GitHub 来源证明校验失败";
    gh("release", "download", tag, "--repo", repo, "--pattern", name);
    const path = join(cwd, name);
    if (hash(readFileSync(path)) !== expected) throw Error();
    gh(
      "attestation",
      "verify",
      name,
      "--repo",
      repo,
      "--signer-workflow",
      repo + "/.github/workflows/site-package.yml",
      "--source-ref",
      "refs/heads/main",
      "--deny-self-hosted-runners",
    );
    return {
      installer: path,
      deployment_commit: id,
      deployment_sha256: r.deployment_sha256,
      panel: r.panel,
      agent: r.agent,
    };
  } catch {
    rmSync(cwd, { recursive: true, force: true });
    throw Error(step);
  }
}
if (import.meta.main) {
  try {
    if (
      process.versions.node.split(".")[0] !== "24" ||
      process.argv.length !== 2
    )
      throw Error("Usage: Node 24 · node get-installer.mjs");
    console.log(JSON.stringify(getInstaller(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
