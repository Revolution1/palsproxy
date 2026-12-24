# PalsProxy prebuilt site / 预编译站点

Verify the GitHub attestation and archive digest before extraction. Compare the deployment SHA-256 with the active upstream recommendation. Stop if withdrawn. After extraction, use Node.js 24 to run `node verify.mjs` before changing anything. The internal manifest checks file integrity only.

解包前核对 GitHub 来源证明、归档摘要与当前推荐记录。推荐撤回时停止。解包后先用 Node.js 24 运行 `node verify.mjs`。包内清单只能检查文件完整性。

Extract the whole archive with GNU tar or bsdtar on a filesystem supporting hard links. Both Agent download paths must exist before verification.

请用 GNU tar 或 bsdtar 在支持硬链接的文件系统上完整解包。校验前需保留 Agent 的默认和摘要两条下载路径。

The optional `updater/` is a separate, private Worker. Only connect it to a supported panel after cloud acceptance. Never put its deployment token on the panel. A packaged updater does not enable a site or authorize a version change.

`updater/` 是独立的私有 Worker。仅在云端验收后按[接入指南](https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#独立升级-worker)绑定受支持的面板。部署令牌只放在升级 Worker。随包提供的文件不会自行启用升级或切换版本。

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
