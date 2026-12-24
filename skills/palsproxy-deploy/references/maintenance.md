# 实例维护

## 升级或接管

按主手册核对推荐记录与实际运行的组件组合。已撤回的部署不能作为目标。只有明确获准的手动修复路径才可从该版本开始，独立升级 Worker 会拒绝已撤回的起点。没有已验收路径时停止并说明原因。

已有 Supabase 站点接入 Workers Builds 时，保留根模板的 SUPABASE_URL 占位符，构建脚本会读取所连接 Worker 的项目 URL 和模板中已有的普通变量。按钮副本若已填入具体 URL，则以该 URL 核对原项目并继承运行变量。本地升级预检同样需要读取现有 Worker 设置，使用 Wrangler 登录或 CLOUDFLARE_API_TOKEN。先不填实例构建变量，预检时检查原域名、登录、预算和脚本开关。缺少目标名时补 INSTANCE_NAME。确认构建令牌能读取目标设置，不能靠新建数据库解决识别失败。显式覆盖项持续生效，详情见所选版本 docs/self-hosting.md。

按[无仓库安装与升级](standalone.md)获取可信安装器。无仓库安装器可在 `install` 或 `upgrade` 时首次添加 `--with-updater`。仅在云端验收开放后，按自托管指南预检并确认。升级部署令牌通过 `PP_UPDATER_DEPLOY_TOKEN` 单独注入，不能复用安装凭据，也不放在面板。后续升级保留原绑定，勿重复创建。仅当完整安装器已开放且有对应授权时才可使用它。正式附件缺失或来源验证失败时停止无仓库部署，保留原站。

接管时在支持该入口的原站打开 `/install/site` 查看状态，保留原仓库改动、域名、数据库、密钥、登录方式和订阅链接。不要为旧站生成新密钥。自动补丁默认关闭，仅在所有者明确授权持续更新及 UTC 窗口后配置。未验收的路径、变更数据库或 Agent 的更新都需另行处理。

如站点已接入「版本与更新」，先核对所有者授权、已验收的目标路径和最近回执，按 docs/self-hosting.md 的「站点所有者确认升级」执行。构建结果未知时禁止另行部署或恢复旧库。没有云端验收的路径继续手动升级。

先定位原 instance.json 和发布方式。无文件时只从实际部署和用户备份还原非秘密参数，字段见 [安装](install.md)。核对账户、Worker、Supabase 项目 URL、域名、运行变量、Secrets 名称、登录策略版本、脚本开关和自定义绑定。若与目标版本默认 vars、资源档位或路由不兼容，先解决差异。缺失密钥不代表可以重建。单个实例只保留一个发布来源。

从 Workers Builds 切回本地时先预检，获准切换后停用原自动发布并等待在途构建结束，再执行本地发布。反向切换也要避免两处发布。丢失 instance.json 时按下表核对，不要从新装默认值猜测。

| Cloudflare 现有信息 | instance.json |
| --- | --- |
| 账号 ID、Worker 名、SUPABASE_URL | CLOUDFLARE_ACCOUNT_ID、INSTANCE_NAME、INSTANCE_SUPABASE_URL |
| APP_ORIGIN、SCRIPT_EXECUTION_ENABLED | INSTANCE_ORIGIN、INSTANCE_SCRIPT_EXECUTION_ENABLED（字符串） |
| AGENT_ROLLOUT_ENABLED、AGENT_NOTIFICATIONS_ENABLED | INSTANCE_AGENT_ROLLOUT_ENABLED、INSTANCE_AGENT_NOTIFICATIONS_ENABLED（字符串 `"true"` 或 `"false"`） |
| AUTH_CONFIG_REVISION | INSTANCE_AUTH_REVISION，原样保留 |
| AUTH_GITHUB_ENABLED、AUTH_EMAIL_PASSWORD_ENABLED | INSTANCE_AUTH，依次为 true/false 选 github，false/true 选 password，都为 true 选 both。都关闭则先排查登录恢复 |

记录当前 Worker 版本、Supabase 可恢复时间点和相配的加密密钥备份位置。检查版本间 SQL 和发布说明，先确认旧版本能否读取新结构。涉及不兼容迁移、删除、停写或升级权限时说明影响，未获授权不要继续。不得修改迁移上界绕过检查。

以下手动构建和推送步骤仅适用于使用本地源码或普通 Workers Builds 的独立实例。使用单文件安装器或站内更新时遵循对应流程，不要另行执行这里的迁移。上游站点使用仓库 docs/playbooks/deployment.md 中的生产分支流程。

升级保留原构建方式。采用 Git 清单时先核对现网与清单的起点或目标完全一致。仅更新 Agent 时保留数据库和 RPC，核验逐台升级结果。升级面板时，在发布或推送生产分支之前，按清单中面板提交对应的 docs/supabase-self-hosting.md 第 3 步对原 schema 运行迁移并更新原 RPC，检查 rpc_installed。部署命令不会执行数据库迁移。默认 `pnpm run build` 更新站点提供的安装包和清单。核对所选渠道、面板和 Agent 版本。`BUNDLED_AGENT_VERSION` 由发布脚本从同批产物生成，不要复制旧值。

本地按版本发布先构建，再执行 `pnpm run deploy --instance "$DIR/instance.json"`。分离 HEAD 使用上游生产清单时，为构建和部署都加 `--locked`。核对预检与旧实例一致后追加 `--apply`。升级不带 --install-secrets，避免覆盖现有秘密。Workers Builds 模式只更新选定生产分支，监控构建。迁移成功而发布失败时保留原库，检查已应用的迁移和当前服务版本。确认向后兼容再回滚 Worker。

## 核实 Agent 升级

1. 逐台升级和实时日志共用 `BACKGROUND_RUNNER`，两个开关可独立配置。面板前有反向代理时，保留 `PalsProxy-*` 请求和响应头，允许 `/api/v1/agent/notifications` 升级为 WebSocket。详见所选版本的 docs/self-hosting.md。
2. 用服务器所有者的身份在「Agent 日志」核对最新心跳和自动更新状态。包括手动安装在内，已启用自动更新的单进程服务会逐台升级。切换可能中断已有连接。仅观察时无需 SSH、重装或手动重启。旧启动器迁移与首次启用另按原服务类型处理。
3. 按 docs/versioning.md 核对试运行、面板收到安装确认的时间和实际入口。若暂停，保留原因并停止后续操作。重新开启升级开关不会解除同版本暂停，回滚 Worker 也不会降级已确认的 Agent。

## 登录与域名

保留 INSTANCE_AUTH 和 INSTANCE_AUTH_REVISION。切换登录方式时先保证所有者能使用保留的方法，必要时先切 both，逐次递增版本、验证生效及重新登录。开 GitHub 前先配置 OAuth 凭据。旧密码会话可能失效。改域名需先核对 DNS、回调、已有订阅地址及证书签发身份，验证新地址再按授权移除旧绑定。

## 故障和恢复

- 无法访问先核对发布版本、域名、TLS、静态资源及 /api/v1/system/status。初始化不可用时核对 SETUP_SECRET 是否已配置，已初始化时不要再次初始化。
- 登录失败查 /api/v1/auth/methods、APP_ORIGIN、OAuth 回调和已验证主邮箱。不要打印秘密或关闭 TLS。定时任务异常查 Cron、DO、Supabase RPC和实际 CPU/请求预算。
- 升级前确认 Supabase 备份或 PostgreSQL 导出可恢复，并单独保管 Worker Secrets。需要修改数据库的面板版本必须先完成迁移和 RPC 安装，再切换 Worker。恢复时停止写入并核对增量。
- 卸载先列出触发器、域名、Worker、DO、Supabase、OAuth App 及共享关系。核实自动补丁已关闭和所有任务已结清。独立升级服务需核对双向绑定、专用令牌和回执密钥，Git 构建方式需核对 Deploy Hook 与备份桶。给出保留数据和彻底清理两种影响。先停止自动发布，只有明确授权才删除对应资源，说明删除 Worker 对 DO 数据的影响。默认保留 Supabase 数据库、密钥备份及共享资源。

### 单台服务器的 Agent

在「自建服务器 → 服务器设置」复制卸载命令，核对主机和服务器 ID 后在原主机执行。仅处理一键安装的 systemd 服务，备份保留在原主机的 /var/lib 下。重新接入时选「重新配对」保留节点，按需恢复证书。删除面板记录会撤销凭证并移除自建来源，需先核对订阅及 DNS 影响并取得明确确认。删除记录不会卸载服务或清理外部 DNS。
