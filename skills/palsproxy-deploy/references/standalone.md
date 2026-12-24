# 无仓库安装与升级

仅用于独立的 Cloudflare Workers + Supabase 站点。先核对[自托管指南](https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#无仓库安装器)的开放状态。未完成云端验收时可以检查推荐版本、附件与本地环境，不向普通用户站点写入。不得把上游生产站点用作试验目标。

## 取得安装器

在本 Skill 目录用 Node.js 24 运行 `node scripts/get-installer.mjs`。需要已登录的 GitHub CLI 及其来源证明验证功能。脚本独立运行，无需项目依赖。它核对推荐记录、指定提交的锁文件摘要、面板与 Agent 版本、正式 Release 两个附件的存在以及安装器摘要和来源证明。成功时返回临时路径 `installer` 和目标组合，不执行下载的代码。用该绝对路径作为下文的 `$INSTALLER`，不搜索其他目录或下载 Latest。站点包本身由安装器在预检时下载验证。失败时只报告具体阶段，禁止跳过来源证明。

## 让用户只处理授权和秘密

1. 检查 macOS 或 Linux、本机 tar 和 Wrangler 登录，核实账号、Worker 名、HTTPS 地址、Supabase 项目、登录方式。升级先核对现网、原密钥备份和其他部署入口，暂停并发写入。涉及数据库升级还需匹配的 pg_dump 和 pg_restore。不要把凭据粘贴进对话。
2. 新装只使用空项目和未占用的 Worker。选择全新私有绝对目录 `$DIR`，运行 `node "$INSTALLER" init "$DIR" github`。按用户选择可用 password 或 both。按[实例文件表](https://github.com/Revolution1/palsproxy/blob/main/docs/supabase-self-hosting.md#实例文件表)填写公开配置，用户本机补齐秘密和 CA 并备份。不要输出 install.json、migration.env 或重置已生成的密钥。升级直接使用原目录，禁止 init。
3. 新装使用 `node "$INSTALLER" install "$DIR"` 预检。已有站点改用 `upgrade`。仅在用户明确需要首次接入独立升级服务时，检查安装器支持 `--with-updater` 且当前没有其他部署入口。首次接入需要通过本机安全环境提供独立的 `PP_UPDATER_DEPLOY_TOKEN`，预检和执行时都加 `--with-updater`。如果原站已是目标版本，接入前还要核对原站的 `deployment_commit` 与推荐记录匹配。不要复用登录令牌，不要配置 Deploy Hook。已接入的日常升级保留原绑定。
4. 对照预检的目标、站点、面板和 Agent 版本，核对完整部署提交和推荐记录一致。这里使用 40 位部署提交，不能改填面板版本、源码提交或清单摘要。若目标变化，重新预检。只有目标一致、备份就绪且有对应写入授权时，在同一预检命令末尾追加 `--apply <已预检的完整部署提交>`。遇到超时或部分成功时保留原配置和恢复点，先检查现网流量、绑定、迁移与回执，禁止直接重发。
5. 按主文档的交付步骤验证。新站由用户在站内绑定所有者。独立升级服务接入后默认逐次确认。只有明确授权持续更新和维护窗口时才设置自动补丁，保存后复核。涉及数据库、RPC 或 Agent 变更时使用完整升级流程。清理本次下载的临时安装器，保留私有实例目录和备份。
