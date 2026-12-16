# 实例维护

## 升级或接管

已有 Supabase 站点接入 Workers Builds 时，保留根模板的 SUPABASE_URL 占位符，构建脚本会读取所连接 Worker 的项目 URL 和模板中已有的普通变量。按钮副本若已填入具体 URL，则直接使用仓库配置。先不填实例构建变量，预检时检查原域名、登录、预算和脚本开关。缺少目标名时补 INSTANCE_NAME。确认构建令牌能读取目标设置，不能靠新建数据库解决识别失败。显式覆盖项持续生效，详情见所选版本 docs/self-hosting.md。

先定位原 instance.json 和发布方式。无文件时只从实际部署和用户备份还原非秘密参数，字段见 [安装](install.md)。核对账户、Worker、Supabase 项目 URL、域名、运行变量、Secrets 名称、登录策略版本、脚本开关和自定义绑定。若与目标版本默认 vars、资源档位或路由不兼容，先解决差异。缺失密钥不代表可以重建。单个实例只保留一个发布来源。

从 Workers Builds 切回本地时先预检，获准切换后停用原自动发布并等待在途构建结束，再执行本地发布。反向切换也要避免两处发布。丢失 instance.json 时按下表核对，不要从新装默认值猜测。

| Cloudflare 现有信息 | instance.json |
| --- | --- |
| 账号 ID、Worker 名、SUPABASE_URL | CLOUDFLARE_ACCOUNT_ID、INSTANCE_NAME、INSTANCE_SUPABASE_URL |
| APP_ORIGIN、SCRIPT_EXECUTION_ENABLED | INSTANCE_ORIGIN、INSTANCE_SCRIPT_EXECUTION_ENABLED（字符串） |
| AUTH_CONFIG_REVISION | INSTANCE_AUTH_REVISION，原样保留 |
| AUTH_GITHUB_ENABLED、AUTH_EMAIL_PASSWORD_ENABLED | INSTANCE_AUTH，依次为 true/false 选 github，false/true 选 password，都为 true 选 both。都关闭则先排查登录恢复 |

记录当前 Worker 版本、Supabase 可恢复时间点和相配的加密密钥备份位置。检查版本间 SQL 和发布说明，先确认旧版本能否读取新结构。涉及不兼容迁移、删除、停写或升级权限时说明影响，未获授权不要继续。不得修改迁移上界绕过检查。

升级保留原构建方式。在发布或推送生产分支之前，按目标版本 docs/supabase-self-hosting.md 第 3 步对原 schema 运行迁移并更新原 RPC，检查 rpc_installed。部署命令不会执行数据库迁移。默认 `pnpm run build` 更新站点提供的安装包和清单。核对所选渠道、面板和 Agent 版本。已开启自动更新的节点会跟随本站更高版本，切换时连接短暂中断。旧版一键安装需要在原主机执行日志页的一次性启用命令，保留原配对。手动管理的进程或容器由部署者更新。用 `systemctl status palsproxy-agent-<服务器ID>.service` 核对一键安装的服务（替换整个占位符）。

本地按版本发布先构建，再执行 `pnpm run deploy --instance "$DIR/instance.json"`。核对预检与旧实例一致后追加 `--apply`。升级不带 --install-secrets，避免覆盖现有秘密。Workers Builds 模式只更新选定生产分支，监控构建。迁移成功而发布失败时保留原库，检查已应用的迁移和当前服务版本。确认向后兼容再回滚 Worker。

## 登录与域名

保留 INSTANCE_AUTH 和 INSTANCE_AUTH_REVISION。切换登录方式时先保证所有者能使用保留的方法，必要时先切 both，逐次递增版本、验证生效及重新登录。开 GitHub 前先配置 OAuth 凭据。旧密码会话可能失效。改域名需先核对 DNS、回调、已有订阅地址及证书签发身份，验证新地址再按授权移除旧绑定。

## 故障和恢复

- 无法访问先核对发布版本、域名、TLS、静态资源及 /api/v1/system/status。初始化不可用时核对 SETUP_SECRET 是否已配置，已初始化时不要再次初始化。
- 登录失败查 /api/v1/auth/methods、APP_ORIGIN、OAuth 回调和已验证主邮箱。不要打印秘密或关闭 TLS。定时任务异常查 Cron、DO、Supabase RPC和实际 CPU/请求预算。
- 升级前确认 Supabase 备份或 PostgreSQL 导出可恢复，并单独保管 Worker Secrets。在目标版本运行迁移与安装 RPC 后再发布 Worker。恢复时停止写入并核对增量。
- 卸载先列出触发器、域名、Worker、DO、Supabase、OAuth App 及共享关系。给出保留数据和彻底清理两种影响。先停止自动发布，只有明确授权才删除对应资源，说明删除 Worker 对 DO 数据的影响。默认保留 Supabase 数据库、密钥备份及共享资源。

### 单台服务器的 Agent

在「自建服务器 → 服务器设置」复制卸载命令，核对主机和服务器 ID 后在原主机执行。仅处理一键安装的 systemd 服务，备份保留在原主机的 /var/lib 下。重新接入时选「重新配对」保留节点，按需恢复证书。删除面板记录会撤销凭证并移除自建来源，需先核对订阅及 DNS 影响并取得明确确认。删除记录不会卸载服务或清理外部 DNS。
