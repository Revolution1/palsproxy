# PalsProxy prebuilt site / 预编译站点

Verify the GitHub attestation and archive digest before extraction. Compare the deployment SHA-256 with the active upstream recommendation. Stop if withdrawn. After extraction, use Node.js 24 to run `node verify.mjs` before changing anything. The internal manifest checks file integrity only.

解包前核对 GitHub 来源证明、归档摘要与当前推荐记录。推荐撤回时停止。解包后先用 Node.js 24 运行 `node verify.mjs`。包内清单只能检查文件完整性。

Extract the whole archive with GNU tar or bsdtar on a filesystem supporting hard links. Both Agent download paths must exist before verification.

请用 GNU tar 或 bsdtar 在支持硬链接的文件系统上完整解包。校验前需保留 Agent 的默认和摘要两条下载路径。

This archive contains the prebuilt site. The standalone installer is a separate `-installer.mjs` release asset. Use the [deployment Skill](https://github.com/Revolution1/palsproxy/tree/main/skills/palsproxy-deploy) or follow the [installer guide](https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#无仓库安装器) to verify it. Use `install` for an empty site and `upgrade` for an existing site. Preview before applying. Never reuse first-install secrets for an upgrade.

本归档包含预编译站点。单文件安装器是同一正式版本下独立的 `-installer.mjs` 附件。可由[部署 Skill](https://github.com/Revolution1/palsproxy/tree/main/skills/palsproxy-deploy) 或按[安装器指南](https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#无仓库安装器)校验。空站用 `install`，原站用 `upgrade`。先预检再确认，升级不再上传首次安装密钥。

Use `--with-updater` once to connect the service with a separate `PP_UPDATER_DEPLOY_TOKEN`. No Git repository or Deploy Hook is required. Automatic patches are off until the owner saves a maintenance window. The optional `updater/` is a separate, private Worker. Only connect it to a supported panel after cloud acceptance. Never put its deployment token on the panel. A packaged updater does not enable a site or authorize a version change.

首次接入时为安装器单独提供 `PP_UPDATER_DEPLOY_TOKEN`，使用 `--with-updater`。不需要个人 Git 仓库或 Deploy Hook。自动补丁默认关闭，需由所有者保存维护窗口。`updater/` 是独立的私有 Worker。仅在云端验收后按[接入指南](https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#独立升级-worker)绑定受支持的面板。部署令牌只放在升级 Worker。随包提供的文件不会自行启用升级或切换版本。

## Offline checks / 离线预检

Use the Wrangler version recorded in manifest.json. Both commands run without Git or the original project. The SQL command lists every migration without connecting to a project.

使用 manifest.json 记录的 Wrangler 版本。执行以下命令无需 Git 或原项目。数据库命令列出所有迁移，不连接实际数据库。

```sh
wrangler deploy --config wrangler.template.jsonc --no-bundle --dry-run
node apps/worker/tools/postgres-migrate.mjs --supabase-identity-function palsproxy_identity_v1
```

The template contains placeholders. Do not upload it as-is. Keep site configuration, credentials and backups outside the package. For existing sites preserve the original database, encryption key and login settings. Read the official self-hosting guide before any write. This package does not authorize a database migration, automatic update or browser install.

模板包含占位符。请勿直接上传。站点配置、凭据和备份放在包外。已有站点保留原数据库、加密密钥及登录配置。写入前阅读官方自托管指南。本包不授予迁移、自动升级或浏览器新装权限。

[Self-hosting guide / 自托管指南](https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md) · [Release process / 发布流程](https://github.com/Revolution1/palsproxy/blob/main/docs/versioning.md)
