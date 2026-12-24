import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  recommendedDeployment,
  recommendationsSchema,
  samePair,
} from "../packages/contracts/src/recommendations.ts";
import { packageName, sha256, verifyPackage } from "./site-package-verify.mjs";

const repo = "Revolution1/palsproxy";

export function checkRecord(catalog, expected) {
  const record = recommendedDeployment(recommendationsSchema.parse(catalog));
  if (!record || (expected && !isDeepStrictEqual(record, expected)))
    throw Error(
      "The recommendation is paused, withdrawn or changed. Run a new preview.",
    );
  return record;
}

export function checkRelease(record, release) {
  const name = packageName(record);
  const asset = release.assets.find((a) => a.name === name);
  if (
    release.tag_name !== "v" + record.panel.version ||
    release.draft !== false ||
    release.prerelease !== false ||
    asset?.state !== "uploaded" ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
  )
    throw Error(
      "The recommended stable package has not been published. Keep the current site.",
    );
  return asset.digest.slice(7);
}

export function checkContents(dir, record) {
  const manifest = verifyPackage(dir);
  const json = (file) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const lock = json("pp.lock.json"),
    template = json("wrangler.template.jsonc");
  if (
    manifest.release.deployment_commit !== record.deployment_commit ||
    manifest.release.deployment_sha256 !== record.deployment_sha256 ||
    !samePair(lock, record) ||
    !samePair(lock.from, record.from) ||
    template.main !== "modules/entry-supabase.js" ||
    !template.no_bundle ||
    template.assets.directory !== "./assets" ||
    !/^\d+\.\d+\.\d+$/.test(manifest.wrangler)
  )
    throw Error("Package differs from the recommended deployment");
  return { lock, template, manifest };
}

// No checkout, Git remote or GitHub credentials are needed by the deployed site.
export function downloadSite(tmp, execute = execFileSync) {
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(PATH|HOME|XDG_CONFIG_HOME|GH_CONFIG_DIR|GH_TOKEN|GITHUB_TOKEN|TMPDIR|LANG|HTTPS?_PROXY|NO_PROXY|SSL_CERT_FILE)$/i.test(
          key,
        ),
      ),
    ),
    GH_HOST: "github.com",
    GH_PROMPT_DISABLED: "1",
  };
  function gh(...args) {
    return execute("gh", args, {
      cwd: tmp,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env,
      timeout: 180000,
    });
  }
  const api = (path, ...args) =>
    JSON.parse(gh("api", "repos/" + repo + "/" + path, ...args));
  const current = () =>
    api(
      "contents/pp.recommended.json?ref=main",
      "-H",
      "Accept: application/vnd.github.raw+json",
    );
  const record = checkRecord(current());
  const name = packageName(record),
    tag = "v" + record.panel.version;
  const digest = () => checkRelease(record, api("releases/tags/" + tag));
  const expected = digest();
  gh("release", "download", tag, "--repo", repo, "--pattern", name);
  if (sha256(readFileSync(join(tmp, name))) !== expected)
    throw Error("Release archive checksum mismatch");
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
  const dir = join(tmp, "site");
  mkdirSync(dir);
  execute("tar", ["-xzf", name, "-C", dir], { cwd: tmp, stdio: "pipe" });
  return {
    dir,
    record,
    ...checkContents(dir, record),
    recheck() {
      checkRecord(current(), record);
      if (digest() !== expected)
        throw Error("Package changed during installation");
    },
  };
}
