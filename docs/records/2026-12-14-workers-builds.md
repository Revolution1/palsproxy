# Workers Builds 本地预检

基线 c10359c，工作区 Revolution1/cicd，Node 24.21.0、pnpm 11.25.0、Wrangler 4.161.0。冻结安装、pnpm build、pnpm check 通过。

- 在隔离的本地 D1 从空库应用 0001 至 0141，第二次返回 No migrations to apply。
- 仅提取原实例名称、站点地址、D1 UUID 作为 Fork 构建变量。根目录 pnpm run deploy --dry-run 成功，gzip 1063.08 KiB。
- 使用模拟的按钮填写结果和替身 Wrangler 核对预检、迁移、发布顺序。模拟迁移失败后没有发布，非生产分支被阻止，三种路径均无临时配置残留。
- 全量回归暴露调度测试强制读取未入库的私人部署文件。改为存在时才检查，并覆盖根配置，定向 3 项通过。证书环境迁移用例在未修改的基线独立复现，loaded-certificate.ts 的 reportLoaded 被 prepareAgentPresence 拒绝为无效在线快照。

未连接或发布到 Cloudflare，未远程迁移。按钮实际创建资源、Workers Builds 权限、首次 OAuth 所有者绑定、线上升级及恢复仍需独立实例验收。

全量 pnpm test 共 980 项，969 通过、3 跳过、8 失败。上文调度测试已修复并单独复测。其余 7 项均为证书相关的在线快照无效，未修改该业务模块。

## 证书失败后续排查

原基线的模拟证书在 2026-12-05 UTC 到期，替换证书在次日到期。快照按实时时钟采样，契约要求采样时间落在证书有效期内。隔离基线仅将日期平移 10 天，7 项全部通过。现已将测试证书起点调整为运行前一小时，保留 30 天有效期和替换证书多一天的关系，加载冲突测试也从实际到期时间推导不匹配值。生产校验保持不变。复测相关 20 项通过，pnpm check 通过。没有重跑整套回归。

同类排查将三份浏览器场景中的模拟订阅改为相对运行时间到期。Playwright 缓存缺少指定版本，使用 PALSPROXY_CHROME_BIN 指向本机 Chrome，中文和英文来源维护、桌面订阅编辑、格式复制及二维码共 4 项通过。

合入前同步 main e9bc378。0142 仅为 subscriptions 增加可空 routing 列，已在 0141 本地库应用成功。pnpm build 与生产实例参数 dry-run 通过，确认 SCRIPT_EXECUTION_ENABLED 为 true。

## Agent 辅助发布

在 8fa851d 工作区补充本地入口。Skill 校验、pnpm build、pnpm check、认证与业务 Skill 下载测试 10 项通过。检查网站下载清单，未包含部署 Skill。使用独立目录和合成配置实际运行密码登录模式 Wrangler dry-run，确认 GitHub 关闭、密码开启，密钥生成器拒绝覆盖。

使用替身 Wrangler 检查本地预检、首发携带秘密、升级省略秘密、错误登录配置、非生产分支拒绝、双登录及迁移失败中止。用本地 D1 和 Worker 返回的 system/status、auth/methods 结果及模拟 HTML 验证未初始化状态，另用模拟响应验证登录方式不匹配会失败。独立演练已有密码站点从自动发布转为本地发布，补齐开关映射及停旧触发器步骤。

未执行远程写入。真实密钥上传、OAuth 授权、部署后 HTTPS 访问、升级回滚和 Free 预算仍需在获准的隔离实例验证。

## Workers Builds 继承实例配置

对未指定数据库的根配置，按构建环境提供的 Worker 名或脚本标签读取 settings。测试覆盖精确匹配、拒绝冲突、无权限、空 Worker 和秘密排除。用原生产配置的非秘密字段模拟 Cloudflare 响应，不传 INSTANCE_*，前端构建和真实 Wrangler 4.161.0 dry-run 成功，个人脚本开关保留 true。当前本机 Wrangler 登录已过期，代理重试也未能刷新。未读取实时生产设置、迁移数据库或发布。首次云端构建仍需确认环境变量、权限与绑定。

## 可选 Agent 安装命令

本地 pnpm run build:agent 完成 Linux amd64、arm64 静态构建与 SHA-256 校验。pnpm check 通过。Chrome 对本地 Worker 的中英文服务器接入流程通过，拦截浏览器剪贴板验证命令含当前站点和签发令牌，未将令牌写到系统剪贴板。使用替身下载及 Agent 验证 Bash 安装、摘要检查、配对、managed 启动和令牌隔离。没有发布安装包，尚未真实 Linux 安装、运行或验证 Workers Builds 中的 Go 工具链。

加入 systemd 后重新验证双架构打包、类型检查、中英文 Chrome 接入、Go 全套测试和 pnpm test（986 通过，3 跳过，0 失败）。macOS 临时目录模拟下载、配对和 systemctl，确认调用 enable --now、is-enabled、is-active，模拟启动失败后重复安装被拒绝，单元和配置中未出现测试令牌。未在 Linux 实机验证权限、服务启动及重启恢复。

## 默认分发 Agent

根目录 pnpm run build 已切换为完整构建，build:agent 为同一入口的别名，build:web 用于仅构建页面。本地默认构建通过，发布目录中 amd64 和 arm64 安装包校验均通过，install.sh 通过 bash -n，未设置测试开关时 Chrome 中英文接入测试通过。尚未推送或在 Workers Builds 实测。

## 上线及后续接入优化

91fd26f 的生产构建成功，在线双架构包摘要和 REVISION 核对通过。Ubuntu ARM64 使用下载的 Agent、回环模拟面板和临时 systemd 用户服务完成配对、exchange 和 telemetry。未使用真实生产配对或重启主机。

后续本地短命令改为 HTTPS 管道执行，移除脚本执行前的摘要检查，保留安装包摘要校验。类型检查、默认构建、中英文 Chrome 接入测试通过，复核展开的三步引导截图。使用替身验证管道输入、sudo 参数隔离、服务启用与失败后的重复安装保护。未实测新脚本的系统级安装。

## 22947e3 实机接入与用量展示

生产站点脚本及双架构包与版本核对通过。Ubuntu x86_64 测试机以独立系统用户运行，新服务 active、enabled，观察期内零重启，配置与身份文件 0600。生产 API 连续两次心跳间隔约 60 秒。未配置节点，未测试代理流量或重启整机。原 Docker 容器已移除，保留挂载文件，旧面板记录已改名并撤销。

本地用量展示复用来源库二进制单位，明细悬停可查看精确字节。格式边界、类型检查、默认构建、machine-detail-browser 和 economy-traffic-browser 通过，复核中文概览截图。未发布本次单位修改。
